const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveLegacyCdOutput } = require('./resolve-legacy-cd-output.cjs');
const workspace = (builder, outputPath) => ({ projects: { app: { architect: { build: { builder, options: { outputPath } } } } } });

test('accepts existing webpack builders', () => {
  for (const builder of ['@angular-builders/custom-webpack:browser', '@angular-devkit/build-angular:browser']) {
    assert.deepEqual(resolveLegacyCdOutput(workspace(builder, 'dist/app'), 'app'), { project: 'app', outputPath: 'dist/app' });
  }
});
test('rejects native and application builders before deployment', () => {
  for (const builder of ['@angular-architects/native-federation:build', '@angular/build:application']) {
    assert.throws(() => resolveLegacyCdOutput(workspace(builder, 'dist/app'), 'app'), /Webpack/);
  }
});
test('rejects absent projects and unsafe output paths', () => {
  assert.throws(() => resolveLegacyCdOutput({}, 'app'), /Webpack/);
  for (const output of [undefined, '.', '../outside', '/outside', 'C:\\outside', 'dist\\app', { base: 'dist/app' }]) {
    assert.throws(() => resolveLegacyCdOutput(workspace('@angular-builders/custom-webpack:browser', output), 'app'));
  }
});
