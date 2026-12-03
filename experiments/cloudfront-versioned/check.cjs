'use strict';
// Isolated integration test. Only writes pointers/dev/current.json in a specifically named pilot bucket.
const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const crypto=require('node:crypto');const cp=require('node:child_process');
const [bucket,origin,oldPrefix,newPrefix]=process.argv.slice(2);
if(!/^vyracare-nf-pilot-[a-z0-9]{12}$/.test(bucket||'') || !/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin||'') || ![oldPrefix,newPrefix].every(p=>/^releases\/dev\/[a-f0-9]{40}\/[a-f0-9]{64}$/.test(p||'')) || oldPrefix===newPrefix)throw Error('Invalid isolated pilot arguments');
const testOrigin='https://pilot.example.invalid';
async function request(key,type,ok=true){
 const res=await fetch(`${origin}/${key}`,{headers:{Origin:testOrigin},redirect:'error'});
 if(ok && !res.ok)throw Error(`${key}: HTTP ${res.status}`);
 if(!ok && res.ok)throw Error(`${key}: missing resource returned HTTP ${res.status}`);
 if(ok && !(res.headers.get('content-type')||'').toLowerCase().startsWith(type))throw Error(`${key}: wrong content-type ${res.headers.get('content-type')}`);
 if(res.headers.get('access-control-allow-origin')!=='*')throw Error(`${key}: missing CORS`);
 return res;
}
async function verify(prefix){
 const meta=await (await request(`${prefix}/artifact-provenance.json`,'application/json')).json();
 const remote=await (await request(`${prefix}/native/remoteEntry.json`,'application/json')).json();
 const ref=remote.exposes.find(x=>x.key==='./Routes')?.outFileName;
 if(typeof ref!=='string'||!/^[-a-zA-Z0-9_.]+\.js$/.test(ref))throw Error('Unsafe exposed route');
 for(const key of ['remoteEntry.js',`native/${ref}`]){
  const res=await request(`${prefix}/${key}`,'text/javascript');
  if(!(res.headers.get('cache-control')||'').includes('no-cache'))throw Error(`${key}: unexpected cache control`);
  const hash=crypto.createHash('sha256').update(Buffer.from(await res.arrayBuffer())).digest('hex');
  if(hash!==meta.sha256[key])throw Error(`${key}: hash mismatch`);
 }
 return ref;
}
function setPointer(prefix){
 const dir=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-pointer-'));const file=path.join(dir,'current.json');
 try {fs.writeFileSync(file,JSON.stringify({nativeEntry:`${origin}/${prefix}/native/remoteEntry.json`}));const aws=process.platform==='win32'?'aws.exe':'aws';cp.execFileSync(aws,['s3api','put-object','--bucket',bucket,'--key','pointers/dev/current.json','--body',file,'--content-type','application/json','--cache-control','no-cache'],{stdio:'ignore'});}finally{fs.rmSync(dir,{recursive:true,force:true})}
}
async function pointer(expected){const res=await request('pointers/dev/current.json','application/json');const p=await res.json();if(p.nativeEntry!==`${origin}/${expected}/native/remoteEntry.json`)throw Error('Unexpected release pointer')}
(async()=>{
 const first=await verify(oldPrefix);await verify(newPrefix);
 setPointer(oldPrefix);await pointer(oldPrefix);setPointer(newPrefix);await pointer(newPrefix);
 await verify(oldPrefix);await verify(newPrefix);
 setPointer(oldPrefix);await pointer(oldPrefix);await verify(oldPrefix);
 const missing=await request(`${oldPrefix}/native/missing-pilot-check.js`,'text/javascript',false);
 console.log(JSON.stringify({success:true,oldChunk:first,missingStatus:missing.status,steps:['old','new','old'],oldAccessibleAfterSwitch:true}));
})().catch(e=>{console.error(e.message);process.exitCode=1});
