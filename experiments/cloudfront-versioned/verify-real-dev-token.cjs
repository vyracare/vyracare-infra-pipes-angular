'use strict';
// Pilot only: request and verify a GitHub OIDC token without persisting or printing it.
const { verifyReleaseToken } = require('./verify-release-token.cjs');

async function main() {
  const { ACTIONS_ID_TOKEN_REQUEST_URL: requestUrl, ACTIONS_ID_TOKEN_REQUEST_TOKEN: requestToken,
    EXPECTED_WORKFLOW_SHA: sha, GITHUB_REPOSITORY: repo, GITHUB_REF: ref } = process.env;
  if (repo !== 'vyracare/vyracare-app-dashboard-mfe' || ref !== 'refs/heads/develop' ||
      !requestUrl || !requestToken || !/^[a-f0-9]{40}$/.test(sha || '')) throw Error('Invalid pilot context');
  const url = new URL(requestUrl);
  if (url.protocol !== 'https:' || !(url.hostname === 'actions.githubusercontent.com' ||
      url.hostname.endsWith('.actions.githubusercontent.com')) || url.username || url.password) throw Error('Invalid OIDC endpoint');
  url.searchParams.set('audience', 'sts.amazonaws.com');
  const response = await fetch(url, { headers: { Authorization: `bearer ${requestToken}`, Accept: 'application/json' },
    redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!response.ok) throw Error(`OIDC request returned HTTP ${response.status}`);
  const { value: token } = await response.json();
  const keys = await fetch('https://token.actions.githubusercontent.com/.well-known/jwks',
    { redirect: 'error', signal: AbortSignal.timeout(10000) });
  if (!keys.ok) throw Error(`OIDC key request returned HTTP ${keys.status}`);
  const jwks = await keys.json();
  const path = 'vyracare/vyracare-infra-pipes-angular/.github/workflows';
  verifyReleaseToken(token, jwks, { environment: 'dev', role: 'uploader',
    uploaderWorkflow: `${path}/verify-native-oidc-dev.yml@${sha}`,
    promoterWorkflow: `${path}/promote.yml@${'b'.repeat(40)}` });
  console.log('Dev environment OIDC signature and expected claims verified.');
}

if (require.main === module) main().catch(() => {
  // Never print request headers, JWTs, claims or HTTP response bodies.
  console.error('Dev environment OIDC verification failed.');
  process.exitCode = 1;
});
module.exports = { main };
