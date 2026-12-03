'use strict';
// Requires a new, isolated and empty pilot bucket. Writes only pointers/dev/current.json.
const cp=require('node:child_process');const crypto=require('node:crypto');const assert=require('node:assert/strict');const {awsStore}=require('./promote.cjs');
const bucket=process.argv[2];if(!/^vyracare-nf-pilot-[a-z0-9]{12}$/.test(bucket||''))throw Error('Only isolated pilot bucket supported');
const aws=process.platform==='win32'?'aws.exe':'aws';const store=awsStore();
function etag(){const output=cp.execFileSync(aws,['s3api','head-object','--bucket',bucket,'--key','pointers/dev/current.json','--output','json'],{encoding:'utf8'});return JSON.parse(output).ETag}
const make=(name)=>JSON.stringify({nativeEntry:name,revision:crypto.randomUUID()});
async function rejectPrecondition(action){try{await action();throw Error('Expected precondition failure')}catch(e){if(!String(e.stderr||'').includes('PreconditionFailed'))throw e}}
(async()=>{
 const a=make('old'),b=make('new'),c=make('old');await store.put({bucket,key:'pointers/dev/current.json',body:a,ifNoneMatch:'*'});const etagA=etag();
 await rejectPrecondition(()=>store.put({bucket,key:'pointers/dev/current.json',body:b,ifNoneMatch:'*'}));
 await store.put({bucket,key:'pointers/dev/current.json',body:b,ifMatch:etagA});const etagB=etag();assert.notEqual(etagA,etagB);
 await rejectPrecondition(()=>store.put({bucket,key:'pointers/dev/current.json',body:c,ifMatch:etagA}));assert.equal(etag(),etagB);
 await store.put({bucket,key:'pointers/dev/current.json',body:c,ifMatch:etagB});const etagC=etag();assert.notEqual(etagC,etagA);assert.notEqual(etagC,etagB);
 console.log(JSON.stringify({success:true,createConflictRejected:true,staleWriteRejected:true,rollbackRevisionDistinct:true}));
})().catch(e=>{console.error(e.message);process.exitCode=1});
