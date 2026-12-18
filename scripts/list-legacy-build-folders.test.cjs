'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { listLegacyBuildFolders } = require('./list-legacy-build-folders.cjs');

test('keeps only timestamped Angular builds in cleanup order', () => {
  const listing = [
    '                           PRE 20261217153010/',
    '                           PRE shell-releases/',
    '                           PRE 20261215110605/',
    '                           PRE shell-rollback/',
    '                           PRE blue/',
    '                           PRE green/',
    '                           PRE versions/',
    '                           PRE 20261217153010-old/',
    '2026-12-17 15:31:00      750 index.html'
  ].join('\r\n');

  assert.deepEqual(listLegacyBuildFolders(listing), ['20261215110605', '20261217153010']);
});

test('supports a location with no legacy deployments', () => {
  assert.deepEqual(listLegacyBuildFolders(''), []);
  assert.deepEqual(listLegacyBuildFolders('  PRE shell-releases/\n  PRE shell-rollback/\n'), []);
});
