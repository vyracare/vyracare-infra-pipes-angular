'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const path = require('node:path');
const script = path.join(__dirname, 'verify-real-dev-token.cjs');

test('rejects invalid pilot contexts before requesting or exposing a token', () => {
  const base = {
    ...process.env,
    GITHUB_REPOSITORY: 'vyracare/vyracare-app-dashboard-mfe',
    GITHUB_REF: 'refs/heads/develop',
    EXPECTED_WORKFLOW_SHA: 'a'.repeat(40),
    ACTIONS_ID_TOKEN_REQUEST_URL: 'https://invalid.example.invalid/token',
    ACTIONS_ID_TOKEN_REQUEST_TOKEN: 'synthetic-secret-do-not-print'
  };
  for (const patch of [
    {},
    { GITHUB_REF: 'refs/heads/main' },
    { GITHUB_REPOSITORY: 'other/repository' },
    { EXPECTED_WORKFLOW_SHA: 'main' },
    { ACTIONS_ID_TOKEN_REQUEST_URL: '' }
  ]) {
    const result = spawnSync(process.execPath, [script], { env: { ...base, ...patch }, encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /OIDC verification failed/);
    assert.ok(!`${result.stdout}${result.stderr}`.includes('synthetic-secret-do-not-print'));
  }
});
