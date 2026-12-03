'use strict';
// Local smoke test only. Requires playwright-core and Chromium supplied by the caller.
const { chromium } = require('playwright-core');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const assert = require('node:assert/strict');
const roots = { legacy: process.env.LEGACY_SHELL, native: process.env.NATIVE_SHELL, package: process.env.DUAL_PACKAGE };
for (const [key, root] of Object.entries(roots)) if (!root || !fs.existsSync(root)) throw new Error(`Missing ${key} directory`);
const types = {'.html':'text/html','.js':'text/javascript','.mjs':'text/javascript','.json':'application/json','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2'};
function asset(root, requestPath, fallback) {
  const base=path.resolve(root), pathname=decodeURIComponent(new URL(requestPath,'http://localhost').pathname);
  let file=path.resolve(base,'.'+pathname);
  if (!(file===base || file.startsWith(base+path.sep))) return null;
  if ((!fs.existsSync(file) || fs.statSync(file).isDirectory()) && fallback && !path.extname(pathname)) file=path.join(base,'index.html');
  if (!fs.existsSync(file) || !fs.statSync(file).isFile()) return null;
  return {body:fs.readFileSync(file),contentType:types[path.extname(file)] || 'application/octet-stream'};
}
async function server(root) {
  const instance=http.createServer((req,res)=>{const file=asset(root,req.url,true);if(!file)return res.writeHead(404).end();res.writeHead(200,{'Content-Type':file.contentType,'Access-Control-Allow-Origin':'*'});res.end(file.body);});
  await new Promise(resolve=>instance.listen(0,'127.0.0.1',resolve));
  return instance;
}
(async()=>{
  const servers=[], browser=await chromium.launch({executablePath:process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe',headless:true});
  try {
    for(const mode of ['legacy','native']) {
      const instance=await server(roots[mode]);servers.push(instance);
      const context=await browser.newContext({viewport:{width:375,height:812},isMobile:true});
      const payload=Buffer.from(JSON.stringify({exp:Math.floor(Date.now()/1000)+3600,tenant_id:'test',membership_id:'test',tenant_role:'Owner',name:'Teste local'})).toString('base64url');
      await context.addInitScript(t=>localStorage.setItem('jwtToken',t),`e30.${payload}.test`);
      await context.route(/https?:\/\/(localhost|127\.0\.0\.1):5\d{3}\//,r=>r.fulfill({status:200,contentType:'application/json',body:r.request().url().endsWith('/api/auth/me')?JSON.stringify({photo:''}):'[]'}));
      await context.route('**/*.execute-api.us-east-1.amazonaws.com/**',r=>r.fulfill({status:200,contentType:'application/json',body:'[]'}));
      const requested=[];
      await context.route(/http:\/\/localhost:(4201|4301)\//,r=>{
        const u=new URL(r.request().url());
        const root=u.port==='4301'?path.join(roots.package,'native'):roots.package;
        const file=asset(root,u.pathname,false);requested.push(`${u.port}${u.pathname}`);
        return file?r.fulfill({status:200,body:file.body,contentType:file.contentType,headers:{'access-control-allow-origin':'*'}}):r.fulfill({status:404,body:'missing'});
      });
      const page=await context.newPage(),errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      page.on('console',m=>{if(m.type()==='error')errors.push(m.text())});
      await page.goto(`http://127.0.0.1:${instance.address().port}/`,{waitUntil:'domcontentloaded'});
      await page.evaluate(()=>{history.pushState({},'','/dashboard');dispatchEvent(new PopStateEvent('popstate'));});
      await page.waitForTimeout(6000);
      const body=await page.locator('body').innerText();
      assert.match(body,/Visao geral/i,`${mode}: dashboard missing: ${body.slice(-300)}`);
      assert.doesNotMatch(body,/Ops! Algo deu errado/i);
      assert.deepEqual(errors,[],`${mode}: errors`);
      assert.ok(requested.some(x=>x.includes(mode==='legacy'?'4201/remoteEntry.js':'4301/remoteEntry.json')),`${mode}: entry not fetched from package`);
      console.log(JSON.stringify({mode,success:true,files:requested.length,entry:requested.find(x=>x.includes('remoteEntry'))}));
      await context.close();
    }
  } finally {await browser.close();await Promise.all(servers.map(s=>new Promise(resolve=>s.close(resolve))));}
})().catch(error=>{console.error(error);process.exitCode=1});
