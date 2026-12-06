'use strict';

const path = require('node:path');

// The existing CD swaps a CloudFront origin and deletes old directories. It is
// only valid for the current Webpack output; native releases need a separate CD.
function resolveLegacyCdOutput(workspace, requestedProject) {
  const projects = workspace?.projects ?? {};
  const project = requestedProject || Object.keys(projects)[0];
  const build = projects[project]?.architect?.build ?? projects[project]?.targets?.build;
  const allowed = ['@angular-builders/custom-webpack:browser', '@angular-devkit/build-angular:browser'];
  if (!project || !build || !allowed.includes(build.builder)) {
    throw new Error('CD atual suporta somente o builder Webpack; publicacao nativa requer uma esteira propria');
  }
  const output = build.options?.outputPath;
  if (typeof output !== 'string' || !output.trim() || path.posix.isAbsolute(output) || path.win32.isAbsolute(output) || output.includes('\\') || output.split('/').includes('..')) {
    throw new Error('Diretorio de build invalido');
  }
  const normalized = path.posix.normalize(output);
  if (normalized === '.') throw new Error('Diretorio de build nao pode ser a raiz');
  return { project, outputPath: normalized };
}

if (require.main === module) {
  try {
    const fs = require('node:fs');
    const workspace = JSON.parse(fs.readFileSync(process.argv[2] || 'angular.json', 'utf8'));
    const result = resolveLegacyCdOutput(workspace, process.argv[3]);
    process.stdout.write(`${result.outputPath}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { resolveLegacyCdOutput };
