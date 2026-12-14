'use strict';
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { releaseIamDesign } = require('./release-iam-design.cjs');

// Synthetic policies only; no IAM resource creation or modification.
function validateEnvironments(validate) {
  const results = [];
  for (const environment of ['dev', 'hml', 'production']) {
    const policies = releaseIamDesign({
      account:'123456789012', bucket:'vyracare-nf-pilot-123456abcdef', environment,
      uploaderWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/upload.yml@${'a'.repeat(40)}`,
      promoterWorkflow:`vyracare/vyracare-infra-pipes-angular/.github/workflows/promote.yml@${'b'.repeat(40)}`,
      ...(environment === 'hml' ? { releaseRef:'refs/heads/release/v2026.12.14.1' } : {})
    });
    for (const role of ['uploader', 'promoter']) for (const part of ['permissions', 'trust']) {
      const findings = validate(policies[role][part], part);
      if (!Array.isArray(findings) || findings.some(f => !f || !['ERROR','SECURITY_WARNING','WARNING','SUGGESTION'].includes(f.findingType) || typeof f.issueCode !== 'string')) throw Error('Invalid policy validation response');
      results.push({ environment, role, part, findings:findings.map(f => ({ type:f.findingType, code:f.issueCode })) });
    }
  }
  return { results, passed:results.every(r => r.findings.every(f => !['ERROR','SECURITY_WARNING'].includes(f.type))) };
}

function validateWithAws(policy, part) {
  const root = path.resolve(os.tmpdir());
  const dir = fs.mkdtempSync(path.join(root, 'vyracare-policy-review-'));
  if (path.dirname(path.resolve(dir)) !== root || !path.basename(dir).startsWith('vyracare-policy-review-')) throw Error('Unexpected temporary directory');
  const file = path.join(dir, 'policy.json');
  try {
    fs.writeFileSync(file, JSON.stringify(policy));
    const args = ['accessanalyzer','validate-policy','--region','us-east-1','--policy-document',`file://${file.replace(/\\/g,'/')}`,'--policy-type',part === 'trust' ? 'RESOURCE_POLICY' : 'IDENTITY_POLICY','--output','json'];
    if (part === 'trust') args.push('--validate-policy-resource-type','AWS::IAM::AssumeRolePolicyDocument');
    const aws = process.platform === 'win32' ? 'aws.exe' : 'aws';
    return JSON.parse(cp.execFileSync(aws, args, { encoding:'utf8', stdio:'pipe' })).findings;
  } finally {
    if (fs.existsSync(file)) fs.unlinkSync(file);
    fs.rmdirSync(dir);
  }
}

if (require.main === module) {
  try {
    const output = validateEnvironments(validateWithAws);
    for (const result of output.results) console.log(JSON.stringify(result));
    if (!output.passed) process.exitCode = 1;
  } catch (error) {
    const serviceCode = String(error.stderr || '').match(/An error occurred \(([^)]+)\)/)?.[1];
    console.error(`Policy validation failed${serviceCode ? ` (${serviceCode})` : ''}; no IAM resources were modified.`);
    process.exitCode = 1;
  }
}
module.exports = { validateEnvironments };
