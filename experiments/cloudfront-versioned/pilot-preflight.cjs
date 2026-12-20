'use strict';

// Read-only preflight for disposable dev delivery trials. No credentials are logged.
const cp = require('node:child_process');
const {planVersionedRelease} = require('../../scripts/plan-versioned-release.cjs');
const {DISABLED, VERSIONED_RELEASES, validate} = require('../../scripts/validate-cloudfront-cache.cjs');
const {auditLifecycle} = require('../native-delivery-isolated/audit-lifecycle.cjs');
const VERSIONED_RELEASE_PATTERN = '/releases/dev/*';
const VERSIONED_CACHE_FUNCTION = 'arn:aws:cloudfront::510253726006:function/vyracare-native-versioned-cache-v1';

function checkLifecycle(bucket, execute = cp.execFileSync) {
  if (!/^vyracare-nf-dev-pilot-[a-f0-9]{12}$/.test(bucket || '')) throw Error('Expected isolated dev pilot');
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

function checkDistribution(distribution, bucket, plan) {
  if (!/^vyracare-nf-dev-pilot-[a-f0-9]{12}$/.test(bucket || '') || plan?.environment !== 'dev') throw Error('Expected isolated dev pilot');
  if (distribution?.Status !== 'Deployed' || distribution?.DistributionConfig?.Enabled !== true ||
      !/^[a-z0-9]+\.cloudfront\.net$/.test(distribution.DomainName || '')) throw Error('Distribution is not deployed');
  const config = distribution.DistributionConfig;
  const origins = (config.Origins?.Items || []).filter(item => item.Id === 'native-root');
  if (origins.length !== 1 || origins[0].DomainName !== `${bucket}.s3.us-east-1.amazonaws.com` || !origins[0].OriginAccessControlId) {
    throw Error('Distribution origin does not match the isolated pilot bucket');
  }
  if ((config.CustomErrorResponses?.Items || []).length) throw Error('Unexpected custom error responses');
  const behaviors = [config.DefaultCacheBehavior, ...(config.CacheBehaviors?.Items || [])];
  const releaseBehaviors = behaviors.filter(behavior => behavior?.PathPattern === VERSIONED_RELEASE_PATTERN);
  const cachedBehaviors = behaviors.filter(behavior => behavior?.CachePolicyId === VERSIONED_RELEASES);
  const attachedFunctions = [];
  for (const behavior of behaviors) {
    if ((behavior?.LambdaFunctionAssociations?.Items || []).length) throw Error('Unexpected Lambda@Edge association');
    for (const association of behavior?.FunctionAssociations?.Items || []) {
      attachedFunctions.push({behavior, association});
    }
  }
  if (releaseBehaviors.length > 1 || cachedBehaviors.some(behavior => behavior.PathPattern !== VERSIONED_RELEASE_PATTERN)) {
    throw Error('Versioned cache policy must be limited to the exact release path');
  }
  const releaseBehavior = releaseBehaviors[0];
  if (releaseBehavior?.CachePolicyId === VERSIONED_RELEASES) {
    const associations = releaseBehavior.FunctionAssociations?.Items || [];
    if (associations.length !== 1 || associations[0].EventType !== 'viewer-response' || associations[0].FunctionARN !== VERSIONED_CACHE_FUNCTION ||
        attachedFunctions.length !== 1 || attachedFunctions[0].behavior !== releaseBehavior) {
      throw Error('Versioned releases require only the approved viewer-response cache function');
    }
  } else if (cachedBehaviors.length || attachedFunctions.length) {
    throw Error('Edge cache function and policy must be attached together to versioned releases');
  }
  if (config.DefaultCacheBehavior.CachePolicyId !== DISABLED) {
    throw Error('Pointer and non-release requests must use the disabled cache policy');
  }
  validate(config, plan, 'native-root');
  return `https://${distribution.DomainName}`;
}

if (require.main === module) {
  try {
    const [root, commit, bucket, distributionId] = process.argv.slice(2);
    if (!root || !/^[a-f0-9]{40}$/.test(commit || '') || !/^E[A-Z0-9]+$/.test(distributionId || '')) throw Error('Invalid pilot inputs');
    const aws = process.platform === 'win32' ? 'aws.exe' : 'aws';
    const data = JSON.parse(cp.execFileSync(aws, ['cloudfront', 'get-distribution', '--id', distributionId, '--output', 'json'], {encoding:'utf8', stdio:'pipe'}));
    const origin = `https://${data.Distribution?.DomainName}`;
    const plan = planVersionedRelease(root, commit, 'dev', origin);
    const verifiedOrigin = checkDistribution(data.Distribution, bucket, plan);
    checkLifecycle(bucket);
    console.log(verifiedOrigin);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {checkDistribution, checkLifecycle};
