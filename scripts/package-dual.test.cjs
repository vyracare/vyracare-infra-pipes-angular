'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {packageArtifacts} = require('./package-dual.cjs');
function fixture(t) {
  const root=fs.mkdtempSync(path.join(os.tmpdir(),'vyracare-dual-'));
  t.after(()=>fs.rmSync(root,{recursive:true,force:true}));
  const legacy=path.join(root,'legacy'), native=path.join(root,'native'), output=path.join(root,'out');
  fs.mkdirSync(legacy); fs.mkdirSync(native);
  for(const [dir,name,data] of [[legacy,'index.html','legacy'],[legacy,'remoteEntry.js','legacy-entry'],[native,'index.html','native'],[native,'remoteEntry.json','{}']]) fs.writeFileSync(path.join(dir,name),data);
  return {legacy,native,output,commit:'a'.repeat(40),environment:'dev'};
}
test('packages both formats and records hashes',t=>{ const f=fixture(t); packageArtifacts(f); const m=JSON.parse(fs.readFileSync(path.join(f.output,'artifact-provenance.json'))); assert.equal(fs.readFileSync(path.join(f.output,'remoteEntry.js'),'utf8'),'legacy-entry'); assert.equal(fs.readFileSync(path.join(f.output,'native','remoteEntry.json'),'utf8'),'{}'); assert.equal(m.commit,f.commit); assert.equal(m.sha256['remoteEntry.js'].length,64); });
test('fails when an entry is missing',t=>{const f=fixture(t);fs.unlinkSync(path.join(f.legacy,'remoteEntry.js'));assert.throws(()=>packageArtifacts(f),/Missing/);assert.equal(fs.existsSync(f.output),false);});
test('fails for reserved collision',t=>{const f=fixture(t);fs.mkdirSync(path.join(f.legacy,'native'));fs.writeFileSync(path.join(f.legacy,'native','x'),'x');assert.throws(()=>packageArtifacts(f),/collision/);});
test('does not overwrite existing output',t=>{const f=fixture(t);fs.mkdirSync(f.output);fs.writeFileSync(path.join(f.output,'keep'),'x');assert.throws(()=>packageArtifacts(f),/must not exist/);assert.equal(fs.readFileSync(path.join(f.output,'keep'),'utf8'),'x');});
test('rejects nested paths and invalid provenance',t=>{const f=fixture(t);assert.throws(()=>packageArtifacts({...f,output:path.join(f.legacy,'out')}),/separate/);assert.throws(()=>packageArtifacts({...f,commit:'bad'}),/SHA/);assert.throws(()=>packageArtifacts({...f,environment:'other'}),/environment/);});
test('rejects invalid native manifest',t=>{const f=fixture(t);fs.writeFileSync(path.join(f.native,'remoteEntry.json'),'{');assert.throws(()=>packageArtifacts(f),SyntaxError);assert.equal(fs.existsSync(f.output),false);});
