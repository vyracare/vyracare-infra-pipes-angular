'use strict';
// End-to-end local shell + real isolated CDN/S3. Authentication and APIs are simulated.
const {chromium}=require('playwright-core');const fs=require('node:fs');const path=require('node:path');const http=require('node:http');const cp=require('node:child_process');const assert=require('node:assert/strict');const {promote,awsStore}=require('./promote.cjs');
const [bucket,origin,oldRoot,newRoot,shellRoot]=process.argv.slice(2);
if(!/^vyracare-nf-pilot-[a-z0-9]{12}$/.test(bucket||'')||!/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin||'')||![oldRoot,newRoot,shellRoot].every(Boolean))throw Error('Invalid pilot arguments');
function args(root,expected){const metadata=JSON.parse(fs.readFileSync(path.join(root,'artifact-provenance.json')));return {root,commit:metadata.commit,environment:'dev',origin,bucket,expected,store:awsStore()}}
function etag(){const aws=process.platform==='win32'?'aws.exe':'aws';return JSON.parse(cp.execFileSync(aws,['s3api','head-object','--bucket',bucket,'--key','pointers/dev/current.json','--output','json'],{encoding:'utf8'})).ETag}
const types={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.woff2':'font/woff2'};
function serve(req,res){const root=path.resolve(shellRoot),u=new URL(req.url,'http://localhost');let file=path.resolve(root,'.'+decodeURIComponent(u.pathname));if(!file.startsWith(root+path.sep))return res.writeHead(403).end();if((!fs.existsSync(file)||fs.statSync(file).isDirectory())&&!path.extname(u.pathname))file=path.join(root,'index.html');if(!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res)}
(async()=>{const server=http.createServer(serve);let browser;
 try{
  await new Promise((resolve,reject)=>{server.on('error',reject);server.listen(0,'127.0.0.1',resolve)});
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});const context=await browser.newContext({viewport:{width:375,height:812},isMobile:true});
  const payload=Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,tenant_id:'test',membership_id:'test',tenant_role:'Owner',name:'Teste local'})).toString('base64url');await context.addInitScript(t=>localStorage.setItem('jwtToken',t),`e30.${payload}.test`);
  await context.route(/https?:\/\/(localhost|127\.0\.0\.1):5\d{3}\//,r=>r.fulfill({status:200,contentType:'application/json',body:r.request().url().endsWith('/api/auth/me')?JSON.stringify({photo:''}):'[]'}));await context.route('**/*.execute-api.us-east-1.amazonaws.com/**',r=>r.fulfill({status:200,contentType:'application/json',body:'[]'}));
  async function openDashboard(expectedEntry,stage){const page=await context.newPage(),errors=[],requests=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});page.on('request',r=>requests.push(r.url()));await page.goto(`http://127.0.0.1:${server.address().port}/dashboard`,{waitUntil:'domcontentloaded'});await page.getByText(/Visao geral da clinica/i).first().waitFor({timeout:30000});assert.deepEqual(errors,[]);assert.ok(requests.includes(expectedEntry),`${stage}: remote entry was not loaded from CDN`);console.log(JSON.stringify({stage,success:true,actualCdn:true}));return page}
  const first=await promote(args(oldRoot,'create'));const oldTag=etag();const oldPage=await openDashboard(first.entry,'old');
  const second=await promote(args(newRoot,oldTag));const newTag=etag();assert.notEqual(oldTag,newTag);const newPage=await openDashboard(second.entry,'new');
  let rejected=false;try{await promote(args(oldRoot,oldTag))}catch(e){if(!String(e.stderr||'').includes('PreconditionFailed'))throw e;rejected=true}assert.ok(rejected,'stale pointer update should be rejected');assert.equal(etag(),newTag);
  const rollback=await promote(args(oldRoot,newTag));assert.notEqual(etag(),oldTag);const rollbackPage=await openDashboard(rollback.entry,'rollback');
  const response=await fetch(first.entry);assert.equal(response.status,200);console.log(JSON.stringify({staleUpdateRejected:true,oldEntryStillAvailable:true}));
  await Promise.all([oldPage.close(),newPage.close(),rollbackPage.close()]);await context.close();
 }finally{if(browser)await browser.close();await new Promise(resolve=>server.close(resolve))}
})().catch(e=>{console.error(e.message);process.exitCode=1});
