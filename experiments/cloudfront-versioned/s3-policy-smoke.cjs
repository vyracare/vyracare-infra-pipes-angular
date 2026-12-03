'use strict';
// Applies and checks a guardrail policy only on a newly created pilot bucket.
const cp=require('node:child_process');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const assert=require('node:assert/strict');const {pilotGuardrails}=require('./guardrails.cjs');
const bucket=process.argv[2],policy=pilotGuardrails(bucket),dir=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-s3-guard-'));const file=path.join(dir,'body.json'),policyFile=path.join(dir,'policy.json'),aws=process.platform==='win32'?'aws.exe':'aws';
function call(args){return cp.execFileSync(aws,['s3api',...args,'--output','json'],{encoding:'utf8',stdio:'pipe'})}
function put(key,extra=[]){return call(['put-object','--bucket',bucket,'--key',key,'--body',file,...extra])}
function reject(expected,fn){try{fn();throw Error(`Expected ${expected}`)}catch(e){if(!String(e.stderr||'').includes(expected))throw e}}
try{
 fs.writeFileSync(policyFile,JSON.stringify(policy));fs.writeFileSync(file,JSON.stringify({revision:'first'}));
 call(['put-bucket-policy','--bucket',bucket,'--policy',`file://${policyFile.replace(/\\/g,'/')}`]);
 const release='releases/dev/pilot/test.js';
 reject('AccessDenied',()=>put(release));
 put(release,['--if-none-match','*']);reject('PreconditionFailed',()=>put(release,['--if-none-match','*']));
 reject('AccessDenied',()=>call(['delete-object','--bucket',bucket,'--key',release]));
 reject('AccessDenied',()=>put('pointers/dev/current.json'));
 put('pointers/dev/current.json',['--if-none-match','*']);const etag=JSON.parse(call(['head-object','--bucket',bucket,'--key','pointers/dev/current.json'])).ETag;
 fs.writeFileSync(file,JSON.stringify({revision:'second'}));put('pointers/dev/current.json',['--if-match',etag]);
 reject('PreconditionFailed',()=>put('pointers/dev/current.json',['--if-match',etag]));
 reject('AccessDenied',()=>call(['delete-object','--bucket',bucket,'--key','pointers/dev/current.json']));
 console.log(JSON.stringify({success:true,unconditionalWritesDenied:true,releaseOverwriteDenied:true,stalePointerDenied:true,deletionsDenied:true}));
}finally{fs.rmSync(dir,{recursive:true,force:true})}
