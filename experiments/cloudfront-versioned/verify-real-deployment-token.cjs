'use strict';

const { verifyReleaseToken } = require('./verify-release-token.cjs');
const repository = 'vyracare/vyracare-app-dashboard-mfe';
const reusableWorkflow = 'vyracare/vyracare-infra-pipes-angular/.github/workflows/verify-native-oidc-environments.yml';

function observationContext(environment, ref, sha, callerRepository) {
  if (callerRepository !== repository || !/^[a-f0-9]{40}$/.test(sha || '')) {
    throw new Error('Expected the Dashboard caller and a pinned verifier');
  }
  const refs = {
    dev: /^refs\/heads\/develop$/,
    hml: /^refs\/heads\/release\/v\d{4}\.\d{2}\.\d{2}\.\d+$/,
    production: /^refs\/heads\/main$/,
  };
  if (!Object.hasOwn(refs, environment) || !refs[environment].test(ref)) {
    throw new Error('Deployment environment and ref do not match');
  }
  return {
    environment,
    role: 'uploader',
    uploaderWorkflow: reusableWorkflow + '@' + sha,
    promoterWorkflow: reusableWorkflow.replace('verify-native-oidc-environments.yml', 'pilot-release-promote.yml') + '@' + sha,
    ...(environment === 'hml' ? { releaseRef: ref } : {}),
  };
}

async function main() {
  const options = observationContext(process.env.EXPECTED_ENVIRONMENT, process.env.GITHUB_REF,
    process.env.EXPECTED_WORKFLOW_SHA, process.env.GITHUB_REPOSITORY);
  const url = new URL(process.env.ACTIONS_ID_TOKEN_REQUEST_URL);
  const requestToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (!requestToken || url.protocol !== 'https:' || url.username || url.password ||
      !(url.hostname === 'actions.githubusercontent.com' || url.hostname.endsWith('.actions.githubusercontent.com'))) {
    throw new Error('Invalid GitHub OIDC request context');
  }
  url.searchParams.set('audience', 'sts.amazonaws.com');
  const response = await fetch(url, {
    headers: { Authorization: 'bearer ' + requestToken, Accept: 'application/json' },
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!response.ok) throw new Error('GitHub did not issue an OIDC token');
  const { value: token } = await response.json();
  const keys = await fetch('https://token.actions.githubusercontent.com/.well-known/jwks', {
    redirect: 'error',
    signal: AbortSignal.timeout(10000),
  });
  if (!keys.ok) throw new Error('GitHub signing keys are unavailable');
  verifyReleaseToken(token, await keys.json(), options);
  console.log('OIDC signature and exact deployment claims verified for ' + options.environment + '.');
}

if (require.main === module) main().catch(() => {
  console.error('OIDC claim observation failed. Tokens and headers are omitted.');
  process.exitCode = 1;
});
module.exports = { observationContext };
