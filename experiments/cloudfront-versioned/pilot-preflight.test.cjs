'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {checkDistribution, checkLifecycle} = require('./pilot-preflight.cjs');
const bucket = 'vyracare-nf-dev-pilot-123456abcdef';
const plan = {environment:'dev',files:[{key:'releases/dev/example/entry.js',cacheControl:'no-cache'}]};
const disabledCache = '4135ea2d-6df8-44a3-9df3-4b5a84be39ad';
const immutableCache = 'f222a223-0efe-42e1-a0f1-96b9eb4c177b';
const cacheFunction = 'arn:aws:cloudfront::510253726006:function/vyracare-native-versioned-cache-v1';
function distribution(environment = 'dev') {
  return {Status:'Deployed',DomainName:'example.cloudfront.net',DistributionConfig:{
    Enabled:true,
    Origins:{Items:[{Id:'native-root',OriginPath:'',DomainName:`${bucket}.s3.us-east-1.amazonaws.com`,OriginAccessControlId:'oac'}]},
    DefaultCacheBehavior:{TargetOriginId:'native-root',CachePolicyId:disabledCache},
    CacheBehaviors:{Items:[{PathPattern:`/releases/${environment}/*`,TargetOriginId:'native-root',CachePolicyId:immutableCache,
      FunctionAssociations:{Items:[{FunctionARN:cacheFunction,EventType:'viewer-response'}]}}]}
  }};
}
test('accepts the isolated deployed distribution', () => assert.equal(checkDistribution(distribution(),bucket,plan),'https://example.cloudfront.net'));
test('rejects mismatched bucket, origin, or deployment state', () => {
  assert.throws(()=>checkDistribution(distribution(),'vyracare-nf-hml-pilot-123456abcdef',plan));
  const wrong=distribution();wrong.DistributionConfig.Origins.Items[0].DomainName='other.s3.us-east-1.amazonaws.com';assert.throws(()=>checkDistribution(wrong,bucket,plan));
  const pending=distribution();pending.Status='InProgress';assert.throws(()=>checkDistribution(pending,bucket,plan));
});
test('rejects cache, unapproved edge associations and error rewrites', () => {
  const cached=distribution();cached.DistributionConfig.DefaultCacheBehavior.CachePolicyId='optimized';assert.throws(()=>checkDistribution(cached,bucket,plan));
  const edge=distribution();edge.DistributionConfig.DefaultCacheBehavior.FunctionAssociations={Items:[{FunctionARN:'test'}]};assert.throws(()=>checkDistribution(edge,bucket,plan));
  const wrongFunction=distribution();wrongFunction.DistributionConfig.CacheBehaviors.Items[0].FunctionAssociations.Items[0].FunctionARN='arn:aws:cloudfront::510253726006:function/not-approved';assert.throws(()=>checkDistribution(wrongFunction,bucket,plan),/Unexpected edge functions/);
  const wrongEvent=distribution();wrongEvent.DistributionConfig.CacheBehaviors.Items[0].FunctionAssociations.Items[0].EventType='viewer-request';assert.throws(()=>checkDistribution(wrongEvent,bucket,plan),/Unexpected edge functions/);
  const pointerFunction=distribution();pointerFunction.DistributionConfig.CacheBehaviors.Items[0].PathPattern='/pointers/*';assert.throws(()=>checkDistribution(pointerFunction,bucket,plan),/versioned release behavior/);
  const errors=distribution();errors.DistributionConfig.CustomErrorResponses={Items:[{ErrorCode:403,ResponseCode:'200'}]};assert.throws(()=>checkDistribution(errors,bucket,plan));
});
test('requires an actual absent-lifecycle response or safe configuration', () => {
  const missing = () => { const e = Error('aws'); e.status = 254; e.stderr = 'An error occurred (NoSuchLifecycleConfiguration) when calling the GetBucketLifecycleConfiguration operation: no configuration'; throw e; };
  assert.equal(checkLifecycle(bucket, missing).enabledRules, 0);
  const newerCli = () => { const e = Error('aws'); e.status = 254; e.stderr = 'aws: [ERROR]: An error occurred (NoSuchLifecycleConfiguration) when calling the GetBucketLifecycleConfiguration operation: no configuration'; throw e; };
  assert.equal(checkLifecycle(bucket, newerCli).enabledRules, 0);
  assert.equal(checkLifecycle(bucket, () => JSON.stringify({Rules:[{Status:'Enabled', AbortIncompleteMultipartUpload:{DaysAfterInitiation:7}}]})).enabledRules, 1);
});
test('fails closed on denied access, invalid output, dangerous rules and non-pilot buckets', () => {
  const denied = () => { const e = Error('aws'); e.status = 254; e.stderr = 'An error occurred (AccessDenied) when calling the GetBucketLifecycleConfiguration operation: denied'; throw e; };
  assert.throws(() => checkLifecycle(bucket, denied), /Unable to verify/);
  assert.throws(() => checkLifecycle(bucket, () => '{'));
  assert.throws(() => checkLifecycle(bucket, () => JSON.stringify({Rules:[{Status:'Enabled', Expiration:{Days:1}}]})), /requires review/);
  assert.throws(() => checkLifecycle('production', () => { throw Error('must not call AWS'); }), /isolated dev pilot/);
});

test('accepts HML only with an isolated bucket and plan for HML', () => {
  const hmlBucket = 'vyracare-nf-hml-pilot-123456abcdef';
  const hmlPlan = {environment:'hml',files:[{key:'releases/hml/example/entry.js',cacheControl:'no-cache'}]};
  const hmlDistribution = distribution('hml');
  hmlDistribution.DistributionConfig.Origins.Items[0].DomainName = `${hmlBucket}.s3.us-east-1.amazonaws.com`;

  assert.equal(checkDistribution(hmlDistribution, hmlBucket, hmlPlan), 'https://example.cloudfront.net');
  assert.throws(() => checkDistribution(hmlDistribution, hmlBucket, plan), /release environment/);
  assert.throws(() => checkDistribution(hmlDistribution, hmlBucket, {...hmlPlan, environment:'production'}), /release environment/);
  assert.equal(checkLifecycle(hmlBucket, () => JSON.stringify({
    Rules:[{Status:'Enabled', AbortIncompleteMultipartUpload:{DaysAfterInitiation:7}}]
  }), 'hml').enabledRules, 1);
  assert.throws(() => checkLifecycle(hmlBucket, () => { throw Error('must not call AWS'); }), /isolated dev pilot/);
});

test('requires a production plan, bucket and CloudFront origin to agree', () => {
  const production = 'vyracare-nf-production-pilot-123456abcdef';
  const productionPlan = {environment:'production',files:[{
    key:'releases/production/example/entry.js',cacheControl:'no-cache'
  }]};
  const cloudfront = distribution('production');
  cloudfront.DistributionConfig.Origins.Items[0].DomainName = `${production}.s3.us-east-1.amazonaws.com`;

  assert.equal(checkDistribution(cloudfront, production, productionPlan), 'https://example.cloudfront.net');
  assert.throws(() => checkDistribution(cloudfront, bucket, productionPlan), /release environment/);
  assert.throws(() => checkDistribution(distribution(), production, productionPlan), /origin does not match/);
  assert.throws(() => checkLifecycle(bucket, () => { throw new Error('must not call AWS'); }, 'production'), /isolated production pilot/);
});
