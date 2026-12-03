'use strict';
// Restrictive pilot policy only. Caller must separately grant read/write permissions.
function pilotGuardrails(bucket,environment='dev'){
 if(!/^vyracare-nf-pilot-[a-z0-9]{12}$/.test(bucket||'') || !['dev','hml','production'].includes(environment))throw Error('Only isolated pilot bucket supported');
 const arn=`arn:aws:s3:::${bucket}`;
 return {Version:'2012-10-17',Statement:[
  {Sid:'DenyUnconditionalPointerWrite',Effect:'Deny',Principal:'*',Action:'s3:PutObject',Resource:`${arn}/pointers/${environment}/current.json`,Condition:{Null:{'s3:if-match':'true','s3:if-none-match':'true'},Bool:{'s3:ObjectCreationOperation':'true'}}},
  {Sid:'DenyOverwritingReleaseObjects',Effect:'Deny',Principal:'*',Action:'s3:PutObject',Resource:`${arn}/releases/${environment}/*`,Condition:{Null:{'s3:if-none-match':'true'},Bool:{'s3:ObjectCreationOperation':'true'}}},
  {Sid:'DenyObjectDeletionDuringPilot',Effect:'Deny',Principal:'*',Action:['s3:DeleteObject','s3:DeleteObjectVersion'],Resource:[`${arn}/pointers/${environment}/current.json`,`${arn}/releases/${environment}/*`]}
 ]};
}
module.exports={pilotGuardrails};
