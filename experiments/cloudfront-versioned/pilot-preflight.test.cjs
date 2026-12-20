'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {checkDistribution, checkLifecycle} = require('./pilot-preflight.cjs');
const {DISABLED, VERSIONED_RELEASES} = require('../../scripts/validate-cloudfront-cache.cjs');
const bucket = 'vyracare-nf-dev-pilot-123456abcdef';
const plan = {environment:'dev',files:[{key:'releases/dev/example/entry.js',cacheControl:'no-cache'}]};
const cacheFunction = 'arn:aws:cloudfront::510253726006:function/vyracare-native-versioned-cache-v1';
function distribution() { return {Status:'Deployed',DomainName:'example.cloudfront.net',DistributionConfig:{Enabled:true,Origins:{Items:[{Id:'native-root',OriginPath:'',DomainName:`${bucket}.s3.us-east-1.amazonaws.com`,OriginAccessControlId:'oac'}]},DefaultCacheBehavior:{TargetOriginId:'native-root',CachePolicyId:DISABLED}}}; }
function cachedDistribution() { const value = distribution(); value.DistributionConfig.CacheBehaviors = {Items:[{PathPattern:'/releases/dev/*',TargetOriginId:'native-root',CachePolicyId:VERSIONED_RELEASES,FunctionAssociations:{Items:[{EventType:'viewer-response',FunctionARN:cacheFunction}]}}]}; return value; }
test('accepts the isolated deployed distribution', () => assert.equal(checkDistribution(distribution(),bucket,plan),'https://example.cloudfront.net'));
test('rejects mismatched bucket, origin, or deployment state', () => {
  assert.throws(()=>checkDistribution(distribution(),'vyracare-nf-hml-pilot-123456abcdef',plan));
  const wrong=distribution();wrong.DistributionConfig.Origins.Items[0].DomainName='other.s3.us-east-1.amazonaws.com';assert.throws(()=>checkDistribution(wrong,bucket,plan));
  const pending=distribution();pending.Status='InProgress';assert.throws(()=>checkDistribution(pending,bucket,plan));
});
test('accepts the exact cache policy and function on immutable release paths', () => {
  assert.equal(checkDistribution(cachedDistribution(),bucket,plan),'https://example.cloudfront.net');
});
test('rejects unrelated cache, edge functions and error rewrites', () => {
  const cached=distribution();cached.DistributionConfig.DefaultCacheBehavior.CachePolicyId='optimized';assert.throws(()=>checkDistribution(cached,bucket,plan));
  const edge=distribution();edge.DistributionConfig.DefaultCacheBehavior.FunctionAssociations={Items:[{FunctionARN:'test'}]};assert.throws(()=>checkDistribution(edge,bucket,plan));
  const wrongPath=cachedDistribution();wrongPath.DistributionConfig.CacheBehaviors.Items[0].PathPattern='/pointers/*';assert.throws(()=>checkDistribution(wrongPath,bucket,plan));
  const wrongFunction=cachedDistribution();wrongFunction.DistributionConfig.CacheBehaviors.Items[0].FunctionAssociations.Items[0].FunctionARN='arn:aws:cloudfront::510253726006:function/unapproved';assert.throws(()=>checkDistribution(wrongFunction,bucket,plan));
  const wrongEvent=cachedDistribution();wrongEvent.DistributionConfig.CacheBehaviors.Items[0].FunctionAssociations.Items[0].EventType='viewer-request';assert.throws(()=>checkDistribution(wrongEvent,bucket,plan));
  const cachedPointer=cachedDistribution();cachedPointer.DistributionConfig.CacheBehaviors.Items.push({PathPattern:'/pointers/*',TargetOriginId:'native-root',CachePolicyId:VERSIONED_RELEASES});assert.throws(()=>checkDistribution(cachedPointer,bucket,plan));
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
