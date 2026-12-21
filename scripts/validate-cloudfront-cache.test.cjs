'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {matches, validate} = require('./validate-cloudfront-cache.cjs');
const disabled = '4135ea2d-6df8-44a3-9df3-4b5a84be39ad';
const behavior = (policy = disabled, origin = 'pilot') => ({CachePolicyId: policy, TargetOriginId: origin});
const plan = {environment: 'dev', files: [{key: 'releases/dev/abc/native/remoteEntry.json', cacheControl: 'no-cache'}]};
const config = () => ({Origins: {Items: [{Id: 'pilot', OriginPath: ''}]}, DefaultCacheBehavior: behavior(), CacheBehaviors: {Items: [{PathPattern: '/releases/*', ...behavior()}]}});

test('checks release and pointer with caching disabled', () => assert.equal(validate(config(), plan, 'pilot').checkedReleaseFiles, 1));
test('accepts the approved versioned cache policy only on the exact release path', () => {
  const value = config();
  value.CacheBehaviors.Items = [{PathPattern: '/releases/dev/*', ...behavior('f222a223-0efe-42e1-a0f1-96b9eb4c177b')}];
  assert.equal(validate(value, plan, 'pilot').checkedReleaseFiles, 1);
  value.CacheBehaviors.Items[0].PathPattern = '/releases/*';
  assert.throws(() => validate(value, plan, 'pilot'));
});
test('rejects versioned release cache policy on the pointer path', () => {
  const value = config();
  value.CacheBehaviors.Items.unshift({PathPattern: '/pointers/*', ...behavior('f222a223-0efe-42e1-a0f1-96b9eb4c177b')});
  assert.throws(() => validate(value, plan, 'pilot'));
});
test('handles optional slash and wildcard matching', () => {
  assert.ok(matches('releases/*', 'releases/dev/a'));
  assert.ok(matches('/pointers/?ev/*', 'pointers/dev/current.json'));
  assert.ok(!matches('/releases/*.js', 'releases/dev/file.json'));
});
test('rejects optimized policy and incorrect origin', () => {
  const value = config(); value.CacheBehaviors.Items[0].CachePolicyId = '658327ea-f89d-4fab-a63d-7e88639e58f6';
  assert.throws(() => validate(value, plan, 'pilot'));
  assert.throws(() => validate(config(), plan, 'other'));
});
test('checks the first matching behavior, including pointer overrides', () => {
  const value = config(); value.CacheBehaviors.Items.unshift({PathPattern: '/*', ...behavior('optimized')});
  assert.throws(() => validate(value, plan, 'pilot'));
  const pointer = config(); pointer.CacheBehaviors.Items.unshift({PathPattern: '/pointers/*', ...behavior('optimized')});
  assert.throws(() => validate(pointer, plan, 'pilot'));
});
test('rejects missing policy and unexpected plan headers or environment', () => {
  const value = config(); delete value.DefaultCacheBehavior.CachePolicyId;
  assert.throws(() => validate(value, plan, 'pilot'));
  assert.throws(() => validate(config(), {...plan, files: [{...plan.files[0], cacheControl: 'public'}]}, 'pilot'));
  assert.throws(() => validate(config(), {...plan, environment: 'hml'}, 'pilot'));
});
test('requires a unique root origin for versioned paths', () => {
  const value = config(); value.Origins.Items[0].OriginPath = '/old-release';
  assert.throws(() => validate(value, plan, 'pilot'), /bucket root/);
  value.Origins.Items[0].OriginPath = '';
  value.Origins.Items.push({Id: 'pilot', OriginPath: ''});
  assert.throws(() => validate(value, plan, 'pilot'), /exactly once/);
});
