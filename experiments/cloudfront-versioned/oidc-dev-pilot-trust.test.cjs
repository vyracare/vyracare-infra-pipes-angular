'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pilotTrust } = require('./oidc-dev-pilot-trust.cjs');
test('builds a trust policy limited to exact dev repository, branch and pinned verifier', () => {
  const sha = 'a'.repeat(40), statement = pilotTrust(sha).Statement[0], condition = statement.Condition.StringEquals;
  assert.equal(statement.Principal.Federated, 'arn:aws:iam::510253726006:oidc-provider/token.actions.githubusercontent.com');
  assert.equal(statement.Action, 'sts:AssumeRoleWithWebIdentity');
  assert.equal(condition['token.actions.githubusercontent.com:aud'], 'sts.amazonaws.com');
  assert.equal(condition['token.actions.githubusercontent.com:sub'], 'repo:vyracare@232079025/vyracare-app-dashboard-mfe@1455344612:environment:dev');
  assert.equal(condition['token.actions.githubusercontent.com:ref'], 'refs/heads/develop');
  assert.equal(condition['token.actions.githubusercontent.com:job_workflow_ref'], `vyracare/vyracare-infra-pipes-angular/.github/workflows/verify-native-oidc-dev.yml@${sha}`);
  assert.throws(() => pilotTrust('main'), /SHA/);
  assert.throws(() => pilotTrust('*'), /SHA/);
});
