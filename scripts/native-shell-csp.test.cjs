'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { assertIndexScripts, policyFor, target } = require('./native-shell-csp.cjs');
const { changeEdge } = require('./native-shell-csp-apply.cjs');
const { routeWebShell, addWebShellHeaders } = require('./native-shell-csp-edge.cjs');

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
  }
});

test('permits known bootstrap scripts and rejects a newly introduced inline script or handler', () => {
  const policy = policyFor('dev');
  assert.doesNotThrow(() => assertIndexScripts('<script type="esms-options">{"shimMode":true}</script><script src="main-123.js"></script>', policy));
  assert.throws(() => assertIndexScripts('<script>missingBootstrap();</script>', policy), /inline script/);
  assert.throws(() => assertIndexScripts('<link onload="bootstrap()">', policy), /inline handler/);
});

test('rewrites route documents, preserving assets, query parameters and methods', () => {
  const req = { method: 'GET', uri: '/cadastro/funcionarios/123', querystring: { limit: { value: '1' } } };
  assert.deepEqual(routeWebShell({ request: req }), { ...req, uri: '/index.html' });
  for (const uri of ['/main-AR60.js', '/assets/without-extension', '/shell-releases/dev/r1/index.html', '/.well-known/error']) {
    assert.equal(routeWebShell({ request: { method: 'GET', uri } }).uri, uri);
  }
  assert.equal(routeWebShell({ request: { method: 'OPTIONS', uri: '/financeiro' } }).uri, '/financeiro');
});

test('attaches CSP to HTML alone and leaves pre-existing headers available', () => {
  const html = { headers: { 'content-type': { value: 'text/html; charset=utf-8' }, etag: { value: 'keep' } } };
  const script = { headers: { 'content-type': { value: 'text/javascript' } } };
  const policy = policyFor('dev');
  assert.equal(addWebShellHeaders({ response: html }, policy).headers['content-security-policy'].value, policy);
  assert.equal(html.headers.etag.value, 'keep');
  assert.equal(addWebShellHeaders({ response: script }, policy).headers['content-security-policy'], undefined);
});

test('associates the two handlers and restores the exact SPA fallback without altering origins', () => {
  const extra = { PathPattern: '/unrelated/*', ResponseHeadersPolicyId: 'keep' };
  const versioned = { PathPattern: '/shell-releases/dev/*' };
  const oldErrors = { Quantity: 2, Items: [403, 404].map(ErrorCode => ({
    ErrorCode, ResponsePagePath: '/index.html', ResponseCode: '200', ErrorCachingMinTTL: 0
  })) };
  const config = { DefaultCacheBehavior: { TargetOriginId: 'active' }, CacheBehaviors: { Items: [versioned, extra] },
    CustomErrorResponses: oldErrors };
  assert.equal(changeEdge(config, 'dev', 'attach', 'request', 'response'), true);
  assert.equal(changeEdge(config, 'dev', 'attach', 'request', 'response'), false);
  assert.equal(versioned.FunctionAssociations.Items[0].EventType, 'viewer-response');
  assert.equal(extra.ResponseHeadersPolicyId, 'keep');
  assert.equal(config.DefaultCacheBehavior.TargetOriginId, 'active');
  assert.throws(() => changeEdge(config, 'dev', 'detach', 'request', 'wrong'), /Unexpected current/);
  assert.equal(changeEdge(config, 'dev', 'detach', 'request', 'response'), true);
  assert.equal(config.DefaultCacheBehavior.FunctionAssociations.Quantity, 0);
  assert.deepEqual(config.CustomErrorResponses, oldErrors);
});
