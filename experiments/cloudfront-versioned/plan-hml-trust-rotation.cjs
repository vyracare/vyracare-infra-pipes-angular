'use strict';

// Planejamento offline: não consulta nem altera IAM, AWS ou arquivos de saída.
const fs = require('node:fs');
const { isDeepStrictEqual } = require('node:util');
const { releaseIamDesign } = require('./release-iam-design.cjs');

function planHmlTrustRotation(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Expected rotation input');
  const keys = ['account', 'bucket', 'uploaderWorkflow', 'promoterWorkflow', 'currentRef', 'nextRef', 'currentUploaderTrust', 'currentPromoterTrust'];
  if (Object.keys(input).some(key => !keys.includes(key)) || keys.some(key => !(key in input))) throw Error('Unexpected or missing input fields');
  if (input.currentRef === input.nextRef) throw Error('Release refs must differ');
  const options = {
    account: input.account,
    bucket: input.bucket,
    environment: 'hml',
    uploaderWorkflow: input.uploaderWorkflow,
    promoterWorkflow: input.promoterWorkflow
  };
  const current = releaseIamDesign({ ...options, releaseRef: input.currentRef });
  const next = releaseIamDesign({ ...options, releaseRef: input.nextRef });
  if (!isDeepStrictEqual(input.currentUploaderTrust, current.uploader.trust) || !isDeepStrictEqual(input.currentPromoterTrust, current.promoter.trust)) {
    throw Error('Observed trust differs from expected exact policy; manual review required');
  }
  return {
    appliesChanges: false,
    environment: 'hml',
    currentRef: input.currentRef,
    nextRef: input.nextRef,
    uploaderTrust: next.uploader.trust,
    promoterTrust: next.promoter.trust
  };
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw Error('Usage: node plan-hml-trust-rotation.cjs INPUT_JSON');
    const input = JSON.parse(fs.readFileSync(process.argv[2], 'utf8'));
    console.log(JSON.stringify(planHmlTrustRotation(input), null, 2));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { planHmlTrustRotation };
