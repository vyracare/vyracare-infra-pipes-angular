'use strict';
// Offline plan: assumes a separate CDN behavior routing /releases/* to the bucket root.
// Does not upload, switch a distribution, modify a pointer or delete versions.
const fs=require('node:fs');const path=require('node:path');const crypto=require('node:crypto');
const {publicationPlan}=require('./plan-dual-publication.cjs');
function planVersionedRelease(root,commit,environment,origin){
 const url=new URL(origin);
 if(url.protocol!=='https:' || url.username || url.password || url.pathname!=='/' || url.search || url.hash || url.port)throw Error('A bare HTTPS origin is required');
 const plan=publicationPlan(root,commit,environment);
 const digest=crypto.createHash('sha256').update(fs.readFileSync(path.join(root,'artifact-provenance.json'))).digest('hex');
 const prefix=`releases/${environment}/${commit}/${digest}`;
 return {commit,environment,artifactDigest:digest,prefix,legacyEntry:`${url.origin}/${prefix}/remoteEntry.js`,nativeEntry:`${url.origin}/${prefix}/native/remoteEntry.json`,files:plan.files.map(file=>({...file,key:`${prefix}/${file.key}`}))};
}
if(require.main===module){try{const [root,commit,environment,origin]=process.argv.slice(2);if(!root||!origin)throw Error('Usage: plan-versioned-release.cjs PACKAGE COMMIT ENVIRONMENT HTTPS_ORIGIN');console.log(JSON.stringify(planVersionedRelease(root,commit,environment,origin),null,2))}catch(e){console.error(e.message);process.exitCode=1}}
module.exports={planVersionedRelease};
