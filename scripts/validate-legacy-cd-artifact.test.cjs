const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { validateArtifact } = require('./validate-legacy-cd-artifact.cjs');

test('requires index and a Webpack entry before upload', t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cd-artifact-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => validateArtifact(dir), /index/);
  fs.writeFileSync(path.join(dir, 'index.html'), 'fixture');
  assert.throws(() => validateArtifact(dir), /Webpack/);
  fs.writeFileSync(path.join(dir, 'main.123abc.js'), 'fixture');
  assert.doesNotThrow(() => validateArtifact(dir));
  fs.unlinkSync(path.join(dir, 'main.123abc.js'));
  fs.writeFileSync(path.join(dir, 'remoteEntry.js'), 'fixture');
  assert.doesNotThrow(() => validateArtifact(dir));
});
