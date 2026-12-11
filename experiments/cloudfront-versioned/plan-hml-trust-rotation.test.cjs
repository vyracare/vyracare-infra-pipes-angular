'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { releaseIamDesign } = require('./release-iam-design.cjs');
const { planHmlTrustRotation } = require('./plan-hml-trust-rotation.cjs');
const options = { account: '123456789012', bucket: 'vyracare-nf-hml-pilot-123456abcdef', environment: 'hml', uploaderWorkflow: `vyracare/vyracare-infra-pipes-angular/.github/workflows/upload.yml@${'a'.repeat(40)}`, promoterWorkflow: `vyracare/vyracare-infra-pipes-angular/.github/workflows/promote.yml@${'b'.repeat(40)}` };
const currentRef = 'refs/heads/release/v2026.12.09.13';
const nextRef = 'refs/heads/release/v2026.12.11.14';
function sample() {
  const current = releaseIamDesign({ ...options, releaseRef: currentRef });
  const { environment, ...base } = options;
  return { ...base, currentRef, nextRef, currentUploaderTrust: current.uploader.trust, currentPromoterTrust: current.promoter.trust };
}
test('plans both exact trust changes without mutating the input', () => {
  const input = sample(), original = structuredClone(input);
  const plan = planHmlTrustRotation(input);
  const next = releaseIamDesign({ ...options, releaseRef: nextRef });
  assert.deepEqual(input, original);
  assert.equal(plan.appliesChanges, false);
  assert.deepEqual(plan.uploaderTrust, next.uploader.trust);
  assert.deepEqual(plan.promoterTrust, next.promoter.trust);
  assert.equal(plan.uploaderTrust.Statement[0].Condition.StringEquals['token.actions.githubusercontent.com:ref'], nextRef);
});
test('rejects unexpected statements, principals, claims and stale trusts', () => {
  for (const tamper of [
    p => p.currentUploaderTrust.Statement.push({ Effect: 'Allow', Principal: '*' }),
    p => { p.currentUploaderTrust.Statement[0].Principal.Federated = '*'; },
    p => { p.currentPromoterTrust.Statement[0].Condition.StringEquals['token.actions.githubusercontent.com:sub'] = '*'; },
    p => { p.currentRef = 'refs/heads/release/v2026.12.10.2'; }
  ]) { const input = sample(); tamper(input); assert.throws(() => planHmlTrustRotation(input)); }
});
test('rejects wildcards, invalid refs, same ref and extra input', () => {
  for (const patch of [{ nextRef: currentRef }, { nextRef: 'refs/heads/release/*' }, { nextRef: 'refs/heads/develop' }, { currentRef: 'refs/heads/release' }, { extra: true }, { bucket: 'vyracare-app-dashboard-mfe' }]) {
    assert.throws(() => planHmlTrustRotation({ ...sample(), ...patch }));
  }
});
