'use strict';

// Offline verifier for the pilot. The caller must obtain JWKS securely; nothing is logged here.
const { verifySignature } = require('../../scripts/verify-github-oidc.cjs');
const { releaseIamDesign } = require('./release-iam-design.cjs');

function verifyReleaseToken(token, jwks, options, now = Math.floor(Date.now() / 1000)) {
  if (!options || !['uploader', 'promoter'].includes(options.role)) throw Error('Invalid release role');
  const design = releaseIamDesign({
    account: '123456789012', bucket: `vyracare-nf-${options.environment}-pilot-123456abcdef`,
    environment: options.environment, uploaderWorkflow: options.uploaderWorkflow,
    promoterWorkflow: options.promoterWorkflow,
    ...(options.releaseRef === undefined ? {} : { releaseRef: options.releaseRef })
  });
  const expected = design[options.role].trust.Statement[0].Condition.StringEquals;
  const claims = verifySignature(token, jwks);
  const expectedWorkflow = expected['token.actions.githubusercontent.com:job_workflow_ref'];
  const expectedSha = expectedWorkflow.slice(expectedWorkflow.lastIndexOf('@') + 1);
  const checks = {
    issuer: claims.iss === 'https://token.actions.githubusercontent.com',
    audience: claims.aud === expected['token.actions.githubusercontent.com:aud'],
    subject: claims.sub === expected['token.actions.githubusercontent.com:sub'],
    repository: claims.repository === 'vyracare/vyracare-app-dashboard-mfe',
    environment: claims.environment === options.environment,
    ref: claims.ref === expected['token.actions.githubusercontent.com:ref'],
    workflowRef: claims.job_workflow_ref === expectedWorkflow,
    workflowSha: claims.job_workflow_sha === expectedSha,
    validity: typeof claims.iat === 'number' && typeof claims.exp === 'number' &&
      claims.iat <= now + 60 && claims.exp > now &&
      (claims.nbf === undefined || (typeof claims.nbf === 'number' && claims.nbf <= now + 60))
  };
  const failed = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
  if (failed.length) throw Error(`Release OIDC claim validation failed: ${failed.join(', ')}`);
  return checks;
}

module.exports = { verifyReleaseToken };
