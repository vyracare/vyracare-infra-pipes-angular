'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const config = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'experiments', 'native-shell-release', 'roles', 'main.tf.json'), 'utf8'));
const revision = 'vyracare/vyracare-infra-pipes-angular/.github/workflows/native-shell-release.yml@27dea56945a10bb322e870193bb2d2af755c86b0';
const environments = {
  dev: { subject: 'repo:vyracare/vyracare-infra-pipes-angular:environment:native-shell-dev', index: 'arn:aws:s3:::vyracare-app-shell-dev/??????????????/index.html' },
  hml: { subject: 'repo:vyracare/vyracare-infra-pipes-angular:environment:native-shell-hml', index: 'arn:aws:s3:::vyracare-app-shell/blue/??????????????/index.html' },
  production: { subject: 'repo:vyracare/vyracare-infra-pipes-angular:environment:native-shell-production', index: 'arn:aws:s3:::vyracare-app-shell/green/??????????????/index.html' }
};

test('all Native shell roles trust only the merged release workflow revision', () => {
  for (const [environment, expected] of Object.entries(environments)) {
    const trust = JSON.parse(config.resource.aws_iam_role[environment].assume_role_policy);
    const values = trust.Statement[0].Condition.StringEquals;
    assert.equal(values['token.actions.githubusercontent.com:aud'], 'sts.amazonaws.com');
    assert.equal(values['token.actions.githubusercontent.com:sub'], expected.subject);
    assert.equal(values['token.actions.githubusercontent.com:ref'], 'refs/heads/main');
    assert.equal(values['token.actions.githubusercontent.com:job_workflow_ref'], revision);
  }
});

test('each environment can read and conditionally replace only its timestamp-shaped index', () => {
  for (const [environment, expected] of Object.entries(environments)) {
    const policy = JSON.parse(config.resource.aws_iam_role_policy[environment].policy);
    const read = policy.Statement.find(statement => statement.Sid === 'ReadShell');
    const replace = policy.Statement.find(statement => statement.Sid === 'ReplaceOnlyCurrentIndex');
    assert.ok(read);
    assert.ok(replace);
    assert.deepEqual(read.Resource.filter(resource => resource.endsWith('/index.html') && !resource.includes('/shell-')),
      [expected.index]);
    assert.equal(replace.Action, 's3:PutObject');
    assert.equal(replace.Resource, expected.index);
    assert.equal(replace.Condition.Null['s3:if-match'], 'false');
  }
});
