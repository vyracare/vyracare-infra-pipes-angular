const path = require('node:path');

function resolveBuildOutput(workspace, projectName, configuration, targetName = 'build') {
  const projects = workspace?.projects ?? {};
  const project = projectName || Object.keys(projects)[0];
  if (!project || !projects[project]) throw new Error(`Unknown Angular project: ${project || '(empty)'}`);
  const visited = new Set();
  function resolve(targetName, config) {
    const key = `${targetName}:${config || ''}`;
    if (visited.has(key)) throw new Error(`Cyclic Angular target: ${key}`);
    visited.add(key);
    const target = projects[project]?.architect?.[targetName] ?? projects[project]?.targets?.[targetName];
    if (!target) throw new Error(`Unknown Angular target: ${project}:${targetName}`);
    const chosen = config || target.defaultConfiguration;
    if (chosen && !target.configurations?.[chosen]) throw new Error(`Unknown Angular configuration: ${project}:${targetName}:${chosen}`);
    const settings = { ...(target.options ?? {}), ...(chosen ? target.configurations[chosen] : {}) };
    if (target.builder === '@angular-architects/native-federation:build') {
      if (typeof settings.target !== 'string') throw new Error('Native Federation target is missing');
      const parts = settings.target.split(':');
      if (parts.length < 2 || parts.length > 3 || parts[0] !== project) throw new Error(`Unsupported Native Federation target: ${settings.target}`);
      return resolve(parts[1], parts[2]);
    }
    const output = settings.outputPath;
    const base = typeof output === 'string' ? output : output?.base;
    if (typeof base !== 'string' || !base.trim()) throw new Error(`Output path is missing for ${project}:${targetName}`);
    const application = ['@angular/build:application', '@angular-devkit/build-angular:application'].includes(target.builder);
    const browser = application ? (typeof output === 'object' ? output.browser ?? 'browser' : 'browser') : '';
    if (typeof browser !== 'string') throw new Error('Invalid browser output path');
    for (const part of [base, browser]) {
      if (path.posix.isAbsolute(part) || path.win32.isAbsolute(part) || part.split(/[\\/]/).includes('..') || part.includes('\\')) throw new Error('Output path must stay within the workspace');
    }
    const result = path.posix.normalize(path.posix.join(base, browser));
    if (result === '.' || !result) throw new Error('Output path cannot be workspace root');
    return result;
  }
  return { project, outputPath: resolve(targetName, configuration) };
}

if (require.main === module) {
  try {
    const fs = require('node:fs');
    const workspace = JSON.parse(fs.readFileSync(process.argv[2] || 'angular.json', 'utf8'));
    const result = resolveBuildOutput(workspace, process.argv[3], process.argv[4], process.argv[5]);
    process.stdout.write(`${result.outputPath}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
module.exports = { resolveBuildOutput };
