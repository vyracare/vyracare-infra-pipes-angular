'use strict';

const path = require('node:path');

// The shared CD supports conventional Angular browser builds and Native
// Federation builds. Native Federation wraps an application target, so resolve
// that target's browser output instead of treating its base directory as the
// deployable artifact.
function resolveLegacyCdOutput(workspace, requestedProject, requestedConfiguration) {
  const projects = workspace?.projects ?? {};
  const project = requestedProject || Object.keys(projects)[0];
  const build = projects[project]?.architect?.build ?? projects[project]?.targets?.build;
  const browserBuilders = ['@angular-builders/custom-webpack:browser', '@angular-devkit/build-angular:browser'];
  const nativeBuilder = '@angular-architects/native-federation:build';
  if (!project || !build || (!browserBuilders.includes(build.builder) && build.builder !== nativeBuilder)) {
    throw new Error('CD requer um builder Angular browser ou Native Federation');
  }
  let output = build.options?.outputPath;
  if (build.builder === nativeBuilder) {
    const configuredTarget = build.configurations?.[requestedConfiguration]?.target;
    const targetReference = configuredTarget ?? build.options?.target;
    if (typeof targetReference !== 'string') throw new Error('Target Native Federation ausente');
    const [targetProject, targetName, targetConfiguration] = targetReference.split(':');
    if (!targetProject || !targetName) throw new Error('Target Native Federation invalido');
    const target = projects[targetProject]?.architect?.[targetName] ?? projects[targetProject]?.targets?.[targetName];
    if (!target) throw new Error('Target de aplicação Native Federation ausente');
    const configuration = targetConfiguration ?? requestedConfiguration;
    output = target.configurations?.[configuration]?.outputPath ?? target.options?.outputPath;
    if (typeof output === 'string' && ['@angular/build:application', '@angular-devkit/build-angular:application'].includes(target.builder)) {
      output = `${output}/browser`;
    } else if (output && typeof output === 'object') {
      const base = output.base;
      const browser = output.browser ?? 'browser';
      if (typeof base !== 'string' || typeof browser !== 'string') throw new Error('OutputPath Native Federation invalido');
      output = `${base}/${browser}`;
    }
  }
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
    const result = resolveLegacyCdOutput(workspace, process.argv[3], process.argv[4]);
    process.stdout.write(`${result.outputPath}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { resolveLegacyCdOutput };
