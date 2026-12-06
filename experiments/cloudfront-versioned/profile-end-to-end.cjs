'use strict';
// Isolated profile experiment only; the shell must already point to the pilot CDN.
const {chromium}=require('playwright-core');
const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),cp=require('node:child_process'),assert=require('node:assert/strict');
const {promote,awsStore}=require('./promote.cjs');
const [bucket,origin,oldRoot,newRoot,shellRoot,dashboardRoot]=process.argv.slice(2);
if(!/^vyracare-nf-pilot-[a-z0-9]{12}$/.test(bucket||'')||!/^https:\/\/[a-z0-9]+\.cloudfront\.net$/.test(origin||'')||![oldRoot,newRoot,shellRoot,dashboardRoot].every(Boolean))throw Error('Only an isolated pilot is supported');
function args(root,expected){const meta=JSON.parse(fs.readFileSync(path.join(root,'artifact-provenance.json')));return {root,commit:meta.commit,environment:'dev',origin,bucket,expected,store:awsStore('dev')}}
function etag(){const aws=process.platform==='win32'?'aws.exe':'aws';return JSON.parse(cp.execFileSync(aws,['s3api','head-object','--bucket',bucket,'--key','pointers/dev/current.json','--output','json'],{encoding:'utf8'})).ETag}
const types={'.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.html':'text/html','.svg':'image/svg+xml','.woff2':'font/woff2'};
function serve(root,route,res){root=path.resolve(root);let file=path.resolve(root,'.'+route);if(!file.startsWith(root+path.sep)&&file!==root)return res.writeHead(403).end();if((!fs.existsSync(file)||fs.statSync(file).isDirectory())&&!path.extname(route))file=path.join(root,'index.html');if(!fs.existsSync(file)||!fs.statSync(file).isFile())return res.writeHead(404).end();res.setHeader('Content-Type',types[path.extname(file)]||'application/octet-stream');fs.createReadStream(file).pipe(res)}
function listen(port,handler){return new Promise((resolve,reject)=>{const server=http.createServer(handler);server.on('error',reject);server.listen(port,'127.0.0.1',()=>resolve(server))})}
(async()=>{
 const servers=[];let browser;
 try{
  servers.push(await listen(4300,(req,res)=>serve(shellRoot,decodeURIComponent(new URL(req.url,'http://localhost').pathname),res)));
  servers.push(await listen(4301,(req,res)=>{const u=new URL(req.url,'http://localhost');res.setHeader('Access-Control-Allow-Origin','*');const prefix=`/releases/dev/${'a'.repeat(40)}/${'b'.repeat(64)}/native/`;if(u.pathname==='/pointers/dev/current.json'){res.setHeader('Content-Type','application/json');return res.end(JSON.stringify({nativeEntry:`http://localhost:4301${prefix}remoteEntry.json`}))}return serve(dashboardRoot,u.pathname.startsWith(prefix)?'/'+u.pathname.slice(prefix.length):u.pathname,res)}));
  browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  const context=await browser.newContext({viewport:{width:375,height:812},isMobile:true});
  const payload=Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,tenant_id:'synthetic',membership_id:'synthetic',tenant_role:'Owner'})).toString('base64url');
  await context.addInitScript(t=>localStorage.setItem('jwtToken',t),`e30.${payload}.test`);
  await context.route('**/*',route=>{const req=route.request(),u=new URL(req.url());if(u.origin===origin||(['localhost','127.0.0.1'].includes(u.hostname)&&['4300','4301'].includes(u.port)))return route.continue();if(req.method()==='GET'&&(u.hostname.endsWith('.execute-api.us-east-1.amazonaws.com')||(['localhost','127.0.0.1'].includes(u.hostname)&&/^5\d{3}$/.test(u.port))))return route.fulfill({status:200,contentType:'application/json',body:'[]'});return route.abort()});
  async function open(entry,stage){const page=await context.newPage(),requests=[],errors=[];page.on('request',r=>requests.push(r.url()));page.on('pageerror',e=>errors.push(e.message));await page.goto('http://127.0.0.1:4300/cadastro/funcionarios');await page.getByRole('heading',{name:'Funcionários cadastrados'}).waitFor({timeout:30000});assert.ok(requests.includes(entry),`${stage}: CDN entry not loaded`);assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);console.log(`PASS CDN profile ${stage}`);return {page,requests,errors}}
  const first=await promote(args(oldRoot,'create')),oldTag=etag(),firstPage=await open(first.entry,'old');
  const second=await promote(args(newRoot,oldTag)),newTag=etag(),secondPage=await open(second.entry,'new');assert.notEqual(oldTag,newTag);
  await firstPage.page.evaluate(()=>{history.pushState({},'', '/dashboard');dispatchEvent(new PopStateEvent('popstate'));});
  await firstPage.page.getByText(/Visao geral da clinica/i).first().waitFor({timeout:30000});
  await firstPage.page.evaluate(()=>{history.pushState({},'', '/cadastro/funcionarios');dispatchEvent(new PopStateEvent('popstate'));});
  await firstPage.page.getByRole('heading',{name:'Funcionários cadastrados'}).waitFor({timeout:30000});
  assert.ok(!firstPage.requests.includes(second.entry),'Sessao anterior nao deve carregar a nova entrada');assert.deepEqual(firstPage.errors,[]);console.log('PASS CDN profile sessao anterior preservada');
  let rejected=false;try{await promote(args(oldRoot,oldTag))}catch(error){if(!String(error.stderr||'').includes('PreconditionFailed'))throw error;rejected=true}assert.ok(rejected);assert.equal(etag(),newTag);
  const rollback=await promote(args(oldRoot,newTag)),lastPage=await open(rollback.entry,'rollback');assert.equal((await fetch(first.entry)).status,200);
  await Promise.all([firstPage.page.close(),secondPage.page.close(),lastPage.page.close()]);await context.close();console.log('PASS stale ETag rejected and previous release remains available');
 } finally {if(browser)await browser.close();await Promise.all(servers.map(server=>new Promise(resolve=>server.close(resolve))))}
})().catch(error=>{console.error(error.message);process.exitCode=1});
