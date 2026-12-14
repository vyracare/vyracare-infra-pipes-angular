'use strict';
// Produces an offline publication plan. It never invokes AWS or writes files.
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.mjs':'text/javascript; charset=utf-8','.json':'application/json; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.ico':'image/x-icon','.webp':'image/webp','.png':'image/png','.woff':'font/woff','.woff2':'font/woff2'};
function list(root,rel='') {
 return fs.readdirSync(path.join(root,rel),{withFileTypes:true}).flatMap(e=>{
  const name=path.posix.join(rel,e.name);if(e.isSymbolicLink())throw Error(`Symlink rejected: ${name}`);
  if(e.isDirectory())return list(root,name);if(!e.isFile())throw Error(`Unsupported entry: ${name}`);return [name];
 });
}
function publicationPlan(root,commit,environment) {
 root=fs.realpathSync(root);
 if(!/^[a-f0-9]{40}$/i.test(commit||'') || !['dev','hml','production'].includes(environment))throw Error('Expected commit and environment are required');
 const provenanceBytes=fs.readFileSync(path.join(root,'artifact-provenance.json'));
 const meta=JSON.parse(provenanceBytes);
 if(meta.commit!==commit || meta.environment!==environment || !meta.sha256 || typeof meta.sha256!=='object' || Array.isArray(meta.sha256))throw Error('Provenance mismatch');
 const all=list(root).sort();const tracked=all.filter(x=>x!=='artifact-provenance.json');
 if(JSON.stringify(tracked)!==JSON.stringify(Object.keys(meta.sha256).sort()))throw Error('Package contents differ from provenance');
 for(const name of tracked){const hash=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,name))).digest('hex');if(hash!==meta.sha256[name])throw Error(`Hash mismatch: ${name}`)}
 for(const required of ['index.html','remoteEntry.js','native/index.html','native/remoteEntry.json','native/importmap.json'])if(!tracked.includes(required))throw Error(`Missing ${required}`);
 const remote=JSON.parse(fs.readFileSync(path.join(root,'native/remoteEntry.json'),'utf8'));
 const imports=JSON.parse(fs.readFileSync(path.join(root,'native/importmap.json'),'utf8')).imports;
 if(!remote || remote.$version!=='v4' || !Array.isArray(remote.shared) || !Array.isArray(remote.exposes) || !remote.chunks || !imports || typeof imports!=='object')throw Error('Unsupported federation manifest');
 for(const name of ['./App','./Routes'])if(!remote.exposes.some(x=>x.key===name))throw Error(`Missing exposed module: ${name}`);
 const refs=[];
 for(const shared of remote.shared) refs.push(...Object.values(shared.entries||{}));
 for(const exposed of remote.exposes){refs.push(exposed.outFileName);for(const chunk of Object.values(exposed.chunks||{}))refs.push(chunk.file)}
 for(const group of Object.values(remote.chunks)) {if(!Array.isArray(group))throw Error('Invalid manifest chunks');refs.push(...group)}
 refs.push(...Object.values(imports));
 for(const ref of refs){if(typeof ref!=='string' || !ref || ref.includes('\\') || ref.startsWith('/') || ref.includes(':') || ref.split('/').includes('..') || !tracked.includes(path.posix.join('native',ref)))throw Error(`Missing or unsafe native reference: ${ref}`)}
 return {commit,environment,artifactDigest:crypto.createHash('sha256').update(provenanceBytes).digest('hex'),files:all.map(name=>{const contentType=mime[path.extname(name).toLowerCase()];if(!contentType)throw Error(`Unknown MIME type: ${name}`);return {key:name,contentType,cacheControl:'no-cache'};})};
}
if(require.main===module){try{const [root,commit,environment]=process.argv.slice(2);if(!root)throw Error('Usage: plan-dual-publication.cjs PACKAGE COMMIT ENVIRONMENT');console.log(JSON.stringify(publicationPlan(root,commit,environment),null,2))}catch(error){console.error(error.message);process.exitCode=1}}
module.exports={publicationPlan};
