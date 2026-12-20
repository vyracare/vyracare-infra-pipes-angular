'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const workflow = fs.readFileSync(path.join(__dirname, '..', '.github', 'workflows', 'native-shell-dispatch.yml'), 'utf8');
const releaseRevision = '27dea56945a10bb322e870193bb2d2af755c86b0';

test('dispatch calls the merged Native release workflow revision from main', () => {
  assert.match(workflow, /if:\s*github\.ref\s*==\s*'refs\/heads\/main'/);
  const use = workflow.match(/^\s+uses:\s+vyracare\/vyracare-infra-pipes-angular\/\.github\/workflows\/native-shell-release\.yml@([a-f0-9]{40})\s*$/m);
  assert.ok(use, 'reusable release workflow must be pinned to an immutable commit');
  assert.equal(use[1], releaseRevision, 'dispatch must consume the merged dynamic-originPath fix');
});

test('dispatch forwards the expected release operation inputs', () => {
  for (const input of ['environment', 'operation', 'expected-index', 'run-id', 'artifact-id', 'artifact-digest', 'rollback-index']) {
    assert.ok(workflow.includes('      ' + input + ': ${{ inputs.' + input + ' }}'), input + ' is not forwarded');
  }
});
