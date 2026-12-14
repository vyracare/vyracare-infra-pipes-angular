'use strict';
function assertPilotRole(value) {
  if (typeof value !== 'string' || !/^arn:aws:iam::510253726006:role\/vyracare-nf-oidc-pilot-[a-f0-9]{12}$/.test(value)) {
    throw Error('Invalid dev pilot role');
  }
}
if (require.main === module) {
  try { assertPilotRole(process.env.PILOT_ROLE_ARN); console.log('Dev pilot role name validated.'); }
  catch { console.error('Invalid dev pilot role.'); process.exitCode = 1; }
}
module.exports = { assertPilotRole };
