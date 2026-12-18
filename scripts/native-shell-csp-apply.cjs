'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { isDeepStrictEqual } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');
const { target } = require('./native-shell-csp.cjs');
const { edgeSources } = require('./native-shell-csp-edge.cjs');

const run = promisify(execFile);
const account = '510253726006';
const legacyErrors = { Quantity: 2, Items: [403, 404].map(ErrorCode => ({
  ErrorCode, ResponsePagePath: '/index.html', ResponseCode: '200', ErrorCachingMinTTL: 0
})) };
const noErrors = { Quantity: 0 };

function associations(items) {
  return items.length ? { Quantity: items.length, Items: items } : { Quantity: 0 };
}

function shellBehaviors(config, environment) {
  const versioned = (config.CacheBehaviors?.Items ?? [])
    .filter(behavior => behavior.PathPattern === '/shell-releases/' + environment + '/*');
  if (!config.DefaultCacheBehavior || versioned.length !== 1) throw new Error('Unexpected shell CloudFront topology');
  return [config.DefaultCacheBehavior, versioned[0]];
}

function changeEdge(config, environment, operation, routerArn, responseArn) {
  const [root, releases] = shellBehaviors(config, environment);
  const route = { EventType: 'viewer-request', FunctionARN: routerArn };
  const response = { EventType: 'viewer-response', FunctionARN: responseArn };
  const enabled = [[route, response], [response]];
  const disabled = [[], []];
  const observed = [root, releases].map(behavior => behavior.FunctionAssociations?.Items ?? []);
  const observedErrors = config.CustomErrorResponses ?? noErrors;
  const hasState = (items, errors) => observed.every((current, index) => current.length === items[index].length &&
    items[index].every(item => current.some(candidate => isDeepStrictEqual(candidate, item)))) &&
    isDeepStrictEqual(observedErrors, errors);
  if ([root, releases].some(behavior => behavior.LambdaFunctionAssociations?.Quantity || behavior.ResponseHeadersPolicyId)) {
    throw new Error('Existing shell edge or headers configuration needs review');
  }
  if (operation === 'attach') {
    if (hasState(enabled, noErrors)) return false;
    if (!hasState(disabled, legacyErrors)) throw new Error('Unexpected old shell edge configuration');
    root.FunctionAssociations = associations(enabled[0]);
    releases.FunctionAssociations = associations(enabled[1]);
    config.CustomErrorResponses = noErrors;
  } else {
    if (hasState(disabled, legacyErrors)) return false;
    if (!hasState(enabled, noErrors)) throw new Error('Unexpected current shell edge configuration');
    root.FunctionAssociations = associations([]);
    releases.FunctionAssociations = associations([]);
    config.CustomErrorResponses = legacyErrors;
  }
  return true;
}

async function aws(...options) {
  const { stdout } = await run('aws', [...options, '--region', 'us-east-1', '--no-cli-pager', '--output', 'json'],
    { timeout: 50_000, maxBuffer: 8 * 1024 * 1024 });
  return JSON.parse(stdout);
}

async function fnDetails(name, stage, file) {
  try {
    return await aws('cloudfront', 'get-function', '--name', name, '--stage', stage, file);
  } catch (error) {
    if (/\(NoSuchFunctionExists\)/.test(error.stderr ?? '')) return null;
    throw error;
  }
}

