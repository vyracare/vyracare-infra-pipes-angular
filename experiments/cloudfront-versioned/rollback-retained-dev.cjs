'use strict';

const { execFileSync } = require('node:child_process');
const { createHash } = require('node:crypto');
const { mkdtemp, mkdir, rm, writeFile } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { planVersionedRelease } = require('../../scripts/plan-versioned-release.cjs');
const { checkDistribution, checkLifecycle } = require('./pilot-preflight.cjs');
const { awsStore, promote, verifyRemote } = require('./promote.cjs');

const environment = 'dev';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const isDigest = value => /^[a-f0-9]{64}$/.test(value || '');

async function download(url, fetcher) {
  const response = await fetcher(url, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error('Retained release object returned HTTP ' + response.status);
  return Buffer.from(await response.arrayBuffer());
}

async function restorePackage(root, origin, commit, digest, fetcher = fetch) {
  if (!/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin || '') ||
      !/^[a-f0-9]{40}$/.test(commit || '') || !isDigest(digest)) {
    throw new Error('Expected an exact Dev release and CloudFront origin');
  }

  const prefix = origin + '/releases/dev/' + commit + '/' + digest + '/';
  const provenanceBytes = await download(prefix + 'artifact-provenance.json', fetcher);
  if (hash(provenanceBytes) !== digest) throw new Error('Retained provenance digest does not match');

  const provenance = JSON.parse(provenanceBytes);
  if (provenance?.commit !== commit || provenance.environment !== environment ||
      !provenance.sha256 || typeof provenance.sha256 !== 'object' || Array.isArray(provenance.sha256)) {
    throw new Error('Retained provenance does not match the selected Dev release');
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

async function rollback({ bucket, distributionId, commit, digest, expected, confirmation }) {
  if (!/^vyracare-nf-dev-pilot-[a-f0-9]{12}$/.test(bucket || '') ||
      !/^E[A-Z0-9]+$/.test(distributionId || '')) throw new Error('Expected an isolated Dev bucket and distribution');
  if (expected !== undefined || confirmation !== undefined) {
    if (!/^"[a-f0-9]{32}(?:-[0-9]+)?"$/i.test(expected || '') || confirmation !== 'ROLLBACK DEV') {
      throw new Error('A pointer update requires its exact quoted S3 ETag and ROLLBACK DEV confirmation');
    }
  }
  const aws = process.platform === 'win32' ? 'aws.exe' : 'aws';
  const distribution = JSON.parse(execFileSync(aws,
    ['cloudfront', 'get-distribution', '--id', distributionId, '--output', 'json'],
    { encoding: 'utf8', stdio: 'pipe' })).Distribution;
  const origin = 'https://' + distribution?.DomainName;

  const root = await mkdtemp(path.join(tmpdir(), 'native-retained-'));
  try {
    await restorePackage(root, origin, commit, digest);
    const plan = planVersionedRelease(root, commit, environment, origin);
    checkDistribution(distribution, bucket, plan);
    checkLifecycle(bucket, execFileSync, environment);
    if (expected === undefined) {
      await verifyRemote(root, plan, fetch);
      return { entry: plan.nativeEntry, files: plan.files.length, updated: false };
    }
    const result = await promote({ root, commit, environment, origin, bucket, expected, store: awsStore(environment) });
    return { ...result, updated: true };
  } finally {
    await rm(root, { force: true, recursive: true });
  }
}

if (require.main === module) {
  const [bucket, distributionId, commit, digest, expected, confirmation, extra] = process.argv.slice(2);
  if (extra) {
    console.error('Unexpected rollback argument');
    process.exitCode = 1;
  } else {
    rollback({ bucket, distributionId, commit, digest, expected, confirmation })
      .then(result => console.log(JSON.stringify(result)))
      .catch(error => {
        console.error(error.message);
        process.exitCode = 1;
      });
  }
}

module.exports = { restorePackage, rollback };
