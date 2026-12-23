'use strict';

const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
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

test('static Dev role contracts temporarily accept the observed prior pin and the current pin only', () => {
  const file = path.join(__dirname, '..', 'native-dev-remaining-release-roles', 'main.tf.json');
  const config = JSON.parse(fs.readFileSync(file, 'utf8'));
  const roles = config.resource.aws_iam_role;
  const previousWorkflowSha = '4132bf17b1b2c4a963920fafe42c3d4cec2235cd';
  const currentWorkflowSha = '5e19c0bd18aa11962b035a6d1c3fedd9dd89d8b0';
  const expectedSubjects = {
    user: 'repo:vyracare/vyracare-app-user-mfe:environment:nf-oidc-pilot',
    profile: 'repo:vyracare/vyracare-app-profile-mfe:environment:nf-oidc-pilot',
    proceedings: 'repo:vyracare/vyracare-app-proceedings-mfe:environment:nf-oidc-pilot',
    finance: 'repo:vyracare@232079025/vyracare-app-finance-mfe@1455344612:environment:nf-oidc-pilot'
  };
  for (const remote of remotes) {
    for (const [kind, job] of [['uploader', 'upload'], ['promoter', 'promote']]) {
      const policy = JSON.parse(roles[remote + '_' + kind].assume_role_policy);
      const conditions = policy.Statement[0].Condition.StringEquals;
      assert.equal(policy.Statement.length, 2);
      assert.deepEqual(conditions[oidc + ':job_workflow_ref'], [
        'vyracare/vyracare-infra-pipes-angular/.github/workflows/pilot-release-' + job + '.yml@' + previousWorkflowSha,
        'vyracare/vyracare-infra-pipes-angular/.github/workflows/pilot-release-' + job + '.yml@' + currentWorkflowSha
      ]);
      assert.equal(conditions[oidc + ':ref'], 'refs/heads/experiment/native-federation-' + remote);
      assert.equal(conditions[oidc + ':sub'], expectedSubjects[remote]);
      assert.equal(conditions[oidc + ':aud'], 'sts.amazonaws.com');
      const mainConditions = policy.Statement[1].Condition.StringEquals;
      assert.equal(mainConditions[oidc + ':ref'], 'refs/heads/main');
      assert.equal(mainConditions[oidc + ':job_workflow_ref'],
        'vyracare/vyracare-infra-pipes-angular/.github/workflows/pilot-release-' + job + '.yml@' + currentWorkflowSha);
      assert.equal(mainConditions[oidc + ':sub'], expectedSubjects[remote]);
      assert.equal(mainConditions[oidc + ':aud'], 'sts.amazonaws.com');
    }
  }
});

for (const remote of remotes) {
  test('binds both roles to the single isolated bucket and the exact ' + remote + ' ref', () => {
    const bucket = bucketFor(remote);
    const callerRef = 'refs/heads/experiment/native-federation-' + remote;
    const data = planDevReleaseRoles({ ...approved, remote, bucket, callerRef });
    for (const [kind, workflow] of [['uploader', 'upload'], ['promoter', 'promote']]) {
      const policy = data[kind].trust;
      assert.equal(policy.Statement.length, 2);
      const statement = policy.Statement[0].Condition.StringEquals;
      const subject = remote === 'finance' ? 'repo:vyracare@232079025/vyracare-app-finance-mfe@1455344612' : 'repo:vyracare/vyracare-app-' + remote + '-mfe';
      assert.equal(statement[oidc + ':sub'], subject + ':environment:nf-oidc-pilot');
      assert.equal(statement[oidc + ':ref'], callerRef);
      assert.equal(statement[oidc + ':job_workflow_ref'], 'vyracare/vyracare-infra-pipes-angular/.github/workflows/pilot-release-' + workflow + '.yml@' + workflowSha);
      const mainStatement = policy.Statement[1].Condition.StringEquals;
      assert.equal(mainStatement[oidc + ':ref'], 'refs/heads/main');
      assert.equal(mainStatement[oidc + ':job_workflow_ref'], 'vyracare/vyracare-infra-pipes-angular/.github/workflows/pilot-release-' + workflow + '.yml@' + workflowSha);
      assert.equal(mainStatement[oidc + ':sub'], subject + ':environment:nf-oidc-pilot');
      assert.ok(data[kind].permissions.Statement.every(grant => String(grant.Resource).includes(bucket) || String(grant.Resource).endsWith('/' + approved.distributionId)));
    }
    const other = remotes.find(name => name !== remote);
    assert.throws(() => planDevReleaseRoles({ ...approved, remote, bucket: bucketFor(other), callerRef }));
    assert.throws(() => planDevReleaseRoles({ ...approved, remote, bucket, callerRef: 'refs/heads/experiment/native-federation-' + other }));
  });
}
