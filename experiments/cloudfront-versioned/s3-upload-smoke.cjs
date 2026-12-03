'use strict';
// Operates only on a newly created, empty pilot bucket; caller removes it afterward.
const cp=require('node:child_process');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const assert=require('node:assert/strict');
const {pilotGuardrails}=require('./guardrails.cjs');const {uploadRelease,awsReleaseStore}=require('./upload-release.cjs');const {packageArtifacts}=require('../../scripts/package-dual.cjs');
const bucket=process.argv[2],policy=pilotGuardrails(bucket),dir=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-upload-pilot-'));const aws=process.platform==='win32'?'aws.exe':'aws';
(async()=>{try{
 const policyFile=path.join(dir,'policy.json');fs.writeFileSync(policyFile,JSON.stringify(policy));cp.execFileSync(aws,['s3api','put-bucket-policy','--bucket',bucket,'--policy',`file://${policyFile.replace(/\\/g,'/')}`],{stdio:'pipe'});
 const legacy=path.join(dir,'legacy'),native=path.join(dir,'native'),root=path.join(dir,'package');fs.mkdirSync(legacy);fs.mkdirSync(native);
 for(const [d,n,v] of [[legacy,'index.html','legacy'],[legacy,'remoteEntry.js','entry'],[native,'index.html','native'],[native,'a.js','module'],[native,'importmap.json',JSON.stringify({imports:{a:'a.js'}})],[native,'remoteEntry.json',JSON.stringify({$version:'v4',shared:[],exposes:[{key:'./App',outFileName:'a.js'},{key:'./Routes',outFileName:'a.js'}],chunks:{}})]])fs.writeFileSync(path.join(d,n),v);
 const commit='a'.repeat(40);packageArtifacts({legacy,native,output:root,commit,environment:'dev'});const args={root,commit,environment:'dev',origin:'https://example.cloudfront.net',bucket,store:awsReleaseStore()};
 const first=await uploadRelease(args);assert.equal(first.created,7);assert.equal(first.verified,0);
 const retry=await uploadRelease(args);assert.equal(retry.created,0);assert.equal(retry.verified,7);
 console.log(JSON.stringify({success:true,firstUpload:first.created,retryVerified:retry.verified,prefix:first.prefix}));
}finally{fs.rmSync(dir,{recursive:true,force:true})}})().catch(e=>{console.error(e.message);process.exitCode=1});
