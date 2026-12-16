'use strict';

const assert = require('node:assert/strict');
const { test } = require('node:test');
const { planDevReleaseRoles } = require('./plan-dev-release-roles.cjs');

const input = {
  account: '510253726006',
  bucket: 'vyracare-nf-dev-pilot-012345abcdef',
  distributionId: 'EEXAMPLE01',
  workflowSha: 'a'.repeat(40),
  callerRef: 'refs/heads/experiment/native-federation-dashboard',
  githubEnvironment: 'nf-oidc-pilot'
};
const prefix = 'token.actions.githubusercontent.com:';

test('fits the actual Dev-only workflows and pins each role to its own reusable workflow', () => {
  const plan = planDevReleaseRoles(input);
  assert.equal(plan.appliesChanges, false);
  assert.equal(plan.uploader.roleName, 'vyracare-nf-release-up-012345abcdef');
  assert.equal(plan.promoter.roleName, 'vyracare-nf-release-promote-012345abcdef');
  for (const [role, job] of [[plan.uploader, 'upload'], [plan.promoter, 'promote']]) {
    const conditions = role.trust.Statement[0].Condition.StringEquals;
    assert.equal(conditions[prefix + 'aud'], 'sts.amazonaws.com');
    assert.equal(conditions[prefix + 'sub'], 'repo:vyracare/vyracare-app-dashboard-mfe:environment:nf-oidc-pilot');
    assert.equal(conditions[prefix + 'ref'], input.callerRef);
    assert.equal(conditions[prefix + 'job_workflow_ref'],
      'vyracare/vyracare-infra-pipes-angular/.github/workflows/pilot-release-' + job + '.yml@' + input.workflowSha);
    assert.deepEqual(role.permissions.Statement.find(statement => statement.Action === 'cloudfront:GetDistribution'), {
      Sid: 'ReadPilotDistribution',
      Effect: 'Allow',
      Action: 'cloudfront:GetDistribution',
      Resource: 'arn:aws:cloudfront::510253726006:distribution/EEXAMPLE01'
    });
  }
});

test('keeps release and pointer write permissions separate', () => {
  const { uploader, promoter } = planDevReleaseRoles(input);
  const targets = role => role.permissions.Statement
    .filter(statement => statement.Action === 's3:PutObject')
    .map(statement => statement.Resource);
  assert.deepEqual(targets(uploader), ['arn:aws:s3:::' + input.bucket + '/releases/dev/*']);
  assert.deepEqual(targets(promoter), Array(2).fill('arn:aws:s3:::' + input.bucket + '/pointers/dev/current.json'));
});

test('rejects the stable branch, environment, bucket and mutable workflow references', () => {
  for (const patch of [
    { account: '111111111111' },
    { callerRef: 'refs/heads/develop' },
    { githubEnvironment: 'dev' },
    { bucket: 'vyracare-nf-hml-pilot-012345abcdef' },
    { bucket: 'vyracare-dashboard-dev' },
    { workflowSha: 'refs/heads/main' },
    { distributionId: '*' }
  ]) {
    assert.throws(() => planDevReleaseRoles({ ...input, ...patch }));
  }
});
