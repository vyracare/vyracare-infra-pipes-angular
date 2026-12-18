'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { checkDistribution, deploymentTarget, releaseShell, verifyArtifact } = require('./native-shell-release.cjs');

const sum = bytes => createHash('sha256').update(bytes).digest('hex');
const source = 'a'.repeat(40);
const packageId = 'b'.repeat(64);
const dev = deploymentTarget('dev');
const prefix = dev.releasePath + source + '/' + packageId + '/';
const old = Buffer.from('<script src="main.123abc.js" type="module"></script>');
const next = Buffer.from('<script src="/' + prefix + 'main-HASH1234.js" type="module"></script>');
const prior = sum(old);
const updated = sum(next);

function distribution(target = dev) {
  const DomainName = target.bucket + '.s3.us-east-1.amazonaws.com';
  return { Distribution: { DomainName: target.host, Status: 'Deployed', DistributionConfig: {
    DefaultRootObject: 'index.html',
    DefaultCacheBehavior: { TargetOriginId: 'root' },
    Origins: { Items: [
      { Id: 'assets', DomainName, OriginPath: '' },
      { Id: 'root', DomainName, OriginPath: target.originPath }
    ] },
    CacheBehaviors: { Items: [{ PathPattern: '/' + target.releasePath + '*', TargetOriginId: 'assets' }] }
  } } };
}

function artifact(t) {
  const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'shell-verify-'));
  t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const root = path.join(directory, prefix);
  fs.mkdirSync(root, { recursive: true });
  const manifest = JSON.stringify({ name: 'vyracare-app-shell', shared: [{ entries: { lib: 'shared.js' } }] });
  const contents = { 'main-HASH1234.js': 'import "./shared.js";', 'shared.js': 'export {};', 'remoteEntry.json': manifest };
  for (const [key, bytes] of Object.entries(contents)) fs.writeFileSync(path.join(root, key), bytes);
  fs.writeFileSync(path.join(root, 'index.html'), next);
  const plan = { environment: 'dev', sourceSha: source, packageSha256: packageId,
    releaseIndex: prefix + 'index.html', currentIndex: 'index.html', indexSha256: updated,
    files: Object.entries(contents).map(([relative, bytes]) => ({ relative, sha256: sum(bytes), key: prefix + relative })) };
  fs.writeFileSync(path.join(directory, 'release-plan.json'), JSON.stringify(plan));
  return { directory, root, plan };
}

function services() {
  const changes = [];
  const objects = new Map([[dev.indexKey, { bytes: old, etag: '"' + '1'.repeat(32) + '"', mime: 'text/html' }],
    ['main.123abc.js', { bytes: Buffer.from('export {};'), mime: 'text/javascript' }]]);
  const AWS = {
    distribution: async () => distribution(),
    get: async (target, key) => {
      if (!objects.has(key)) throw new Error('Object not found: ' + key);
      return objects.get(key);
    },
    put: async (target, key, bytes, options) => {
      const current = objects.get(key);
      if (options.ifMatch && current?.etag !== options.ifMatch) throw new Error('S3 precondition failed');
      if (!options.ifMatch && current) return false;
      objects.set(key, { bytes, mime: options.mime, cache: options.cache, etag: '"' + '2'.repeat(32) + '"' });
      changes.push(key);
      return true;
    },
    invalidate: async () => 'example-invalidation'
  };
  const fetch = async (target, key) => objects.get(key === 'index.html' ? target.indexKey : key);
  const confirm = async (target, expected) => assert.equal(sum(objects.get(target.indexKey).bytes), expected);
  return { AWS, objects, changes, fetch, confirm };
}

test('checks package scope and every byte of the versioned artifact', t => {
  const { directory, root } = artifact(t);
  assert.equal(verifyArtifact(directory, dev, source).files.length, 4);
  assert.throws(() => verifyArtifact(directory, deploymentTarget('hml'), source), /requested environment/);
  assert.throws(() => verifyArtifact(directory, dev, 'c'.repeat(40)), /requested environment/);
  fs.writeFileSync(path.join(root, 'shared.js'), 'different content');
  assert.throws(() => verifyArtifact(directory, dev, source), /checksum mismatch/);
});

test('rejects unlisted files and a release with a missing shared dependency', t => {
  const { directory, root, plan } = artifact(t);
  fs.writeFileSync(path.join(root, 'unlisted.js'), 'export {};');
  assert.throws(() => verifyArtifact(directory, dev, source), /outside the release plan/);
  fs.unlinkSync(path.join(root, 'unlisted.js'));
  fs.unlinkSync(path.join(root, 'shared.js'));
  plan.files = plan.files.filter(file => file.relative !== 'shared.js');
  fs.writeFileSync(path.join(directory, 'release-plan.json'), JSON.stringify(plan));
  assert.throws(() => verifyArtifact(directory, dev, source), /host manifest/);
});

test('rejects a shifted default origin and a cross-environment release behavior', () => {
  const wrong = distribution();
  wrong.Distribution.DistributionConfig.Origins.Items[1].OriginPath = '/different';
  assert.throws(() => checkDistribution(wrong, dev), /Unexpected default/);
  const hml = deploymentTarget('hml');
  assert.throws(() => checkDistribution(distribution(hml), deploymentTarget('production')), /Unexpected default/);
  assert.throws(() => deploymentTarget('constructor'), /Unknown/);
});

test('publishes with a backup and supports both idempotent retry and rollback', async t => {
  const { directory } = artifact(t);
  const candidate = verifyArtifact(directory, dev, source);
  const { AWS, objects, changes, fetch, confirm } = services();
  const options = { target: dev, operation: 'publish', candidate, expected: prior };
  await releaseShell(options, AWS, fetch, confirm);
  assert.equal(sum(objects.get(dev.indexKey).bytes), updated);
  assert.deepEqual(objects.get(dev.backupPath + prior + '/index.html').bytes, old);
  const writes = changes.length;
  await releaseShell(options, AWS, fetch, confirm);
  assert.equal(changes.length, writes);
  await releaseShell({ target: dev, operation: 'rollback', expected: updated, rollback: prior }, AWS, fetch, confirm);
  assert.equal(sum(objects.get(dev.indexKey).bytes), prior);
  assert.ok(objects.has(candidate.index.key));
});

test('keeps the default index when the CDN cannot prove immutable content', async t => {
  const { directory } = artifact(t);
  const candidate = verifyArtifact(directory, dev, source);
  const { AWS, changes, fetch, confirm } = services();
  const wrong = async (target, key) => ({ ...(await fetch(target, key)), cache: 'no-cache' });
  await assert.rejects(releaseShell({ target: dev, operation: 'publish', candidate, expected: prior }, AWS, wrong, confirm), /headers/);
  assert.ok(!changes.includes(dev.indexKey));
  await assert.rejects(releaseShell({ target: dev, operation: 'publish', candidate, expected: 'a'.repeat(64) }, AWS, fetch, confirm), /changed/);
});

test('read-only verification must match the active index and does not write', async t => {
  const { directory } = artifact(t);
  const candidate = verifyArtifact(directory, dev, source);
  const { AWS, changes, fetch, confirm } = services();
  await releaseShell({ target: dev, operation: 'verify', expected: prior }, AWS, fetch, confirm);
  await assert.rejects(releaseShell({ target: dev, operation: 'verify', candidate, expected: prior }, AWS, fetch, confirm),
    /does not match the verified artifact/);
  assert.deepEqual(changes, []);
});
