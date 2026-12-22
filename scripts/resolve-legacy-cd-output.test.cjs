const test = require('node:test');
const assert = require('node:assert/strict');
const { resolveLegacyCdOutput } = require('./resolve-legacy-cd-output.cjs');
const workspace = (builder, outputPath) => ({ projects: { app: { architect: { build: { builder, options: { outputPath } } } } } });

test('accepts existing webpack builders', () => {
  for (const builder of ['@angular-builders/custom-webpack:browser', '@angular-devkit/build-angular:browser']) {
    assert.deepEqual(resolveLegacyCdOutput(workspace(builder, 'dist/app'), 'app'), { project: 'app', outputPath: 'dist/app' });
  }
});
test('resolves a Native Federation target to its configured application browser output', () => {
  const appWorkspace = {
    projects: {
      app: {
        architect: {
          build: {
            builder: '@angular-architects/native-federation:build',
            options: { target: 'app:application-native:development' },
            configurations: {
              dev: { target: 'app:application-native:dev' },
              hml: { target: 'app:application-native:hml' },
              production: { target: 'app:application-native:production' }
            }
          },
          'application-native': {
            builder: '@angular/build:application',
            options: { outputPath: 'dist/native/development' },
            configurations: {
              dev: { outputPath: 'dist/native/dev' },
              hml: { outputPath: { base: 'dist/native/hml', browser: 'web' } },
              production: { outputPath: 'dist/native/production' }
            }
          }
        }
      }
    }
  };
  assert.deepEqual(resolveLegacyCdOutput(appWorkspace, 'app', 'dev'), { project: 'app', outputPath: 'dist/native/dev/browser' });
  assert.deepEqual(resolveLegacyCdOutput(appWorkspace, 'app', 'hml'), { project: 'app', outputPath: 'dist/native/hml/web' });
  assert.deepEqual(resolveLegacyCdOutput(appWorkspace, 'app', 'production'), { project: 'app', outputPath: 'dist/native/production/browser' });
});
test('rejects unsupported builders before deployment', () => {
  for (const builder of ['@angular/build:application', '@angular-devkit/build-angular:browser-esbuild']) {
    assert.throws(() => resolveLegacyCdOutput(workspace(builder, 'dist/app'), 'app'), /builder Angular/);
  }
});
test('rejects absent projects and unsafe output paths', () => {
  assert.throws(() => resolveLegacyCdOutput({}, 'app'), /builder Angular/);
  for (const output of [undefined, '.', '../outside', '/outside', 'C:\\outside', 'dist\\app', { base: 'dist/app' }]) {
    assert.throws(() => resolveLegacyCdOutput(workspace('@angular-builders/custom-webpack:browser', output), 'app'));
  }
});
