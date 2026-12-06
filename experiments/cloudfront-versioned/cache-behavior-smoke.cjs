'use strict';

// Writes two synthetic objects only to a newly-created pilot bucket. Cleanup is
// deliberately separate so the operator can verify the exact objects first.
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const [bucket, distribution, origin] = process.argv.slice(2);
if (!/^vyracare-nf-pilot-[a-f0-9]{12}$/.test(bucket || '') || !/^E[A-Z0-9]+$/.test(distribution || '') || !/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin || '')) {
  throw new Error('An isolated pilot bucket, distribution and CloudFront origin are required');
}
const aws = process.platform === 'win32' ? 'aws.exe' : 'aws';
function call(args) { return JSON.parse(cp.execFileSync(aws, args.concat(['--output', 'json']), { encoding: 'utf8', stdio: 'pipe' })); }
const info = call(['cloudfront', 'get-distribution', '--id', distribution]).Distribution;
if (`https://${info.DomainName}` !== origin || !info.DistributionConfig.Origins.Items.some(item => item.DomainName.startsWith(`${bucket}.s3.`))) {
  throw new Error('Distribution does not belong to the specified pilot bucket');
}
const config = info.DistributionConfig;
const releaseBehavior = (config.CacheBehaviors?.Items || []).find(item => item.PathPattern === '/releases/*');
if (config.DefaultCacheBehavior.CachePolicyId !== '4135ea2d-6df8-44a3-9df3-4b5a84be39ad' || releaseBehavior?.CachePolicyId !== '658327ea-f89d-4fab-a63d-7e88639e58f6') {
  throw new Error('Expected no-cache pointer and optimized release policies');
}
const releaseKey = `releases/dev/${'a'.repeat(40)}/${'b'.repeat(64)}/native/cache-probe.js`;
const pointerKey = 'pointers/dev/current.json';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vyracare-cache-probe-'));
const releaseFile = path.join(dir, 'release.js');
const pointerFile = path.join(dir, 'pointer.json');
function writePointer(revision) { fs.writeFileSync(pointerFile, JSON.stringify({ revision })); }
function put(key, file, type, cache, condition, value) {
  return call(['s3api', 'put-object', '--bucket', bucket, '--key', key, '--body', file, '--content-type', type, '--cache-control', cache, condition, value]);
}
async function get(key) {
  const response = await fetch(`${origin}/${key}`, { redirect: 'error', signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw new Error(`CloudFront returned ${response.status} for ${key}`);
  return { body: await response.text(), cache: response.headers.get('x-cache') || '' };
}
(async () => {
  try {
    fs.writeFileSync(releaseFile, '/* synthetic cache probe */');
    writePointer('initial');
    put(releaseKey, releaseFile, 'text/javascript', 'public, max-age=600', '--if-none-match', '*');
    const initial = put(pointerKey, pointerFile, 'application/json', 'no-cache, no-store, max-age=0', '--if-none-match', '*');
    let hit = false;
    for (let attempt = 0; attempt < 8; attempt++) {
      const response = await get(releaseKey);
      assert.equal(response.body, '/* synthetic cache probe */');
      if (/hit from cloudfront/i.test(response.cache)) { hit = true; break; }
      await new Promise(resolve => setTimeout(resolve, 1200));
    }
    assert.ok(hit, 'Versioned release did not produce a CloudFront cache hit');
    assert.equal(JSON.parse((await get(pointerKey)).body).revision, 'initial');
    writePointer('updated');
    put(pointerKey, pointerFile, 'application/json', 'no-cache, no-store, max-age=0', '--if-match', initial.ETag);
    assert.equal(JSON.parse((await get(pointerKey)).body).revision, 'updated', 'Pointer must reflect the update immediately');
    console.log(`PASS: cache hit em release e ponteiro atualizado; objetos: ${releaseKey}, ${pointerKey}`);
  } finally {
    for (const file of [releaseFile, pointerFile]) if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
})().catch(error => { console.error(error.message); process.exitCode = 1; });
