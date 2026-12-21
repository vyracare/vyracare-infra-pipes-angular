'use strict';

// Read-only preflight for isolated Dev and HML delivery trials. No credentials are logged.
const cp = require('node:child_process');
const {planVersionedRelease} = require('../../scripts/plan-versioned-release.cjs');
const {validate} = require('../../scripts/validate-cloudfront-cache.cjs');
const {auditLifecycle} = require('../native-delivery-isolated/audit-lifecycle.cjs');

function isDeliveryPilot(bucket, environment) {
  return ['dev', 'hml'].includes(environment) &&
    new RegExp(`^vyracare-nf-${environment}-pilot-[a-f0-9]{12}$`).test(bucket || '');
}

function checkLifecycle(bucket, execute = cp.execFileSync, environment = 'dev') {
  if (!isDeliveryPilot(bucket, environment)) throw Error(`Expected isolated ${environment} pilot`);
  const aws = process.platform === 'win32' ? 'aws.exe' : 'aws';
  let output;
  try {
    output = execute(aws, ['s3api', 'get-bucket-lifecycle-configuration', '--bucket', bucket, '--output', 'json'], {encoding:'utf8', stdio:'pipe'});
  } catch (error) {
    if (error.status && /^\s*(?:aws: \[ERROR\]:\s*)?An error occurred \(NoSuchLifecycleConfiguration\) when calling the GetBucketLifecycleConfiguration operation:/.test(String(error.stderr || ''))) {
      return auditLifecycle({state:'not-configured'});
    }
    throw Error('Unable to verify pilot bucket lifecycle');
  }
  return auditLifecycle({state:'configured', configuration:JSON.parse(output)});
}

const VERSIONED_RELEASE_CACHE_POLICY_ID = 'f222a223-0efe-42e1-a0f1-96b9eb4c177b';
const VERSIONED_RELEASE_CACHE_FUNCTION_ARN = 'arn:aws:cloudfront::510253726006:function/vyracare-native-versioned-cache-v1';

function isApprovedReleaseCacheBehavior(behavior, environment) {
  const functions = behavior?.FunctionAssociations?.Items || [];
  return behavior?.PathPattern === `/releases/${environment}/*` &&
    behavior.CachePolicyId === VERSIONED_RELEASE_CACHE_POLICY_ID &&
    functions.length === 1 &&
    functions[0].FunctionARN === VERSIONED_RELEASE_CACHE_FUNCTION_ARN &&
    functions[0].EventType === 'viewer-response' &&
    !(behavior?.LambdaFunctionAssociations?.Items || []).length;
}

function checkDistribution(distribution, bucket, plan) {
  if (!isDeliveryPilot(bucket, plan?.environment)) throw Error('Expected isolated pilot for the release environment');
  if (distribution?.Status !== 'Deployed' || distribution?.DistributionConfig?.Enabled !== true ||
      !/^[a-z0-9]+\\.cloudfront\\.net$/.test(distribution.DomainName || '')) throw Error('Distribution is not deployed');
  const config = distribution.DistributionConfig;
  const origins = (config.Origins?.Items || []).filter(item => item.Id === 'native-root');
  if (origins.length !== 1 || origins[0].DomainName !== `${bucket}.s3.us-east-1.amazonaws.com` || !origins[0].OriginAccessControlId) {
    throw Error('Distribution origin does not match the isolated pilot bucket');
  }
  if ((config.CustomErrorResponses?.Items || []).length) throw Error('Unexpected custom error responses');
  const behaviors = [config.DefaultCacheBehavior, ...(config.CacheBehaviors?.Items || [])];
  for (const behavior of behaviors) {
    const functions = behavior?.FunctionAssociations?.Items || [];
    const lambdas = behavior?.LambdaFunctionAssociations?.Items || [];
    if (lambdas.length || (behavior === config.DefaultCacheBehavior && functions.length)) {
      throw Error('Unexpected edge functions');
    }
    if (functions.length && !isApprovedReleaseCacheBehavior(behavior, plan.environment)) {
      throw Error('Unexpected edge functions');
    }
  }
  const releaseBehavior = (config.CacheBehaviors?.Items || []).filter(item =>
    item.PathPattern === `/releases/${plan.environment}/*`);
  if (releaseBehavior.length > 1 ||
      (releaseBehavior.length === 1 &&
       releaseBehavior[0].CachePolicyId === VERSIONED_RELEASE_CACHE_POLICY_ID &&
       !isApprovedReleaseCacheBehavior(releaseBehavior[0], plan.environment))) {
    throw Error('Unexpected versioned release cache behavior');
  }
  validate(config, plan, 'native-root');
  return `https://${distribution.DomainName}`;
}

if (require.main === module) {
  try {
    const [root, commit, bucket, distributionId, environment = 'dev'] = process.argv.slice(2);
    if (!root || !isDeliveryPilot(bucket, environment) || !/^[a-f0-9]{40}$/.test(commit || '') || !/^E[A-Z0-9]+$/.test(distributionId || '')) throw Error('Invalid pilot inputs');
    const aws = process.platform === 'win32' ? 'aws.exe' : 'aws';
    const data = JSON.parse(cp.execFileSync(aws, ['cloudfront', 'get-distribution', '--id', distributionId, '--output', 'json'], {encoding:'utf8', stdio:'pipe'}));
    const origin = `https://${data.Distribution?.DomainName}`;
    const plan = planVersionedRelease(root, commit, environment, origin);
    const verifiedOrigin = checkDistribution(data.Distribution, bucket, plan);
    checkLifecycle(bucket, cp.execFileSync, environment);
    console.log(verifiedOrigin);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {checkDistribution, checkLifecycle};
