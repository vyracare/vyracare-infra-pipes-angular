'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateEnvironments } = require('./iam-validate-environments.cjs');

test('validates both policies of both roles for three isolated environments', () => {
  const seen = [];
  const result = validateEnvironments((policy, part) => { seen.push({policy, part}); return []; });
  assert.equal(result.passed, true);
  assert.equal(seen.length, 12);
  assert.equal(seen.filter(item => item.part === 'trust').length, 6);
  const hml = result.results.filter(item => item.environment === 'hml');
  assert.equal(hml.length, 4);
  const hmlTrust = seen[5].policy.Statement[0].Condition.StringEquals;
  assert.equal(hmlTrust['token.actions.githubusercontent.com:ref'], 'refs/heads/release/v2026.12.14.1');
});

test('does not approve policies with errors or security warnings', () => {
  for (const findingType of ['ERROR', 'SECURITY_WARNING']) {
    const result = validateEnvironments(() => [{ findingType, issueCode:'SYNTHETIC' }]);
    assert.equal(result.passed, false);
    assert.equal(result.results[0].findings[0].type, findingType);
  }
});

test('propagates access denial and refuses malformed responses', () => {
  assert.throws(() => validateEnvironments(() => { throw Error('AccessDenied'); }), /AccessDenied/);
  assert.throws(() => validateEnvironments(() => undefined), /Invalid policy validation response/);
  assert.throws(() => validateEnvironments(() => [{}]), /Invalid policy validation response/);
});
