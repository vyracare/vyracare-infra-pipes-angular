'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { observationContext } = require('./verify-real-deployment-token.cjs');

const repository = 'vyracare/vyracare-app-dashboard-mfe';
const sha = 'a'.repeat(40);
const valid = [
  ['dev', 'refs/heads/develop'],
  ['hml', 'refs/heads/release/v2026.12.17.9'],
  ['production', 'refs/heads/main'],
];

for (const [environment, ref] of valid) {
  test('accepts only the expected ref and pinned workflow for ' + environment, () => {
    const context = observationContext(environment, ref, sha, repository);
    assert.equal(context.environment, environment);
    assert.equal(context.releaseRef, environment === 'hml' ? ref : undefined);
    assert.match(context.uploaderWorkflow, new RegExp('@' + sha + '$'));
    for (const [, otherRef] of valid.filter(([, value]) => value !== ref)) {
      assert.throws(() => observationContext(environment, otherRef, sha, repository));
    }
  });
}

test('rejects an environment that is not allowed, broad refs and untrusted callers', () => {
  assert.throws(() => observationContext('qa', 'refs/heads/main', sha, repository));
  assert.throws(() => observationContext('hml', 'refs/heads/release/test', sha, repository));
  assert.throws(() => observationContext('hml', valid[1][1], 'main', repository));
  assert.throws(() => observationContext('production', 'refs/heads/main', sha, 'other/repo'));
});
