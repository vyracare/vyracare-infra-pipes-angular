'use strict';

const fs = require('node:fs');

function listLegacyBuildFolders(listing) {
  return listing.split(/\r?\n/)
    .map(line => /^\s*PRE[ \t]+([0-9]{14})\/\s*$/.exec(line)?.[1])
    .filter(Boolean)
    .sort();
}

if (require.main === module) {
  const folders = listLegacyBuildFolders(fs.readFileSync(0, 'utf8'));
  if (folders.length) process.stdout.write(folders.join('\n') + '\n');
}

module.exports = { listLegacyBuildFolders };
