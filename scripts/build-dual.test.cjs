'use strict';
const test=require('node:test');const assert=require('node:assert/strict');const fs=require('node:fs');const os=require('node:os');const path=require('node:path');const cp=require('node:child_process');
const script=path.join(__dirname,'build-dual.cjs');
function fixture(t) {
 const root=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-ci-'));t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
 const git=(...args)=>cp.execFileSync('git',args,{cwd:root,encoding:'utf8',stdio:'pipe'});
 git('init');git('config','user.email','ci@example.invalid');git('config','user.name','CI');
 const architect={build:{builder:'@angular-builders/custom-webpack:browser',options:{outputPath:'dist/legacy'},configurations:{dev:{}}},'build-native':{builder:'@angular-architects/native-federation:build',configurations:{dev:{target:'app:native-esbuild:dev'}}},'native-esbuild':{builder:'@angular/build:application',options:{outputPath:'dist/native',browser:'src/main.native.ts'},configurations:{dev:{}}}};
 fs.writeFileSync(path.join(root,'angular.json'),JSON.stringify({projects:{app:{architect}}}));git('add','angular.json');git('commit','-m','fixture');
 const sha=git('rev-parse','HEAD').trim();
 const call=(commit=sha,output='dist/package')=>cp.spawnSync(process.execPath,[script,'app','dev',commit,output],{cwd:root,encoding:'utf8'});
 return {root,sha,call};
}
test('rejects mismatched checkout commit',t=>{const f=fixture(t),r=f.call('0'.repeat(40));assert.notEqual(r.status,0);assert.match(r.stderr,/does not match/)});
test('rejects untracked source before invoking builders',t=>{const f=fixture(t);fs.writeFileSync(path.join(f.root,'unexpected.ts'),'x');const r=f.call();assert.notEqual(r.status,0);assert.match(r.stderr,/Untracked source/)});
test('rejects output inside build directory',t=>{const f=fixture(t),r=f.call(f.sha,'dist/native/package');assert.notEqual(r.status,0);assert.match(r.stderr,/separate/)});
