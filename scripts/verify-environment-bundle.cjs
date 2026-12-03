'use strict';
// Experimental dual bundle check: compiled API URLs must match the source environment in both formats.
const fs=require('node:fs');const path=require('node:path');
function jsFiles(root){return fs.readdirSync(root,{withFileTypes:true}).flatMap(e=>{const f=path.join(root,e.name);if(e.isSymbolicLink())throw Error('Symlinks are not supported');return e.isDirectory()?jsFiles(f):e.isFile()&&f.endsWith('.js')?[f]:[]})}
function verifyBundle(root,source){
 const expected=[...source.matchAll(/\b(?:apiUrl|\w+ApiUrl)\s*:\s*'([^']+)'/g)].map(m=>m[1]);
 if(expected.length===0 || expected.some(url=>!/^https:\/\/[a-z0-9]+\.execute-api\.us-east-1\.amazonaws\.com\/api\/[a-z]+$/.test(url)))throw Error('Invalid environment API configuration');
 const unique=[...new Set(expected)].sort();
 for(const [name,dir] of [['legacy',root],['native',path.join(root,'native')]]){
  const files=jsFiles(dir).filter(f=>name!=='legacy'||!path.relative(root,f).startsWith('native'+path.sep));
  const content=files.map(f=>fs.readFileSync(f,'utf8')).join('\n');
  const found=[...new Set(content.match(/https:\/\/[a-z0-9]+\.execute-api\.us-east-1\.amazonaws\.com\/api\/[a-z]+/g)||[])].sort();
  if(JSON.stringify(found)!==JSON.stringify(unique))throw Error(`${name} API URLs do not match the chosen environment`);
 }
 return {apiCount:unique.length,formats:['legacy','native']};
}
if(require.main===module){try{const [root,environmentFile]=process.argv.slice(2);if(!root||!environmentFile)throw Error('Usage: verify-environment-bundle.cjs PACKAGE ENVIRONMENT_FILE');console.log(JSON.stringify(verifyBundle(root,fs.readFileSync(environmentFile,'utf8'))))}catch(e){console.error(e.message);process.exitCode=1}}
module.exports={verifyBundle};
