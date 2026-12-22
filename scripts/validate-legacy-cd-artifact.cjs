'use strict';
const fs = require('node:fs');
function validateArtifact(dir) {
  if (!dir || !fs.statSync(dir).isDirectory()) throw new Error('Diretorio de build ausente');
  const files = fs.readdirSync(dir, { withFileTypes: true });
  const regular = name => files.some(item => item.isFile() && item.name === name);
  if (!regular('index.html')) throw new Error('index.html ausente');
  const webpackEntry = files.some(item => item.isFile() &&
    (item.name === 'remoteEntry.js' || /^main(?:\.[^.]+)?\.js$/.test(item.name)));
  const nativeEntry = regular('remoteEntry.json') &&
    files.some(item => item.isFile() && /^main-[A-Za-z0-9]+\.js$/.test(item.name));
  if (!webpackEntry && !nativeEntry) {
    throw new Error('Entrypoint Webpack ou Native Federation ausente');
  }
}
if (require.main === module) {
  try { validateArtifact(process.argv[2]); } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = { validateArtifact };
