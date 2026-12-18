'use strict';

const assert = require('node:assert/strict');
const { isDeepStrictEqual } = require('node:util');

const cachingDisabled = '4135ea2d-6df8-44a3-9df3-4b5a84be39ad';
const cachePolicy = {
  Name: 'vyracare-native-versioned-assets-v1',
  Comment: 'Cache only public files at immutable Native release paths',
  MinTTL: 3600,
  DefaultTTL: 3600,
  MaxTTL: 86400,
  ParametersInCacheKeyAndForwardedToOrigin: {
    EnableAcceptEncodingGzip: false,
    EnableAcceptEncodingBrotli: false,
    HeadersConfig: { HeaderBehavior: 'none' },
    CookiesConfig: { CookieBehavior: 'none' },
    QueryStringsConfig: { QueryStringBehavior: 'none' }
  }
};

function cacheReleaseResponse(event) {
  var response = event.response;
  if ((event.request.method === 'GET' || event.request.method === 'HEAD') &&
      (response.statusCode === 200 || response.statusCode === 206) &&
      /^\/releases\/(?:dev|hml|production)\/[a-f0-9]{40}\/[a-f0-9]{64}\//.test(event.request.uri)) {
    response.headers['cache-control'] = { value: 'public, max-age=86400, immutable' };
  }
  return response;
}
const responseFunction = cacheReleaseResponse.toString().replace('function cacheReleaseResponse(event)', 'function handler(event)') + '\n';

function updateRemoteCache(config, environment, operation, policyId, functionArn) {
  assert.ok(['dev', 'hml', 'production'].includes(environment), 'unexpected environment');
  assert.ok(['attach', 'detach'].includes(operation), 'unexpected operation');
  const defaults = config.DefaultCacheBehavior;
  const origins = config.Origins?.Items ?? [];
  const current = config.CacheBehaviors?.Items ?? [];
  if (origins.length !== 1 || !origins[0].OriginAccessControlId || origins[0].Id !== 'native-root' ||
      origins[0].OriginPath || !/\.s3\.us-east-1\.amazonaws\.com$/.test(origins[0].DomainName) ||
      defaults.TargetOriginId !== origins[0].Id || defaults.CachePolicyId !== cachingDisabled ||
      !defaults.ResponseHeadersPolicyId || defaults.FunctionAssociations?.Quantity ||
      defaults.LambdaFunctionAssociations?.Quantity || defaults.OriginRequestPolicyId ||
      config.CustomErrorResponses?.Quantity) {
    throw new Error('Unexpected Native remote distribution topology');
  }
  const expected = {
    ...defaults,
    PathPattern: '/releases/' + environment + '/*',
    CachePolicyId: policyId,
    FunctionAssociations: { Quantity: 1, Items: [{ FunctionARN: functionArn, EventType: 'viewer-response' }] }
  };
  if (current.length > 0 && (current.length !== 1 || !isDeepStrictEqual(current[0], expected))) {
    throw new Error('Unexpected existing Native remote cache behavior');
  }
  if (operation === 'attach' && current.length === 0) {
    config.CacheBehaviors = { Quantity: 1, Items: [expected] };
    return true;
  }
  if (operation === 'detach' && current.length === 1) {
    config.CacheBehaviors = { Quantity: 0 };
    return true;
  }
  return false;
}

module.exports = { cachePolicy, cacheReleaseResponse, responseFunction, updateRemoteCache };

