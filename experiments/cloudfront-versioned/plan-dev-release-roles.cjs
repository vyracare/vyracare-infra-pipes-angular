'use strict';

const { releaseIamDesign } = require('./release-iam-design.cjs');

const approvedRemotes = new Set(['dashboard', 'user', 'profile', 'proceedings', 'finance']);
const pilotEnvironment = 'nf-oidc-pilot';
const oidc = 'token.actions.githubusercontent.com';

function planDevReleaseRoles({ account, bucket, distributionId, workflowSha, previousWorkflowSha, callerRef, githubEnvironment, remote = 'dashboard' }) {
  if (!approvedRemotes.has(remote)) throw new Error('Expected an approved remote in the isolated Dev pilot');
  const caller = 'vyracare/vyracare-app-' + remote + '-mfe';
  const pilotRef = 'refs/heads/experiment/native-federation-' + remote;
  if (remote !== 'dashboard') {
    const { createHash } = require('node:crypto');
    const suffix = createHash('sha256').update('vyracare/native-federation/dev/pilot/' + remote).digest('hex').slice(0, 12);
    if (bucket !== 'vyracare-nf-dev-pilot-' + suffix) throw new Error('The isolated bucket must belong to the selected remote');
  }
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
  if (previousWorkflowSha !== undefined && (!/^[a-f0-9]{40}$/.test(previousWorkflowSha || '') || previousWorkflowSha === workflowSha)) {
    throw new Error('The previous reusable workflow commit must be a distinct exact SHA');
  }
  if (callerRef !== pilotRef || githubEnvironment !== pilotEnvironment) {
    throw new Error('The caller must match the isolated remote branch and environment');
  }

  const workflowRoot = 'vyracare/vyracare-infra-pipes-angular/.github/workflows';
  const workflowRefs = filename => {
    const refs = [workflowSha];
    if (previousWorkflowSha !== undefined) refs.unshift(previousWorkflowSha);
    return refs.map(sha => workflowRoot + '/' + filename + '@' + sha);
  };
  const design = releaseIamDesign({
    account, bucket, environment: 'dev',
    uploaderWorkflow: workflowRefs('pilot-release-upload.yml'),
    promoterWorkflow: workflowRefs('pilot-release-promote.yml')
  });
  const suffix = bucket.slice(-12);
  const distribution = 'arn:aws:cloudfront::' + account + ':distribution/' + distributionId;

  for (const [kind, role] of Object.entries(design)) {
    const conditions = role.trust.Statement[0].Condition.StringEquals;
    const subject = remote === 'finance' ? 'repo:vyracare@232079025/vyracare-app-finance-mfe@1455344612' : 'repo:' + caller;
    conditions[oidc + ':sub'] = subject + ':environment:' + pilotEnvironment;
    conditions[oidc + ':ref'] = pilotRef;
    const workflow = kind === 'uploader' ? 'pilot-release-upload.yml' : 'pilot-release-promote.yml';
    const mainStatement = {
      Effect: 'Allow',
      Principal: role.trust.Statement[0].Principal,
      Action: 'sts:AssumeRoleWithWebIdentity',
      Condition: { StringEquals: {
        ...conditions,
        [oidc + ':ref']: 'refs/heads/main',
        [oidc + ':job_workflow_ref']: workflowRoot + '/' + workflow + '@' + workflowSha
      } }
    };
    role.trust.Statement.push(mainStatement);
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

