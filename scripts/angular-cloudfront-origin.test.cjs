'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { defaultOrigin, locateDistribution, switchDefaultOrigin } = require('./angular-cloudfront-origin.cjs');
const bucket = 'vyracare-app-shell';

function distribution(id, slot, comment) {
  const domain = bucket + '.s3.us-east-1.amazonaws.com';
  return {
    Id: id,
    Comment: comment,
    DefaultCacheBehavior: { TargetOriginId: 'web' },
    Origins: { Items: [
      { Id: 'immutable', OriginPath: '', DomainName: domain },
      { Id: 'web', OriginPath: '/' + slot + '/20261215110605', DomainName: domain,
        S3OriginConfig: { OriginAccessIdentity: 'origin-access-identity/cloudfront/' + id } }
    ] }
  };
}

test('uses the default cache behavior origin with immutable assets listed first', () => {
  const hml = distribution('hml', 'blue', 'HML');
  assert.equal(defaultOrigin(hml).OriginPath, '/blue/20261215110605');
  switchDefaultOrigin(hml, '/blue/20261217153010');
  assert.equal(hml.Origins.Items[0].OriginPath, '');
  assert.equal(hml.Origins.Items[1].OriginPath, '/blue/20261217153010');
});

test('detects the selected environment by its default origin and keeps its OAI', () => {
  const hml = distribution('hml', 'blue', 'HML');
  const production = distribution('production', 'green', 'Original comment');
  const result = { DistributionList: { Items: [hml, production] } };
  assert.deepEqual(locateDistribution(result, bucket, 'Prod', '/green/'), {
    distributionId: 'production', oaiId: 'production'
  });
  assert.deepEqual(locateDistribution(result, bucket, 'HML', '/blue/'), {
    distributionId: 'hml', oaiId: 'hml'
  });
});

test('refuses to change a distribution with an ambiguous or missing default origin', () => {
  const value = distribution('dev', 'blue', 'Dev');
  value.DefaultCacheBehavior.TargetOriginId = 'missing';
  assert.throws(() => switchDefaultOrigin(value, '/replacement'), /default origin/);
});
