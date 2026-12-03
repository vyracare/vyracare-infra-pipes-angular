'use strict';
// Restrictive pilot policy only. Caller must separately grant read/write permissions.
function pilotGuardrails(bucket){
 if(!/^vyracare-nf-pilot-[a-z0-9]{12}$/.test(bucket||''))throw Error('Only isolated pilot bucket supported');
 const arn=`arn:aws:s3:::${bucket}`;
 return {Version:'2012-10-17',Statement:[
  {Sid:'DenyUnconditionalPointerWrite',Effect:'Deny',Principal:'*',Action:'s3:PutObject',Resource:`${arn}/pointers/dev/current.json`,Condition:{Null:{'s3:if-match':'true','s3:if-none-match':'true'},Bool:{'s3:ObjectCreationOperation':'true'}}},
  {Sid:'DenyOverwritingReleaseObjects',Effect:'Deny',Principal:'*',Action:'s3:PutObject',Resource:`${arn}/releases/dev/*`,Condition:{Null:{'s3:if-none-match':'true'},Bool:{'s3:ObjectCreationOperation':'true'}}},
  {Sid:'DenyObjectDeletionDuringPilot',Effect:'Deny',Principal:'*',Action:['s3:DeleteObject','s3:DeleteObjectVersion'],Resource:[`${arn}/pointers/dev/current.json`,`${arn}/releases/dev/*`]}
 ]};
}
module.exports={pilotGuardrails};
