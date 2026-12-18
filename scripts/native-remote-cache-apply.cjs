'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const { setTimeout: delay } = require('node:timers/promises');
const { aws } = require('./native-shell-csp-apply.cjs');
const { target } = require('./native-shell-csp.cjs');
const { cachePolicy, responseFunction, updateRemoteCache } = require('./native-remote-cache.cjs');

const functionName = 'vyracare-native-versioned-cache-v1';
const account = '510253726006';
const functionArn = 'arn:aws:cloudfront::' + account + ':function/' + functionName;

async function ensurePolicy(configFile, operation) {
  const listing = await aws('cloudfront', 'list-cache-policies', '--type', 'custom');
  const matches = (listing.CachePolicyList.Items ?? []).filter(item => item.CachePolicy.CachePolicyConfig.Name === cachePolicy.Name);
  assert.ok(matches.length <= 1);
  if (matches.length === 1) {
    assert.deepEqual(matches[0].CachePolicy.CachePolicyConfig, cachePolicy);
    return matches[0].CachePolicy.Id;
  }
  assert.equal(operation, 'attach', 'Missing cache policy for rollback');
  fs.writeFileSync(configFile, JSON.stringify(cachePolicy));
  const { CachePolicy } = await aws('cloudfront', 'create-cache-policy', '--cache-policy-config', 'file://' + configFile);
  assert.deepEqual(CachePolicy.CachePolicyConfig, cachePolicy);
  return CachePolicy.Id;
}

async function loadFunction(stage, file) {
  try {
    return await aws('cloudfront', 'get-function', '--name', functionName, '--stage', stage, file);
  } catch (error) {
    if (/\(NoSuchFunctionExists\)/.test(error.stderr ?? '')) return null;
    throw error;
  }
}

async function ensureFunction(temporary, operation) {
  const local = path.join(temporary, 'function.js');
  const remote = path.join(temporary, 'remote.js');
  fs.writeFileSync(local, responseFunction);
  const live = await loadFunction('LIVE', remote);
  if (live) {
    assert.equal(fs.readFileSync(remote, 'utf8'), responseFunction, 'Unexpected live cache function body');
    return;
  }
  assert.equal(operation, 'attach', 'Missing cache function for rollback');
  const previous = await loadFunction('DEVELOPMENT', remote);
  let etag;
  if (previous) {
    assert.equal(fs.readFileSync(remote, 'utf8'), responseFunction, 'Unexpected unpublished cache function body');
    etag = previous.ETag;
  } else {
    const created = await aws('cloudfront', 'create-function', '--name', functionName, '--function-config',
      'Comment=Cache public versioned releases,Runtime=cloudfront-js-2.0', '--function-code', 'fileb://' + local);
    etag = created.ETag;
  }
  const testFile = path.join(temporary, 'event.json');
  const release = '/releases/dev/' + 'a'.repeat(40) + '/' + 'b'.repeat(64) + '/native/remoteEntry.json';
  for (const [uri, expected] of [[release, 'public, max-age=86400, immutable'], ['/pointers/dev/current.json', 'no-cache']]) {
    const event = { version: '1.0', context: { eventType: 'viewer-response' }, viewer: { ip: '192.0.2.5' },
      request: { method: 'GET', uri, querystring: {}, headers: {}, cookies: {} },
      response: { statusCode: 200, statusDescription: 'OK', headers: { 'cache-control': { value: 'no-cache' } }, cookies: {} } };
    fs.writeFileSync(testFile, JSON.stringify(event));
    const { TestResult: result } = await aws('cloudfront', 'test-function', '--name', functionName, '--stage', 'DEVELOPMENT',
      '--if-match', etag, '--event-object', 'fileb://' + testFile);
    assert.ok(!result.FunctionErrorMessage, result.FunctionErrorMessage);
    assert.equal(JSON.parse(result.FunctionOutput).response?.headers?.['cache-control']?.value, expected);
  }
  const published = await aws('cloudfront', 'publish-function', '--name', functionName, '--if-match', etag);
  assert.equal(published.FunctionSummary.FunctionMetadata.FunctionARN, functionArn);
}

async function waitForDeployed(id, domain, environment, operation, policyId) {
  for (let attempt = 0; attempt < 30; attempt++) {
    const { Distribution: distribution } = await aws('cloudfront', 'get-distribution', '--id', id);
    assert.equal(distribution.DomainName, domain);
    if (distribution.Status === 'Deployed' &&
        !updateRemoteCache(distribution.DistributionConfig, environment, operation, policyId, functionArn)) return;
    await delay(10000);
  }
  throw new Error('CloudFront did not report the expected deployed cache configuration');
}

async function main() {
  const [environment, operation, domain, backup] = process.argv.slice(2);
  assert.ok(['attach', 'detach'].includes(operation));
  assert.ok(target(environment).native.includes('https://' + domain), 'Unknown Native remote for the selected environment');
  assert.ok(backup, 'Missing path for distribution backup');
  assert.equal((await aws('sts', 'get-caller-identity')).Account, account);
  const listing = await aws('cloudfront', 'list-distributions');
  const selected = listing.DistributionList.Items.filter(distribution => distribution.DomainName === domain);
  assert.equal(selected.length, 1);
  assert.equal(selected[0].Status, 'Deployed');
  const { Id: id } = selected[0];
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'native-remote-cache-'));
  try {
    const configFile = path.join(temporary, 'policy.json');
    const policyId = await ensurePolicy(configFile, operation);
    await ensureFunction(temporary, operation);
    const { ETag, DistributionConfig: config } = await aws('cloudfront', 'get-distribution-config', '--id', id);
    const before = JSON.stringify(config);
    const changed = updateRemoteCache(config, environment, operation, policyId, functionArn);
    if (changed) {
      fs.writeFileSync(backup, before, { flag: 'wx' });
      const nextFile = path.join(temporary, 'distribution.json');
      fs.writeFileSync(nextFile, JSON.stringify(config));
      await aws('cloudfront', 'update-distribution', '--id', id, '--if-match', ETag, '--distribution-config', 'file://' + nextFile);
    }
    await waitForDeployed(id, domain, environment, operation, policyId);
    console.log(JSON.stringify({ id, domain, environment, operation, changed, policyId, functionArn }));
  } finally {
    for (const file of fs.readdirSync(temporary)) fs.unlinkSync(path.join(temporary, file));
    fs.rmdirSync(temporary);
  }
}

main().catch(error => {
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
});

