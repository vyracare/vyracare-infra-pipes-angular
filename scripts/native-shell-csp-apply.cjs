'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { isDeepStrictEqual } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { policyConfig, target } = require('./native-shell-csp.cjs');

const run = promisify(execFile);
const expectedAccount = '510253726006';
const policyKey = 'ResponseHeadersPolicyId';

function shellBehaviors(config, environment) {
  const behaviors = config.CacheBehaviors?.Items ?? [];
  const versioned = behaviors.filter(behavior => behavior.PathPattern === '/shell-releases/' + environment + '/*');
  if (!config.DefaultCacheBehavior || versioned.length !== 1) throw new Error('Unexpected shell CloudFront topology');
  return [config.DefaultCacheBehavior, versioned[0]];
}

function changePolicy(config, environment, operation, policyId) {
  const behaviors = shellBehaviors(config, environment);
  const current = behaviors.map(behavior => behavior[policyKey] ?? '');
  if (current.every(value => value === (operation === 'attach' ? policyId : ''))) return false;
  const expected = operation === 'attach' ? '' : policyId;
  if (!current.every(value => value === expected)) throw new Error('Existing shell headers policies need manual review');
  for (const behavior of behaviors) {
    if (operation === 'attach') behavior[policyKey] = policyId;
    else delete behavior[policyKey];
  }
  return true;
}

async function aws(...options) {
  const { stdout } = await run('aws', [...options, '--region', 'us-east-1', '--no-cli-pager', '--output', 'json'],
    { timeout: 45_000, maxBuffer: 8 * 1024 * 1024 });
  return JSON.parse(stdout);
}

async function ensurePolicy(environment, operation, temporary) {
  const settings = policyConfig(environment);
  const result = await aws('cloudfront', 'list-response-headers-policies', '--type', 'custom');
  const current = (result.ResponseHeadersPolicyList.Items ?? [])
    .map(item => item.ResponseHeadersPolicy).find(policy => policy.ResponseHeadersPolicyConfig.Name === settings.Name);
  if (current) {
    if (!isDeepStrictEqual(current.ResponseHeadersPolicyConfig, settings)) throw new Error('Existing policy configuration differs');
    return current.Id;
  }
  if (operation === 'detach') throw new Error('Expected shell CSP policy is missing');
  fs.writeFileSync(temporary, JSON.stringify(settings));
  const created = await aws('cloudfront', 'create-response-headers-policy', '--response-headers-policy-config', 'file://' + temporary);
  return created.ResponseHeadersPolicy.Id;
}

async function waitForDistribution(expected, environment, policyId, operation) {
  const wanted = operation === 'attach' ? policyId : '';
  for (let attempt = 0; attempt < 28; attempt++) {
    const { Distribution: distribution } = await aws('cloudfront', 'get-distribution', '--id', expected.distribution);
    if (distribution.DomainName !== expected.host) throw new Error('CloudFront distribution no longer matches the target');
    if (distribution.Status === 'Deployed' && shellBehaviors(distribution.DistributionConfig, environment)
      .every(behavior => (behavior[policyKey] ?? '') === wanted)) return;
    await delay(12_000);
  }
  throw new Error('Timed out waiting for the expected CloudFront policy association');
}

async function main() {
  const [environment, operation, backupFile] = process.argv.slice(2);
  const expected = target(environment);
  if (!['attach', 'detach'].includes(operation) || !backupFile) {
    throw new Error('Usage: native-shell-csp-apply.cjs ENV attach|detach /path/to/new-backup.json');
  }
  if ((await aws('sts', 'get-caller-identity')).Account !== expectedAccount) throw new Error('Unexpected AWS account');
  const { Distribution: current } = await aws('cloudfront', 'get-distribution', '--id', expected.distribution);
  if (current.DomainName !== expected.host || current.Status !== 'Deployed') throw new Error('Expected a deployed shell distribution');
  const { ETag, DistributionConfig: config } = await aws('cloudfront', 'get-distribution-config', '--id', expected.distribution);
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-csp-'));
  const operationFile = path.join(temporary, 'request.json');
  try {
    const policyId = await ensurePolicy(environment, operation, operationFile);
    const before = JSON.stringify(config);
    const changed = changePolicy(config, environment, operation, policyId);
    if (changed) {
      fs.writeFileSync(backupFile, before, { flag: 'wx' });
      fs.writeFileSync(operationFile, JSON.stringify(config));
      await aws('cloudfront', 'update-distribution', '--id', expected.distribution, '--if-match', ETag,
        '--distribution-config', 'file://' + operationFile);
    }
    await waitForDistribution(expected, environment, policyId, operation);
    console.log(JSON.stringify({ environment, operation, changed, policyId }));
  } finally {
    if (fs.existsSync(operationFile)) fs.unlinkSync(operationFile);
    fs.rmdirSync(temporary);
  }
}

if (require.main === module) main().catch(error => {
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
});

module.exports = { changePolicy };
