'use strict';

function normalizeEtag(value) {
  const candidate = String(value ?? '').trim();
  const isQuoted = candidate.startsWith('"') && candidate.endsWith('"');
  if (candidate.startsWith('"') !== candidate.endsWith('"')) {
    throw new Error('Expected a valid S3 ETag');
  }

  const unquoted = isQuoted ? candidate.slice(1, -1) : candidate;
  if (!/^[a-f0-9]{32}(?:-[0-9]+)?$/i.test(unquoted)) {
    throw new Error('Expected a valid S3 ETag');
  }

  return `"${unquoted}"`;
}

if (require.main === module) {
  try {
    process.stdout.write(`${normalizeEtag(process.argv[2] ?? '')}\n`);
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { normalizeEtag };
