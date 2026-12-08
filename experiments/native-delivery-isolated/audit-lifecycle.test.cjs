'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {auditLifecycle} = require('./audit-lifecycle.cjs');
const observation = (...Rules) => ({state:'configured',configuration:{Rules}});
test('accepts explicitly absent lifecycle or incomplete multipart cleanup', () => {
  assert.equal(auditLifecycle({state:'not-configured'}).enabledRules, 0);
  assert.equal(auditLifecycle(observation({Status:'Enabled',Filter:{Prefix:''},AbortIncompleteMultipartUpload:{DaysAfterInitiation:7}})).enabledRules, 1);
});
test('ignores disabled expiration rules', () => assert.equal(auditLifecycle(observation({Status:'Disabled',Expiration:{Days:1}})).enabledRules, 0));
test('rejects expiration and transition regardless of prefix or tags', () => {
  for (const action of [{Expiration:{Days:1}},{NoncurrentVersionExpiration:{NoncurrentDays:1}},{Transitions:[{Days:1,StorageClass:'GLACIER'}]},{NoncurrentVersionTransitions:[{NoncurrentDays:1,StorageClass:'GLACIER'}]}]) {
    assert.throws(() => auditLifecycle(observation({Status:'Enabled',Filter:{Prefix:'other/'},...action})), /requires review/);
  }
});
test('rejects ambiguous observations and unknown enabled actions', () => {
  for (const input of [{}, {state:'not-configured',configuration:{}}, {state:'configured',configuration:{Rules:[]}}, observation({Status:'Unknown'}), observation({Status:'Enabled',FutureAction:{}})]) assert.throws(() => auditLifecycle(input));
});
test('rejects malformed multipart cleanup', () => {
  for (const DaysAfterInitiation of [0,-1,1.5,'7']) assert.throws(() => auditLifecycle(observation({Status:'Enabled',AbortIncompleteMultipartUpload:{DaysAfterInitiation}})));
});
