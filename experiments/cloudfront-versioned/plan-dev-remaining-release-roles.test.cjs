'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { test } = require('node:test');
const { planDevReleaseRoles } = require('./plan-dev-release-roles.cjs');

const remotes = ['user', 'profile', 'proceedings', 'finance'];
const workflowSha = 'a'.repeat(40);
const oidc = 'token.actions.githubusercontent.com';
const approved = {
  account: '510253726006',
  distributionId: 'EABCDEV1234',
  workflowSha,
  githubEnvironment: 'nf-oidc-pilot',
};
function bucketFor(remote) {
  const suffix = crypto.createHash('sha256').update('vyracare/native-federation/dev/pilot/' + remote).digest('hex').slice(0, 12);
  return 'vyracare-nf-dev-pilot-' + suffix;
}

for (const remote of remotes) {
  test('binds both roles to the single isolated bucket and the exact ' + remote + ' ref', () => {
    const bucket = bucketFor(remote);
    const callerRef = 'refs/heads/experiment/native-federation-' + remote;
    const data = planDevReleaseRoles({ ...approved, remote, bucket, callerRef });
    for (const [kind, workflow] of [['uploader', 'upload'], ['promoter', 'promote']]) {
      const statement = data[kind].trust.Statement[0].Condition.StringEquals;
      const subject = remote === 'finance' ? 'repo:vyracare@232079025/vyracare-app-finance-mfe@1455344612' : 'repo:vyracare/vyracare-app-' + remote + '-mfe';
      assert.equal(statement[oidc + ':sub'], subject + ':environment:nf-oidc-pilot');
      assert.equal(statement[oidc + ':ref'], callerRef);
      assert.equal(statement[oidc + ':job_workflow_ref'], 'vyracare/vyracare-infra-pipes-angular/.github/workflows/pilot-release-' + workflow + '.yml@' + workflowSha);
      assert.ok(data[kind].permissions.Statement.every(grant => String(grant.Resource).includes(bucket) || String(grant.Resource).endsWith('/' + approved.distributionId)));
    }
    const other = remotes.find(name => name !== remote);
    assert.throws(() => planDevReleaseRoles({ ...approved, remote, bucket: bucketFor(other), callerRef }));
    assert.throws(() => planDevReleaseRoles({ ...approved, remote, bucket, callerRef: 'refs/heads/experiment/native-federation-' + other }));
  });
}
