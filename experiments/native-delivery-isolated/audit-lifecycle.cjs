'use strict';

// Conservative offline assessment. The caller must obtain lifecycle state from S3.
const fs = require('node:fs');
const allowed = new Set(['ID', 'Status', 'Filter', 'Prefix', 'AbortIncompleteMultipartUpload']);

function auditLifecycle(input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw Error('Invalid lifecycle observation');
  if (input.state === 'not-configured') {
    if (Object.keys(input).some(key => key !== 'state')) throw Error('Unexpected fields for absent lifecycle');
    return {safe: true, enabledRules: 0};
  }
  if (input.state !== 'configured' || !input.configuration || !Array.isArray(input.configuration.Rules) || !input.configuration.Rules.length) {
    throw Error('Lifecycle state was not established');
  }
  let enabledRules = 0;
  for (const rule of input.configuration.Rules) {
    if (!rule || typeof rule !== 'object' || Array.isArray(rule) || !['Enabled', 'Disabled'].includes(rule.Status)) {
      throw Error('Invalid lifecycle rule');
    }
    if (rule.Status === 'Disabled') continue;
    enabledRules++;
    const unknown = Object.keys(rule).filter(key => !allowed.has(key));
    if (unknown.length) throw Error(`Enabled lifecycle action requires review: ${unknown.join(', ')}`);
    if (rule.AbortIncompleteMultipartUpload !== undefined) {
      const abort = rule.AbortIncompleteMultipartUpload;
      if (!abort || typeof abort !== 'object' || Array.isArray(abort) || Object.keys(abort).length !== 1 || !Number.isSafeInteger(abort.DaysAfterInitiation) || abort.DaysAfterInitiation < 1) {
        throw Error('Invalid incomplete multipart cleanup rule');
      }
    }
  }
  return {safe: true, enabledRules};
}

if (require.main === module) {
  try {
    if (process.argv.length !== 3) throw Error('Usage: audit-lifecycle.cjs OBSERVATION_JSON');
    console.log(JSON.stringify(auditLifecycle(JSON.parse(fs.readFileSync(process.argv[2], 'utf8')))));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {auditLifecycle};
