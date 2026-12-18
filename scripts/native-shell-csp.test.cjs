'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assertIndexScripts, policyConfig, policyFor, target } = require('./native-shell-csp.cjs');
const { changePolicy } = require('./native-shell-csp-apply.cjs');

test('each environment has dedicated origins, hashes and no broad script allowance', () => {
  for (const environment of ['dev', 'hml', 'production']) {
    const policy = policyFor(environment);
    const config = target(environment);
    assert.ok(policy.length <= 1783);
    assert.ok(config.native.every(origin => policy.includes(origin)));
    assert.ok(config.legacy.every(origin => policy.includes(origin)));
    assert.ok(config.api.every(origin => policy.includes(origin)));
    assert.doesNotMatch(policy.split('; ').find(line => line.startsWith('script-src')), /unsafe-|\*/);
    assert.ok(!policy.includes(target(environment === 'dev' ? 'hml' : 'dev').native[0]));
    assert.equal(policyConfig(environment).SecurityHeadersConfig.ContentSecurityPolicy.ContentSecurityPolicy, policy);
  }
});

test('permits known bootstrap scripts and rejects a newly introduced inline script or handler', () => {
  const policy = policyFor('dev');
  assert.doesNotThrow(() => assertIndexScripts('<script type="esms-options">{"shimMode":true}</script><script src="main-123.js"></script>', policy));
  assert.throws(() => assertIndexScripts('<script>missingBootstrap();</script>', policy), /inline script/);
  assert.throws(() => assertIndexScripts('<link onload="bootstrap()">', policy), /inline handler/);
});

test('associates and removes CSP only on the shell and its versioned asset behavior', () => {
  const extra = { PathPattern: '/unrelated/*', ResponseHeadersPolicyId: 'keep' };
  const versioned = { PathPattern: '/shell-releases/dev/*' };
  const config = { DefaultCacheBehavior: { TargetOriginId: 'active' }, CacheBehaviors: { Items: [versioned, extra] } };
  assert.equal(changePolicy(config, 'dev', 'attach', 'policy-dev'), true);
  assert.equal(changePolicy(config, 'dev', 'attach', 'policy-dev'), false);
  assert.equal(versioned.ResponseHeadersPolicyId, 'policy-dev');
  assert.equal(extra.ResponseHeadersPolicyId, 'keep');
  assert.equal(config.DefaultCacheBehavior.TargetOriginId, 'active');
  assert.throws(() => changePolicy(config, 'dev', 'detach', 'unexpected-policy'), /manual review/);
  assert.equal(changePolicy(config, 'dev', 'detach', 'policy-dev'), true);
  assert.equal(config.DefaultCacheBehavior.ResponseHeadersPolicyId, undefined);
  assert.equal(versioned.ResponseHeadersPolicyId, undefined);
});
