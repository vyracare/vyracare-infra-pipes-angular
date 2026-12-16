'use strict';

// Offline only: all storage, CDN responses and pointer writes remain in memory.
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { uploadRelease } = require('./upload-release.cjs');
const { promote } = require('./promote.cjs');

const origin = 'https://example.cloudfront.net';
const bucket = 'vyracare-nf-pilot-123456abcdef';
const digest = value => crypto.createHash('sha256').update(value).digest('hex');

async function exercise(environment, oldRoot, newRoot) {
  const oldMeta = JSON.parse(fs.readFileSync(path.join(oldRoot, 'artifact-provenance.json')));
  const newMeta = JSON.parse(fs.readFileSync(path.join(newRoot, 'artifact-provenance.json')));
  if (oldMeta.environment !== environment || newMeta.environment !== environment || oldMeta.commit === newMeta.commit) {
    throw new Error('Expected two distinct artifacts for the requested environment');
  }
  const objects = new Map();
  let pointer = null;
  let etag = null;
  const releaseStore = {
    async putIfAbsent(request) {
      if (objects.has(request.key)) return 'exists';
      objects.set(request.key, { ...request, body: Buffer.from(request.body) });
      return 'created';
    },
    async get({ key }) { return objects.get(key); }
  };
  const pointerStore = {
    async put(request) {
      assert.equal(request.key, `pointers/${environment}/current.json`);
      if (request.ifNoneMatch === '*' && pointer !== null) throw new Error('precondition');
      if (request.ifMatch && request.ifMatch !== etag) throw new Error('precondition');
      pointer = request.body;
      etag = crypto.createHash('md5').update(pointer).digest('hex');
    }
  };
  const fetcher = async url => {
    const key = new URL(url).pathname.slice(1);
    const object = objects.get(key);
    if (!object) return new Response('', { status: 404 });
    return new Response(object.body, { status: 200, headers: {
      'content-type': object.contentType,
      'cache-control': object.cacheControl,
      'access-control-allow-origin': '*'
    } });
  };
  const request = (root, meta) => ({ root, commit: meta.commit, environment, origin, bucket });
  const old = request(oldRoot, oldMeta), next = request(newRoot, newMeta);
  await assert.rejects(promote({ ...old, expected: 'create', store: pointerStore, fetcher }), /unavailable/);
  assert.equal(pointer, null, 'partial upload must not change pointer');
  const uploadedOld = await uploadRelease({ ...old, store: releaseStore });
  assert.deepEqual(await uploadRelease({ ...old, store: releaseStore }), {
    prefix: uploadedOld.prefix,
    created: 0,
    verified: uploadedOld.created
  }, 'repeated upload must verify existing objects');
  const initial = await promote({ ...old, expected: 'create', store: pointerStore, fetcher });
  const oldEtag = etag;
  const uploadedNew = await uploadRelease({ ...next, store: releaseStore });
  const candidate = [...objects.entries()].find(([key]) => key.startsWith(`${uploadedNew.prefix}/`) && key.endsWith('/native/remoteEntry.json'));
  assert.ok(candidate, 'new release entry must exist');
  const originalBody = candidate[1].body;
  candidate[1].body = Buffer.from('modified content');
  await assert.rejects(promote({ ...next, expected: oldEtag, store: pointerStore, fetcher }), /Hash mismatch/);
  assert.equal(etag, oldEtag, 'corrupt CDN content must not change pointer');
  candidate[1].body = originalBody;
  const switched = await promote({ ...next, expected: oldEtag, store: pointerStore, fetcher });
  assert.ok((await fetcher(initial.entry)).ok, 'previous release must still serve an open client');
  const newEtag = etag;
  await assert.rejects(promote({ ...old, expected: oldEtag, store: pointerStore, fetcher }), /precondition/);
  assert.equal(JSON.parse(pointer).nativeEntry, switched.entry, 'stale ETag must not roll back');
  const reverted = await promote({ ...old, expected: newEtag, store: pointerStore, fetcher });
  assert.equal(reverted.entry, initial.entry);
  assert.ok((await fetcher(switched.entry)).ok, 'reverted release must still serve an open client');
  assert.notEqual(etag, oldEtag, 'rollback must create a distinct pointer revision');
  const oldEntry = objects.get(new URL(initial.entry).pathname.slice(1));
  assert.ok(oldEntry && digest(oldEntry.body) === digest(fs.readFileSync(path.join(oldRoot, 'native/remoteEntry.json'))));
  assert.ok([...objects.keys()].every(key => key.startsWith(`releases/${environment}/`)));
  console.log(`${environment}: ${uploadedOld.created}+${uploadedNew.created} arquivos, promocao, conflito e rollback simulados`);
}

(async () => {
  const args = process.argv.slice(2);
  const environments = ['dev', 'hml', 'production'];
  if (args.length === 3 && environments.includes(args[0])) {
    await exercise(args[0], path.resolve(args[1]), path.resolve(args[2]));
    return;
  }
  if (args.length !== 6) {
    throw new Error('Usage: node release-lifecycle-offline.cjs ENVIRONMENT OLD NEW, or supply all six paths in Dev, HML and production order');
  }
  for (const [i, environment] of environments.entries()) {
    await exercise(environment, path.resolve(args[i * 2]), path.resolve(args[i * 2 + 1]));
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
