'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { cachePolicy, cacheReleaseResponse, updateRemoteCache } = require('./native-remote-cache.cjs');

const arn = 'arn:aws:cloudfront::123456789012:function/cache-static';
const policyId = 'cache-policy';
function distribution() {
  return {
    Origins: { Items: [{ Id: 'native-root', DomainName: 'bucket.s3.us-east-1.amazonaws.com', OriginAccessControlId: 'oac' }] },
    DefaultCacheBehavior: {
      TargetOriginId: 'native-root', CachePolicyId: '4135ea2d-6df8-44a3-9df3-4b5a84be39ad',
      AllowedMethods: { Items: ['HEAD', 'GET', 'OPTIONS'] },
      ResponseHeadersPolicyId: 'cors', FunctionAssociations: { Quantity: 0 },
      LambdaFunctionAssociations: { Quantity: 0 }
    },
    CacheBehaviors: { Quantity: 0 },
    CustomErrorResponses: { Quantity: 0 }
  };
}

test('adds only a versioned behavior and restores the previous distribution', () => {
  const config = distribution();
  const original = structuredClone(config);
  assert.ok(updateRemoteCache(config, 'dev', 'attach', policyId, arn));
  assert.equal(config.CacheBehaviors.Items[0].PathPattern, '/releases/dev/*');
  assert.equal(config.CacheBehaviors.Items[0].ResponseHeadersPolicyId, 'cors');
  assert.deepEqual(config.DefaultCacheBehavior, original.DefaultCacheBehavior);
  assert.equal(updateRemoteCache(config, 'dev', 'attach', policyId, arn), false);
  assert.ok(updateRemoteCache(config, 'dev', 'detach', policyId, arn));
  assert.deepEqual(config, original);
  assert.equal(updateRemoteCache(config, 'dev', 'detach', policyId, arn), false);
});

test('refuses mismatched origins and existing cache behavior', () => {
  const config = distribution();
  config.Origins.Items[0].OriginAccessControlId = '';
  assert.throws(() => updateRemoteCache(config, 'production', 'attach', policyId, arn), /topology/);
  const oldBehavior = distribution();
  oldBehavior.CacheBehaviors.Items = [{ PathPattern: '/unrelated/*' }];
  assert.throws(() => updateRemoteCache(oldBehavior, 'hml', 'attach', policyId, arn), /existing/);
});

test('sets browser caching only on successful immutable GET and HEAD responses', () => {
  const release = '/releases/hml/' + 'c'.repeat(40) + '/' + 'd'.repeat(64) + '/native/remoteEntry.json';
  for (const [method, uri, status, expected] of [
    ['GET', release, 200, 'public, max-age=86400, immutable'],
    ['HEAD', release, 200, 'public, max-age=86400, immutable'],
    ['OPTIONS', release, 200, 'no-cache'],
    ['GET', '/pointers/hml/current.json', 200, 'no-cache'],
    ['GET', '/releases/hml/test.js', 200, 'no-cache'],
    ['GET', release, 403, 'no-cache']
  ]) {
    const response = { statusCode: status, headers: {
      'cache-control': { value: 'no-cache' }, 'access-control-allow-origin': { value: '*' }
    } };
    const result = cacheReleaseResponse({ request: { method, uri }, response });
    assert.equal(result.headers['cache-control'].value, expected);
    assert.equal(result.headers['access-control-allow-origin'].value, '*');
  }
  assert.equal(cachePolicy.MinTTL, 3600);
  assert.equal(cachePolicy.ParametersInCacheKeyAndForwardedToOrigin.HeadersConfig.HeaderBehavior, 'none');
});

