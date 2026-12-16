'use strict';

const { releaseIamDesign } = require('./release-iam-design.cjs');

const caller = 'vyracare/vyracare-app-dashboard-mfe';
const pilotEnvironment = 'nf-oidc-pilot';
const pilotRef = 'refs/heads/experiment/native-federation-dashboard';
const oidc = 'token.actions.githubusercontent.com';

function planDevReleaseRoles({ account, bucket, distributionId, workflowSha, callerRef, githubEnvironment }) {
  if (account !== '510253726006') throw new Error('Expected the configured VyraCare pilot account');
  if (!/^vyracare-nf-dev-pilot-[a-f0-9]{12}$/.test(bucket || '')) {
    throw new Error('Expected an isolated Dev pilot bucket');
  }
  if (!/^E[A-Z0-9]{4,31}$/.test(distributionId || '')) {
    throw new Error('Expected the isolated pilot CloudFront distribution ID');
  }
  if (!/^[a-f0-9]{40}$/.test(workflowSha || '')) {
    throw new Error('Expected the exact reusable workflow commit');
  }
  if (callerRef !== pilotRef || githubEnvironment !== pilotEnvironment) {
    throw new Error('The caller must match the isolated Dashboard branch and environment');
  }

  const workflowRoot = 'vyracare/vyracare-infra-pipes-angular/.github/workflows';
  const design = releaseIamDesign({
    account, bucket, environment: 'dev',
    uploaderWorkflow: workflowRoot + '/pilot-release-upload.yml@' + workflowSha,
    promoterWorkflow: workflowRoot + '/pilot-release-promote.yml@' + workflowSha
  });
  const suffix = bucket.slice(-12);
  const distribution = 'arn:aws:cloudfront::' + account + ':distribution/' + distributionId;

  for (const role of Object.values(design)) {
    const conditions = role.trust.Statement[0].Condition.StringEquals;
    conditions[oidc + ':sub'] = 'repo:' + caller + ':environment:' + pilotEnvironment;
    conditions[oidc + ':ref'] = pilotRef;
    role.permissions.Statement.push({
      Sid: 'ReadPilotDistribution',
      Effect: 'Allow',
      Action: 'cloudfront:GetDistribution',
      Resource: distribution
    });
  }

  return {
    appliesChanges: false,
    bucket,
    distributionId,
    uploader: { roleName: 'vyracare-nf-release-up-' + suffix, ...design.uploader },
    promoter: { roleName: 'vyracare-nf-release-promote-' + suffix, ...design.promoter }
  };
}

if (require.main === module) {
  const fs = require('node:fs');
  try {
    const [input] = process.argv.slice(2);
    if (process.argv.length !== 3) throw new Error('Usage: plan-dev-release-roles.cjs input.json');
    console.log(JSON.stringify(planDevReleaseRoles(JSON.parse(fs.readFileSync(input, 'utf8'))), null, 2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { planDevReleaseRoles };
