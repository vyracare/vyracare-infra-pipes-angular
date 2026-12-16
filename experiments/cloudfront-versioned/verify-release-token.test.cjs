'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { verifyReleaseToken } = require('./verify-release-token.cjs');

const { publicKey, privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'synthetic', alg: 'RS256', use: 'sig' }] };
const uploaderWorkflow = `vyracare/vyracare-infra-pipes-angular/.github/workflows/upload.yml@${'a'.repeat(40)}`;
const promoterWorkflow = `vyracare/vyracare-infra-pipes-angular/.github/workflows/promote.yml@${'b'.repeat(40)}`;
const repo = 'vyracare/vyracare-app-dashboard-mfe';
function sign(claims) {
  const encode = value => Buffer.from(JSON.stringify(value)).toString('base64url');
  const base = `${encode({ alg: 'RS256', kid: 'synthetic' })}.${encode(claims)}`;
  return `${base}.${crypto.sign('RSA-SHA256', Buffer.from(base), privateKey).toString('base64url')}`;
}
function scenario(environment, role) {
  const releaseRef = 'refs/heads/release/v2026.12.14.1';
  const options = { environment, role, uploaderWorkflow, promoterWorkflow, ...(environment === 'hml' ? { releaseRef } : {}) };
  const workflow = role === 'uploader' ? uploaderWorkflow : promoterWorkflow;
  const ref = environment === 'dev' ? 'refs/heads/develop' : environment === 'hml' ? releaseRef : 'refs/heads/main';
  return { options, claims: { iss: 'https://token.actions.githubusercontent.com', aud: 'sts.amazonaws.com',
    repository: repo, environment, ref, sub: `repo:vyracare@232079025/vyracare-app-dashboard-mfe@1455344612:environment:${environment}`,
    job_workflow_ref: workflow, job_workflow_sha: workflow.split('@')[1], iat: 1000, exp: 1200 } };
}

test('accepts signed claims only for each exact environment and role', () => {
  for (const env of ['dev', 'hml', 'production']) for (const role of ['uploader', 'promoter']) {
    const { options, claims } = scenario(env, role);
    assert.equal(verifyReleaseToken(sign(claims), jwks, options, 1100).audience, true);
    assert.throws(() => verifyReleaseToken(sign(claims), jwks, { ...options, role: role === 'uploader' ? 'promoter' : 'uploader' }, 1100), /workflow/);
  }
});

test('rejects mismatched or missing security claims and expiration', () => {
  const { options, claims } = scenario('hml', 'uploader');
  for (const key of ['iss', 'aud', 'sub', 'repository', 'environment', 'ref', 'job_workflow_ref', 'job_workflow_sha']) {
    assert.throws(() => verifyReleaseToken(sign({ ...claims, [key]: 'wrong' }), jwks, options, 1100), /claim validation/);
    const missing = { ...claims }; delete missing[key];
    assert.throws(() => verifyReleaseToken(sign(missing), jwks, options, 1100), /claim validation/);
  }
  assert.throws(() => verifyReleaseToken(sign({ ...claims, exp: 1000 }), jwks, options, 1100), /validity/);
  assert.throws(() => verifyReleaseToken(sign(claims), jwks, { ...options, releaseRef: 'refs/heads/release/*' }, 1100), /release ref/);
});

test('rejects the former name-only subject for an immutable-subject repository', () => {
  const { options, claims } = scenario('dev', 'uploader');
  assert.throws(() => verifyReleaseToken(sign({ ...claims, sub: `repo:${repo}:environment:dev` }), jwks, options, 1100), /subject/);
});

test('rejects forged signatures and invalid options', () => {
  const { options, claims } = scenario('dev', 'uploader');
  const token = sign(claims);
  assert.throws(() => verifyReleaseToken(token, { keys: [] }, options, 1100), /key/);
  assert.throws(() => verifyReleaseToken(token, jwks, { ...options, role: 'other' }, 1100), /role/);
  const parts = token.split('.'); parts[1] = Buffer.from('{}').toString('base64url');
  assert.throws(() => verifyReleaseToken(parts.join('.'), jwks, options, 1100), /signature/);
});