async function ensureFunction(name, source, kind, temporary, permitCreation) {
  const code = path.join(temporary, name + '.js');
  const fetched = path.join(temporary, name + '.fetched.js');
  fs.writeFileSync(code, source);
  const live = await fnDetails(name, 'LIVE', fetched);
  const development = await fnDetails(name, 'DEVELOPMENT', fetched + '.dev');
  if (live) {
    if (fs.readFileSync(fetched, 'utf8') !== source) throw new Error(name + ' already exists with different LIVE code');
    return 'arn:aws:cloudfront::' + account + ':function/' + name;
  }
  if (!permitCreation) throw new Error('Expected live shell function is missing: ' + name);
  let etag;
  if (development) {
    if (fs.readFileSync(fetched + '.dev', 'utf8') !== source) throw new Error(name + ' already exists with different DEVELOPMENT code');
    etag = development.ETag;
  } else {
    const created = await aws('cloudfront', 'create-function', '--name', name,
      '--function-config', 'Comment=VyraCare web shell,Runtime=cloudfront-js-2.0', '--function-code', 'fileb://' + code);
    etag = created.ETag;
  }
  const fixture = path.join(temporary, name + '.json');
  const event = { version: '1.0', context: { eventType: 'viewer-' + kind },
    viewer: { ip: '192.0.2.10' }, request: { method: 'GET', uri: '/dashboard', querystring: {}, headers: {}, cookies: {} } };
  if (kind === 'response') event.response = { statusCode: 200, statusDescription: 'OK',
    headers: { 'content-type': { value: 'text/html; charset=utf-8' } }, cookies: {} };
  fs.writeFileSync(fixture, JSON.stringify(event));
  const { TestResult: result } = await aws('cloudfront', 'test-function', '--name', name, '--if-match', etag,
    '--stage', 'DEVELOPMENT', '--event-object', 'fileb://' + fixture);
  if (result.FunctionErrorMessage) throw new Error('CloudFront function test failed: ' + result.FunctionErrorMessage);
  const output = JSON.parse(result.FunctionOutput)[kind];
  if (kind === 'request' ? output?.uri !== '/index.html' : !output?.headers?.['content-security-policy']) {
    throw new Error('CloudFront function did not return the expected routing or CSP');
  }
  const published = await aws('cloudfront', 'publish-function', '--name', name, '--if-match', etag);
  return published.FunctionSummary.FunctionMetadata.FunctionARN;
}

async function waitForDistribution(expected, environment, operation, router, response) {
  for (let attempt = 0; attempt < 28; attempt++) {
    const { Distribution: distribution } = await aws('cloudfront', 'get-distribution', '--id', expected.distribution);
    if (distribution.DomainName !== expected.host) throw new Error('CloudFront distribution no longer matches the target');
    if (distribution.Status === 'Deployed' &&
        !changeEdge(distribution.DistributionConfig, environment, operation, router, response)) return;
    await delay(12_000);
  }
  throw new Error('Timed out waiting for the expected CloudFront association');
}

async function main() {
  const [environment, operation, backup] = process.argv.slice(2);
  const expected = target(environment);
  if (!['attach', 'detach'].includes(operation) || !backup) {
    throw new Error('Usage: native-shell-csp-apply.cjs ENV attach|detach /path/to/new-backup.json');
  }
  if ((await aws('sts', 'get-caller-identity')).Account !== account) throw new Error('Unexpected AWS account');
  const { Distribution: current } = await aws('cloudfront', 'get-distribution', '--id', expected.distribution);
  if (current.DomainName !== expected.host || current.Status !== 'Deployed') throw new Error('Expected a deployed shell distribution');
  const temporary = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-csp-'));
  const operationFile = path.join(temporary, 'distribution.json');
  try {
    const sources = edgeSources(environment);
    const router = await ensureFunction('vyracare-shell-spa-router-v1', sources.route, 'request', temporary, operation === 'attach');
    const response = await ensureFunction('vyracare-shell-csp-' + environment + '-v1', sources.response, 'response', temporary, operation === 'attach');
    const { ETag, DistributionConfig: config } = await aws('cloudfront', 'get-distribution-config', '--id', expected.distribution);
    const before = JSON.stringify(config);
    const changed = changeEdge(config, environment, operation, router, response);
    if (changed) {
      fs.writeFileSync(backup, before, { flag: 'wx' });
      fs.writeFileSync(operationFile, JSON.stringify(config));
      await aws('cloudfront', 'update-distribution', '--id', expected.distribution, '--if-match', ETag,
        '--distribution-config', 'file://' + operationFile);
    }
    await waitForDistribution(expected, environment, operation, router, response);
    console.log(JSON.stringify({ environment, operation, changed, router, response }));
  } finally {
    for (const file of fs.readdirSync(temporary)) fs.unlinkSync(path.join(temporary, file));
    fs.rmdirSync(temporary);
  }
}

if (require.main === module) main().catch(error => {
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
});

module.exports = { aws, changeEdge };
