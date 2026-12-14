'use strict';
// Preparation only. No AWS API calls and no role or permission changes.
const { releaseIamDesign } = require('./release-iam-design.cjs');
function pilotTrust(workflowSha) {
  if (!/^[a-f0-9]{40}$/.test(workflowSha || '')) throw Error('Expected immutable workflow SHA');
  const workflowPath = 'vyracare/vyracare-infra-pipes-angular/.github/workflows';
  return releaseIamDesign({ account: '510253726006', bucket: 'vyracare-nf-pilot-123456abcdef', environment: 'dev',
    uploaderWorkflow: `${workflowPath}/verify-native-oidc-dev.yml@${workflowSha}`,
    promoterWorkflow: `${workflowPath}/promote.yml@${'b'.repeat(40)}` }).uploader.trust;
}
module.exports = { pilotTrust };
