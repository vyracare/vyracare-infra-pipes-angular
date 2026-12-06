'use strict';

// Read-only observation against a temporary CloudFront pilot and a verified artifact.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { planVersionedRelease } = require('../../scripts/plan-versioned-release.cjs');

const [root, origin] = process.argv.slice(2);
if (!root || !/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin || '')) throw new Error('Expected artifact and isolated CloudFront origin');
const meta = JSON.parse(fs.readFileSync(path.join(root, 'artifact-provenance.json')));
if (meta.environment !== 'dev') throw new Error('Only a dev pilot artifact is supported');
const plan = planVersionedRelease(root, meta.commit, 'dev', origin);
const expected = crypto.createHash('sha256').update(fs.readFileSync(path.join(root, 'native/remoteEntry.json'))).digest('hex');

(async () => {
  const samples = [];
  for (let i = 0; i < 6; i++) {
    const response = await fetch(plan.nativeEntry, { redirect: 'error', signal: AbortSignal.timeout(15000) });
    if (!response.ok) throw new Error(`CloudFront returned ${response.status}`);
    const actual = crypto.createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
    if (actual !== expected) throw new Error('CloudFront entry hash differs from the artifact');
    const cacheControl = response.headers.get('cache-control') || '';
    if (!cacheControl.toLowerCase().includes('no-cache')) throw new Error('Expected no-cache artifact header');
    samples.push({ cache: response.headers.get('x-cache') || '', age: response.headers.get('age') || null });
  }
  console.log(JSON.stringify({ commit: meta.commit, environment: meta.environment, cacheControl: 'no-cache', samples }));
})().catch(error => { console.error(error.message); process.exitCode = 1; });
