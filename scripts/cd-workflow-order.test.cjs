const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

test('validates the builder before AWS and the artifact before S3 mutation', () => {
  const workflow = fs.readFileSync(path.join(__dirname, '../.github/workflows/cd-angular.yml'), 'utf8');
  const guard = workflow.indexOf('node .infra-pipes-angular/scripts/resolve-legacy-cd-output.cjs');
  const aws = workflow.indexOf('- name: Configure AWS CLI');
  const build = workflow.indexOf('- name: Build Angular');
  const artifact = workflow.indexOf('node .infra-pipes-angular/scripts/validate-legacy-cd-artifact.cjs');
  const deletion = workflow.indexOf('aws s3 rm ');
  const upload = workflow.indexOf('aws s3 sync ');
  assert.ok(guard >= 0 && aws > guard, 'builder guard must precede AWS authentication');
  assert.ok(build > aws && artifact > build && deletion > artifact && upload > artifact, 'artifact guard must precede S3 mutations');
});
