'use strict';
const {test}=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const path=require('node:path');const os=require('node:os');const crypto=require('node:crypto');
const {packageArtifacts}=require('../../scripts/package-dual.cjs');const {promote}=require('./promote.cjs');
function fixture(t,environment='dev'){const temp=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-pointer-'));t.after(()=>fs.rmSync(temp,{recursive:true,force:true}));const legacy=path.join(temp,'old'),native=path.join(temp,'native'),root=path.join(temp,'package');fs.mkdirSync(legacy);fs.mkdirSync(native);for(const [dir,name,data] of [[legacy,'index.html','legacy'],[legacy,'remoteEntry.js','entry'],[native,'index.html','native'],[native,'a.js','module'],[native,'importmap.json',JSON.stringify({imports:{a:'a.js'}})],[native,'remoteEntry.json',JSON.stringify({$version:'v4',shared:[],exposes:[{key:'./App',outFileName:'a.js'},{key:'./Routes',outFileName:'a.js'}],chunks:{}})]])fs.writeFileSync(path.join(dir,name),data);const commit='a'.repeat(40);packageArtifacts({legacy,native,output:root,commit,environment});
 let body=null,etag=null;const store={put:async ({key,body:next,ifMatch,ifNoneMatch})=>{assert.equal(key,`pointers/${environment}/current.json`);if(ifNoneMatch==='*'&&body!==null)throw Error('precondition');if(ifMatch&&ifMatch!==etag)throw Error('precondition');body=next;etag=crypto.createHash('md5').update(body).digest('hex')}};
 const mime={'.html':'text/html','.js':'text/javascript','.json':'application/json'};
 const fetcher=async url=>{const u=new URL(url);const marker='/'+u.pathname.split('/').slice(1,5).join('/')+'/';const rel=u.pathname.slice(marker.length);return new Response(fs.readFileSync(path.join(root,rel)),{status:200,headers:{'content-type':mime[path.extname(rel)],'cache-control':'no-cache','access-control-allow-origin':'*'}})};
 return {args:{root,commit,environment,origin:'https://example.cloudfront.net',bucket:'vyracare-nf-pilot-123456abcdef',expected:'create',store,fetcher},get:()=>({body,etag})};}
test('creates then promotes and rolls back using conditional ETags and distinct revisions',async t=>{const f=fixture(t);const first=await promote(f.args);const v1=f.get();await promote({...f.args,expected:v1.etag});const v2=f.get();assert.notEqual(v1.etag,v2.etag);await assert.rejects(promote({...f.args,expected:v1.etag}),/precondition/);await promote({...f.args,expected:v2.etag});assert.notEqual(f.get().etag,v1.etag);assert.equal(JSON.parse(v1.body).revision,first.revision)});
test('rejects overwrite on create and invalid expected ETag',async t=>{const f=fixture(t);await promote(f.args);await assert.rejects(promote(f.args),/precondition/);await assert.rejects(promote({...f.args,expected:''}),/ETag/)});
test('does not write when CDN returns HTML for missing object or hash mismatch',async t=>{const f=fixture(t);await assert.rejects(promote({...f.args,fetcher:async()=>new Response('<html>',{status:200,headers:{'content-type':'text/html','cache-control':'no-cache','access-control-allow-origin':'*'}})}),/MIME/);assert.equal(f.get().body,null);const bad=async u=>{const r=await f.args.fetcher(u);return new Response('wrong',{status:200,headers:r.headers})};await assert.rejects(promote({...f.args,fetcher:bad}),/Hash mismatch/);assert.equal(f.get().body,null)});
test('rejects unknown environment and arbitrary buckets or origin',async t=>{const f=fixture(t);for(const patch of [{environment:'other'},{bucket:'real-bucket'},{origin:'http://example.cloudfront.net'},{origin:'https://evil.invalid'}])await assert.rejects(promote({...f.args,...patch}),/isolated/)});

test('storage adapter refuses unconditional writes and non-pilot keys',async()=>{const {awsStore}=require('./promote.cjs');const put=awsStore().put;await assert.rejects(put({bucket:'vyracare-nf-pilot-123456abcdef',key:'pointers/dev/current.json',body:'{}'}),/Invalid pilot/);await assert.rejects(put({bucket:'vyracare-nf-pilot-123456abcdef',key:'other.json',body:'{}',ifNoneMatch:'*'}),/Invalid pilot/);});

test('promotes separate pointer paths for every pilot environment',async t=>{for(const env of ['dev','hml','production']){const f=fixture(t,env);const result=await promote(f.args);assert.ok(result.entry.includes('/releases/'+env+'/'));assert.equal(JSON.parse(f.get().body).environment,env)}});
test('adapter prevents cross-environment pointer writes',async()=>{const {awsStore}=require('./promote.cjs');await assert.rejects(awsStore('dev').put({bucket:'vyracare-nf-pilot-123456abcdef',key:'pointers/hml/current.json',body:'{}',ifNoneMatch:'*'}),/Invalid pilot/)});
test('promotes only to a matching isolated environment bucket',async t=>{for(const environment of ['dev','hml','production']){const f=fixture(t,environment);f.args.bucket=`vyracare-nf-${environment}-pilot-123456abcdef`;await promote(f.args);await assert.rejects(promote({...f.args,bucket:'vyracare-nf-dev-pilot-123456abcdef',environment:environment==='dev'?'hml':environment}),/isolated/);}});
test('rejects local and CDN changes after planning even if their bytes match',async t=>{const f=fixture(t);let changed=false;const fetcher=async url=>{if(!changed){changed=true;fs.writeFileSync(path.join(f.args.root,'native','a.js'),'tampered module')}return f.args.fetcher(url)};await assert.rejects(promote({...f.args,fetcher}),/Hash mismatch/);assert.equal(f.get().body,null)});

test('accepts only the exact immutable cache header on verified release assets',async t=>{
 const f=fixture(t);
 const immutable=async url=>{
  const response=await f.args.fetcher(url);
  const headers=new Headers(response.headers);
  headers.set('cache-control','public, max-age=86400, immutable');
  return new Response(Buffer.from(await response.arrayBuffer()),{status:response.status,headers});
 };
 await promote({...f.args,fetcher:immutable});
 assert.ok(f.get().body);
 const blocked=fixture(t);
 const wrong=async url=>{
  const response=await blocked.args.fetcher(url);
  const headers=new Headers(response.headers);
  headers.set('cache-control','public, max-age=3600');
  return new Response(Buffer.from(await response.arrayBuffer()),{status:response.status,headers});
 };
 await assert.rejects(promote({...blocked.args,fetcher:wrong}),/Headers invalid/);
 assert.equal(blocked.get().body,null);
});
