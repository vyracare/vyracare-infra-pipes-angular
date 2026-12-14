'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { assertPilotRole } = require('./oidc-dev-pilot-role.cjs');

test('accepts only a specifically named role in the intended account', () => {
  assert.doesNotThrow(() => assertPilotRole('arn:aws:iam::510253726006:role/vyracare-nf-oidc-pilot-123456abcdef'));
  for (const value of [undefined, '', '*', 'arn:aws:iam::123456789012:role/vyracare-nf-oidc-pilot-123456abcdef',
    'arn:aws:iam::510253726006:role/Admin', 'arn:aws:iam::510253726006:role/path/vyracare-nf-oidc-pilot-123456abcdef',
    'arn:aws:iam::510253726006:role/vyracare-nf-oidc-pilot-123456abcdef/extra']) {
    assert.throws(() => assertPilotRole(value), /Invalid dev pilot role/);
  }
});
