'use strict';

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtemp, mkdir, readFile, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { planVersionedRelease } = require('../../scripts/plan-versioned-release.cjs');
const { checkDistribution, checkLifecycle } = require('./pilot-preflight.cjs');
const { awsStore, promote, verifyRemote } = require('./promote.cjs');

const deliveryEnvironments = ['dev', 'hml', 'production'];
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const isDigest = value => /^[a-f0-9]{64}$/.test(value || '');

async function download(url, fetcher) {
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Retained release object returned HTTP ' + response.status);
  return Buffer.from(await response.arrayBuffer());
}

async function restorePackage(root, origin, commit, digest, fetcher = fetch, environment = 'dev') {
  if (!deliveryEnvironments.includes(environment) || !/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin || '') ||
      !/^[a-f0-9]{40}$/.test(commit || '') || !isDigest(digest)) {
    throw new Error('Expected an exact release, environment and CloudFront origin');
  }

  const prefix = origin + '/releases/' + environment + '/' + commit + '/' + digest + '/';
  const provenanceBytes = await download(prefix + 'artifact-provenance.json', fetcher);
  if (hash(provenanceBytes) !== digest) throw new Error('Retained provenance digest does not match');

  const provenance = JSON.parse(provenanceBytes);
  if (provenance?.commit !== commit || provenance.environment !== environment ||
      !provenance.sha256 || typeof provenance.sha256 !== 'object' || Array.isArray(provenance.sha256)) {
    throw new Error('Retained provenance does not match the selected ' + environment.toUpperCase() + ' release');
  }
  const entries = Object.entries(provenance.sha256);
  const names = new Set();
  for (const [file, expected] of entries) {
    const normalized = file.toLowerCase();
    const segments = file.split('/');
    if (names.has(normalized) || normalized === 'artifact-provenance.json' ||
        !isDigest(expected) ||
        segments.some(segment => !/^[a-z0-9_.@-]+$/i.test(segment) || segment.endsWith('.'))) {
      throw new Error('Invalid retained file reference: ' + file);
    }
    names.add(normalized);
  }

  await writeFile(path.join(root, 'artifact-provenance.json'), provenanceBytes, { flag: 'wx' });
  for (let start = 0; start < entries.length; start += 8) {
    await Promise.all(entries.slice(start, start + 8).map(async ([file, expected]) => {
      const bytes = await download(prefix + file, fetcher);
      if (hash(bytes) !== expected) throw new Error('Retained object digest does not match: ' + file);
      const local = path.join(root, file);
      await mkdir(path.dirname(local), { recursive: true });
      await writeFile(local, bytes, { flag: 'wx' });
    }));
  }
}

function verifyAngularCoreCompatibility(current, target) {
  function contract(manifest) {
    const cores = Array.isArray(manifest?.shared)
      ? manifest.shared.filter(shared => shared?.packageName === '@angular/core')
      : [];
    const [core] = cores;
    if (cores.length !== 1 || core.singleton !== true || core.strictVersion !== true ||
        typeof core.version !== 'string' || typeof core.requiredVersion !== 'string') {
      throw new Error('Expected a strict singleton Angular Core contract in the production manifest');
    }
    return core;
  }
  const active = contract(current);
  const candidate = contract(target);
  if (active.version !== candidate.version || active.requiredVersion !== candidate.requiredVersion) {
    throw new Error('The retained release changes the production Angular Core contract');
  }
}

async function verifyProductionCompatibility(root, origin, fetcher) {
  const currentPointer = JSON.parse(await download(origin + '/pointers/production/current.json', fetcher));
  const currentEntry = new URL(currentPointer.nativeEntry);
  if (currentPointer.environment !== 'production' || currentEntry.origin !== origin ||
      !/^\/releases\/production\/[a-f0-9]{40}\/[a-f0-9]{64}\/native\/remoteEntry\.json$/.test(currentEntry.pathname) ||
      currentEntry.search || currentEntry.hash) throw new Error('Current production release is outside its versioned distribution');
  const active = JSON.parse(await download(currentEntry.href, fetcher));
  const previous = JSON.parse(await readFile(path.join(root, 'native', 'remoteEntry.json')));
  verifyAngularCoreCompatibility(active, previous);
}
async function rollback({ bucket, distributionId, commit, digest, expected, confirmation, environment = 'dev' }) {
  if (!deliveryEnvironments.includes(environment)) throw new Error('Unsupported delivery environment');
  const scopedBucket = new RegExp('^vyracare-nf-' + environment + '-pilot-[a-f0-9]{12}$');
  if (!scopedBucket.test(bucket || '') || !/^E[A-Z0-9]+$/.test(distributionId || '')) {
    throw new Error('Expected an isolated ' + environment.toUpperCase() + ' bucket and distribution');
  }
  if (expected !== undefined || confirmation !== undefined) {
    if (!/^"[a-f0-9]{32}(?:-[0-9]+)?"$/i.test(expected || '') || confirmation !== 'ROLLBACK ' + environment.toUpperCase()) {
      throw new Error('A pointer update requires its exact quoted S3 ETag and ROLLBACK ' + environment.toUpperCase() + ' confirmation');
    }
  }
  const aws = process.platform === 'win32' ? 'aws.exe' : 'aws';
  const distribution = JSON.parse(execFileSync(aws,
    ['cloudfront', 'get-distribution', '--id', distributionId, '--output', 'json'],
    { encoding: 'utf8', stdio: 'pipe' })).Distribution;
  const origin = 'https://' + distribution?.DomainName;

  const root = await mkdtemp(path.join(tmpdir(), 'native-retained-'));
  try {
    await restorePackage(root, origin, commit, digest, fetch, environment);
    const plan = planVersionedRelease(root, commit, environment, origin);
    checkDistribution(distribution, bucket, plan);
    checkLifecycle(bucket, execFileSync, environment);
    if (expected === undefined) {
      await verifyRemote(root, plan, fetch);
      return { entry: plan.nativeEntry, files: plan.files.length, updated: false };
    }
    if (environment === 'production') await verifyProductionCompatibility(root, origin, fetch);
    const result = await promote({ root, commit, environment, origin, bucket, expected, store: awsStore(environment) });
    return { ...result, updated: true };
  } finally {
    await rm(root, { force: true, recursive: true });
  }
}

async function runCli(environment, args) {
  const [bucket, distributionId, commit, digest, expected, confirmation] = args;
  if (args.length !== 4 && args.length !== 6) throw new Error('Expected bucket, distribution, commit and digest, with an optional ETag and confirmation');
  const result = await rollback({ bucket, distributionId, commit, digest, expected, confirmation, environment });
  console.log(JSON.stringify(result));
}

function main(environment, args) {
  return runCli(environment, args).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}

if (require.main === module) {
  const [environment, ...args] = process.argv.slice(2);
  if (!deliveryEnvironments.includes(environment)) {
    console.error('Specify dev, hml or production as the first argument');
    process.exitCode = 1;
  } else {
    main(environment, args);
  }
}

module.exports = { restorePackage, rollback, main, verifyAngularCoreCompatibility };
