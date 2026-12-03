'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

function files(root, relative = '') {
  return fs.readdirSync(path.join(root, relative), { withFileTypes: true }).flatMap(entry => {
    const name = path.join(relative, entry.name);
    if (entry.isSymbolicLink()) throw new Error(`Links are not allowed: ${name}`);
    if (entry.isDirectory()) return files(root, name);
    if (!entry.isFile()) throw new Error(`Unsupported artifact: ${name}`);
    return [name];
  });
}
function packageArtifacts({ legacy, native, output, commit, environment }) {
  if (!/^[a-f0-9]{40}$/i.test(commit)) throw new Error('A full source commit SHA is required');
  if (!['dev', 'hml', 'production'].includes(environment)) throw new Error('Invalid environment');
  legacy = fs.realpathSync(legacy); native = fs.realpathSync(native); output = path.resolve(output);
  if (fs.existsSync(output)) throw new Error('Output must not exist');
  const parent = fs.realpathSync(path.dirname(output));
  output = path.join(parent, path.basename(output));
  const contains = (a,b) => a === b || b.startsWith(a + path.sep);
  if ([legacy,native].some(a => contains(a,output) || contains(output,a)) || contains(legacy,native) || contains(native,legacy)) throw new Error('Artifact paths must be separate');
  const legacyFiles = files(legacy), nativeFiles = files(native);
  for (const [list, required] of [[legacyFiles,['remoteEntry.js','index.html']], [nativeFiles,['remoteEntry.json','index.html']]]) {
    for (const item of required) if (!list.includes(item)) throw new Error(`Missing ${item}`);
  }
  if (legacyFiles.some(f => f.split(path.sep)[0] === 'native' || f === 'artifact-provenance.json')) throw new Error('Reserved output collision');
  JSON.parse(fs.readFileSync(path.join(native,'remoteEntry.json'),'utf8'));
  const sums = {};
  let created = false;
  try {
    fs.mkdirSync(output);
    created = true;
    for (const [root, list, prefix] of [[legacy,legacyFiles,''],[native,nativeFiles,'native']]) for (const name of list.sort()) {
      const rel = path.join(prefix,name), target = path.join(output,rel);
      fs.mkdirSync(path.dirname(target), {recursive:true});
      fs.copyFileSync(path.join(root,name),target,fs.constants.COPYFILE_EXCL);
      sums[rel.split(path.sep).join('/')] = crypto.createHash('sha256').update(fs.readFileSync(target)).digest('hex');
    }
    fs.writeFileSync(path.join(output,'artifact-provenance.json'),JSON.stringify({commit,environment,sha256:sums},null,2)+'\n',{flag:'wx'});
  } catch (error) {
    if (created) fs.rmSync(output,{recursive:true,force:true});
    throw error;
  }
}
if (require.main === module) {
  try {
    const [legacy,native,output,commit,environment] = process.argv.slice(2);
    if (!legacy || !native || !output || !commit || !environment) throw new Error('Usage: package-dual.cjs LEGACY NATIVE OUTPUT COMMIT ENVIRONMENT');
    packageArtifacts({legacy,native,output,commit,environment});
  } catch (error) { console.error(error.message); process.exitCode=1; }
}
module.exports = { packageArtifacts };
