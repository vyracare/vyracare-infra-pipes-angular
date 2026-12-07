'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {checkDistribution} = require('./pilot-preflight.cjs');
const bucket = 'vyracare-nf-dev-pilot-123456abcdef';
const plan = {environment:'dev',files:[{key:'releases/dev/example/entry.js',cacheControl:'no-cache'}]};
function distribution() { return {Status:'Deployed',DomainName:'example.cloudfront.net',DistributionConfig:{Enabled:true,Origins:{Items:[{Id:'native-root',OriginPath:'',DomainName:`${bucket}.s3.us-east-1.amazonaws.com`,OriginAccessControlId:'oac'}]},DefaultCacheBehavior:{TargetOriginId:'native-root',CachePolicyId:'4135ea2d-6df8-44a3-9df3-4b5a84be39ad'}}}; }
test('accepts the isolated deployed distribution', () => assert.equal(checkDistribution(distribution(),bucket,plan),'https://example.cloudfront.net'));
test('rejects mismatched bucket, origin, or deployment state', () => {
  assert.throws(()=>checkDistribution(distribution(),'vyracare-nf-hml-pilot-123456abcdef',plan));
  const wrong=distribution();wrong.DistributionConfig.Origins.Items[0].DomainName='other.s3.us-east-1.amazonaws.com';assert.throws(()=>checkDistribution(wrong,bucket,plan));
  const pending=distribution();pending.Status='InProgress';assert.throws(()=>checkDistribution(pending,bucket,plan));
});
test('rejects cache, edge functions and error rewrites', () => {
  const cached=distribution();cached.DistributionConfig.DefaultCacheBehavior.CachePolicyId='optimized';assert.throws(()=>checkDistribution(cached,bucket,plan));
  const edge=distribution();edge.DistributionConfig.DefaultCacheBehavior.FunctionAssociations={Items:[{FunctionARN:'test'}]};assert.throws(()=>checkDistribution(edge,bucket,plan));
  const errors=distribution();errors.DistributionConfig.CustomErrorResponses={Items:[{ErrorCode:403,ResponseCode:'200'}]};assert.throws(()=>checkDistribution(errors,bucket,plan));
});
