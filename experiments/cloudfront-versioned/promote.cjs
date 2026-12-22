'use strict';
// Pilot-only conditional pointer writer; never uploads releases or targets an existing app bucket.
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const crypto=require('node:crypto');const cp=require('node:child_process');
const {planVersionedRelease}=require('../../scripts/plan-versioned-release.cjs');
const {isPilotBucket}=require('./pilot-target.cjs');
const validEtag=value=>/^(?:[a-f0-9]{32}(?:-[0-9]+)?|"[a-f0-9]{32}(?:-[0-9]+)?")$/i.test(value||'');
function isVersionedCacheControl(value){
 const directives=String(value||'').split(',').map(item=>item.trim().toLowerCase());
 const maxAge=directives.find(item=>/^max-age=\d+$/.test(item));
 return directives.includes('public')&&directives.includes('immutable')&&Boolean(maxAge)&&Number(maxAge.slice('max-age='.length))>0;
}
async function verifyRemote(root,plan,fetcher){
 const provenanceBytes=fs.readFileSync(path.join(root,'artifact-provenance.json'));
 if(crypto.createHash('sha256').update(provenanceBytes).digest('hex')!==plan.artifactDigest)throw Error('Provenance hash mismatch');
 const hashes=JSON.parse(provenanceBytes).sha256;
 const jobs=[...plan.files];let index=0;
 async function worker(){while(index<jobs.length){const file=jobs[index++],relative=file.key.slice(plan.prefix.length+1);
  const response=await fetcher(`${new URL(plan.nativeEntry).origin}/${file.key}`,{redirect:'error',headers:{Origin:'https://pilot.example.invalid'},signal:AbortSignal.timeout(15000)});
  if(!response.ok)throw Error(`Remote object unavailable: ${file.key} (${response.status})`);
  const actualType=(response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase();
  if(actualType!==file.contentType.split(';')[0].trim().toLowerCase())throw Error(`MIME mismatch: ${file.key}`);
  if(!isVersionedCacheControl(response.headers.get('cache-control')) || response.headers.get('access-control-allow-origin')!=='*')throw Error(`Versioned cache or CORS headers invalid: ${file.key}`);
  const expected=relative==='artifact-provenance.json'?plan.artifactDigest:hashes[relative];
  const actual=crypto.createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex');
  if(!expected || actual!==expected)throw Error(`Hash mismatch: ${file.key}`);
 }}
 await Promise.all(Array.from({length:Math.min(8,jobs.length)},worker));
}
async function promote(options){
 const {root,commit,environment,origin,bucket,expected,store,fetcher=fetch}=options;
 if(!isPilotBucket(bucket,environment) || !/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin||''))throw Error('Only an isolated pilot is supported');
 if(expected!=='create'&&!validEtag(expected))throw Error('Expected ETag or create is required');
 const plan=planVersionedRelease(root,commit,environment,origin);
 await verifyRemote(root,plan,fetcher);
 const body=JSON.stringify({nativeEntry:plan.nativeEntry,environment,revision:crypto.randomUUID()});
 await store.put({bucket,key:`pointers/${environment}/current.json`,body,ifMatch:expected==='create'?undefined:expected,ifNoneMatch:expected==='create'?'*':undefined});
 return {entry:plan.nativeEntry,revision:JSON.parse(body).revision};
}
function awsStore(environment='dev'){
 if(!['dev','hml','production'].includes(environment))throw Error('Invalid pilot environment');
 return {put:async ({bucket,key,body,ifMatch,ifNoneMatch})=>{
 if(!isPilotBucket(bucket,environment) || key!==`pointers/${environment}/current.json` || !((validEtag(ifMatch) && !ifNoneMatch) || (!ifMatch && ifNoneMatch==='*')))throw Error('Invalid pilot conditional write');
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-pointer-'));const file=path.join(dir,'pointer.json');
 try{fs.writeFileSync(file,body);const args=['s3api','put-object','--bucket',bucket,'--key',key,'--body',file,'--content-type','application/json','--cache-control','no-cache',...(ifMatch?['--if-match',ifMatch]:['--if-none-match',ifNoneMatch])];cp.execFileSync(process.platform==='win32'?'aws.exe':'aws',args,{stdio:'pipe'});}finally{fs.rmSync(dir,{recursive:true,force:true})}
 }};}
if(require.main===module){const [root,commit,environment,origin,bucket,expected]=process.argv.slice(2);promote({root,commit,environment,origin,bucket,expected,store:awsStore(environment)}).then(r=>console.log(JSON.stringify(r))).catch(e=>{console.error('Pilot promotion failed:',e.message);process.exitCode=1})}
module.exports={promote,verifyRemote,awsStore,isVersionedCacheControl};
