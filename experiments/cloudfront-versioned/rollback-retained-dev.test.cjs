'use strict';

const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const { mkdtemp, readFile, rm } = require('node:fs/promises');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { test } = require('node:test');
const { restorePackage, rollback, verifyAngularCoreCompatibility } = require('./rollback-retained-dev.cjs');

const digest = body => createHash('sha256').update(body).digest('hex');
const origin = 'https://test123.cloudfront.net';
const commit = 'a'.repeat(40);
const files = { 'native/remoteEntry.json': '{"name":"finance"}', 'remoteEntry.js': 'export {}' };

async function fixture(t, { hashes, servedFiles = files, stage = 'dev', requestStage = 'dev', expectedDigest } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), 'retained-rollback-test-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const provenance = JSON.stringify({
    commit,
    environment: stage,
    sha256: hashes || Object.fromEntries(Object.entries(files).map(([name, body]) => [name, digest(body)])),
  });
  const releaseDigest = expectedDigest || digest(provenance);
  const prefix = origin + '/releases/' + requestStage + '/' + commit + '/' + releaseDigest + '/';
  const requests = [];
  const fetcher = async (url, options) => {
    assert.equal(options.redirect, 'error');
    assert.ok(url.startsWith(prefix));
    const file = url.slice(prefix.length);
    requests.push(file);
    if (file === 'artifact-provenance.json') return new Response(provenance);
    return file in servedFiles ? new Response(servedFiles[file]) : new Response(null, { status: 404 });
  };
  return { root, releaseDigest, requests, fetcher };
}

test('recreates the published package from content-addressed objects', async t => {
  const { root, releaseDigest, fetcher } = await fixture(t);
  await restorePackage(root, origin, commit, releaseDigest, fetcher);
  for (const [file, body] of Object.entries(files)) {
    assert.equal(await readFile(path.join(root, file), 'utf8'), body);
  }
});

test('rejects an incorrect provenance digest and another environment', async t => {
  for (const [options, error] of [
    [{ expectedDigest: 'b'.repeat(64) }, /provenance digest/],
    [{ stage: 'hml' }, /selected DEV release/],
  ]) {
    const { root, releaseDigest, requests, fetcher } = await fixture(t, options);
    await assert.rejects(restorePackage(root, origin, commit, releaseDigest, fetcher), error);
    assert.deepEqual(requests, ['artifact-provenance.json']);
  }
});

test('rejects escaping paths and case collisions before fetching any assets', async t => {
  for (const names of [
    ['../remoteEntry.js'], ['native/../remoteEntry.js'], ['native/%2e%2e/foo'], ['RemoteEntry.js', 'remoteentry.js'],
  ]) {
    const hashes = Object.fromEntries(names.map(name => [name, 'b'.repeat(64)]));
    const { root, releaseDigest, requests, fetcher } = await fixture(t, { hashes });
    await assert.rejects(restorePackage(root, origin, commit, releaseDigest, fetcher), /Invalid retained file reference/);
    assert.deepEqual(requests, ['artifact-provenance.json']);
  }
});

test('fails when CDN bytes differ from the release manifest', async t => {
  const { root, releaseDigest, fetcher } = await fixture(t, { servedFiles: { ...files, 'remoteEntry.js': 'tampered' } });
  await assert.rejects(restorePackage(root, origin, commit, releaseDigest, fetcher), /Retained object digest does not match/);
});

test('requires a conditional write and exact Dev confirmation before calling AWS', async () => {
  const options = { bucket: 'vyracare-nf-dev-pilot-123456789abc', distributionId: 'EEXAMPLE' };
  await assert.rejects(rollback({ ...options, expected: 'create', confirmation: 'ROLLBACK DEV' }), /exact quoted S3 ETag/);
  await assert.rejects(rollback({ ...options, expected: '"' + 'b'.repeat(32) + '"' }), /ROLLBACK DEV confirmation/);
  await assert.rejects(rollback({ ...options, bucket: 'vyracare-nf-hml-pilot-123456789abc' }), /isolated DEV bucket/);
});

test('recreates retained HML and production releases in their own environment', async t => {
  for (const stage of ['hml', 'production']) {
    const { root, releaseDigest, fetcher } = await fixture(t, { stage, requestStage: stage });
    await restorePackage(root, origin, commit, releaseDigest, fetcher, stage);
    assert.equal(await readFile(path.join(root, 'native', 'remoteEntry.json'), 'utf8'), files['native/remoteEntry.json']);
  }
});

test('rejects cross-environment writes and confirmation for a different environment', async () => {
  const common = { distributionId: 'EEXAMPLE', expected: '"' + 'b'.repeat(32) + '"' };
  for (const environment of ['hml', 'production']) {
    const bucket = 'vyracare-nf-' + environment + '-pilot-123456789abc';
    await assert.rejects(rollback({ ...common, environment, bucket, confirmation: 'ROLLBACK DEV' }), /confirmation/);
    await assert.rejects(rollback({ ...common, bucket, confirmation: 'ROLLBACK DEV' }), /isolated DEV bucket/);
  }
});

test('rejects an individual production rollback that changes the strict Angular singleton', () => {
  const manifest = (version, requiredVersion = version) => ({ shared: [
    { packageName: '@angular/core', version, requiredVersion, singleton: true, strictVersion: true },
  ] });
  const current = manifest('22.3.4');
  assert.doesNotThrow(() => verifyAngularCoreCompatibility(current, manifest('22.3.4')));
  assert.throws(() => verifyAngularCoreCompatibility(current, manifest('22.3.0')), /changes the production Angular Core contract/);
  assert.throws(() => verifyAngularCoreCompatibility(current, manifest('22.3.4', '^22.3.4')), /changes the production Angular Core contract/);
  assert.throws(() => verifyAngularCoreCompatibility(current, { shared: [] }), /strict singleton Angular Core contract/);
});
