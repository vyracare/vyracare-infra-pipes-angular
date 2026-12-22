'use strict';
// Isolated pilot uploader: no pointer changes, no deletes and no existing app buckets.
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const crypto=require('node:crypto');const cp=require('node:child_process');
const {planVersionedRelease}=require('../../scripts/plan-versioned-release.cjs');
const {isPilotBucket}=require('./pilot-target.cjs');
const sha=body=>crypto.createHash('sha256').update(body).digest('hex');
async function uploadRelease({root,commit,environment,origin,bucket,store}){
 if(!isPilotBucket(bucket,environment) || !/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin||''))throw Error('Only an isolated pilot is supported');
 const plan=planVersionedRelease(root,commit,environment,origin);
 const provenance=fs.readFileSync(path.join(root,'artifact-provenance.json'));
 if(sha(provenance)!==plan.artifactDigest)throw Error('Provenance hash mismatch');
 const meta=JSON.parse(provenance);
 let created=0,verified=0;
 for(const file of plan.files){
  const relative=path.relative(plan.prefix,file.key).split(path.sep).join('/');
  const body=fs.readFileSync(path.join(root,relative));
  const expected=relative==='artifact-provenance.json'?plan.artifactDigest:meta.sha256[relative];
  if(sha(body)!==expected)throw Error(`Local artifact changed: ${relative}`);
  const request={bucket,key:file.key,body,contentType:file.contentType,cacheControl:file.cacheControl};
  const result=await store.putIfAbsent(request);
  if(result==='created')created++;
  else if(result==='exists'){
   const existing=await store.get({bucket,key:file.key});
   if(sha(existing.body)!==expected || existing.contentType!==file.contentType || existing.cacheControl!==file.cacheControl)throw Error(`Existing object differs: ${file.key}`);
   verified++;
  }else throw Error('Unexpected storage result');
 }
 return {prefix:plan.prefix,created,verified};
}
function awsReleaseStore(environment='dev'){
 if(!['dev','hml','production'].includes(environment))throw Error('Invalid pilot environment');
 const aws=process.platform==='win32'?'aws.exe':'aws';
 function guard(bucket,key){if(!isPilotBucket(bucket,environment) || !(key||'').startsWith(`releases/${environment}/`) || !/^releases\/(dev|hml|production)\/[a-f0-9]{40}\/[a-f0-9]{64}\/.+/.test(key||'') || key.split('/').includes('..'))throw Error('Invalid pilot release key')}
 return {
  async putIfAbsent({bucket,key,body,contentType,cacheControl}){guard(bucket,key);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-upload-'));const file=path.join(dir,'object');try{fs.writeFileSync(file,body);try{cp.execFileSync(aws,['s3api','put-object','--bucket',bucket,'--key',key,'--body',file,'--content-type',contentType,'--cache-control',cacheControl,'--if-none-match','*'],{stdio:'pipe'});return 'created'}catch(e){if(String(e.stderr||'').includes('PreconditionFailed'))return 'exists';throw e}}finally{fs.rmSync(dir,{recursive:true,force:true})}},
  async get({bucket,key}){guard(bucket,key);const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-read-'));const file=path.join(dir,'object');try{const output=cp.execFileSync(aws,['s3api','get-object','--bucket',bucket,'--key',key,file,'--output','json'],{encoding:'utf8',stdio:'pipe'});const metadata=JSON.parse(output);return {body:fs.readFileSync(file),contentType:metadata.ContentType,cacheControl:metadata.CacheControl}}finally{fs.rmSync(dir,{recursive:true,force:true})}}
 };
}
if(require.main===module){const [root,commit,environment,origin,bucket]=process.argv.slice(2);uploadRelease({root,commit,environment,origin,bucket,store:awsReleaseStore(environment)}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error('Pilot upload failed:',e.message);process.exitCode=1})}
module.exports={uploadRelease,awsReleaseStore};
