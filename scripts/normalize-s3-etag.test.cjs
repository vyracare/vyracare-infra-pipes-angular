'use strict';

const assert = require('node:assert/strict');
const test = require('node:test');
const { normalizeEtag } = require('./normalize-s3-etag.cjs');

test('normalizes a quoted S3 ETag', () => {
  assert.equal(normalizeEtag('"0123456789abcdef0123456789abcdef"'), '"0123456789abcdef0123456789abcdef"');
});

test('quotes a raw S3 ETag', () => {
  assert.equal(normalizeEtag('0123456789abcdef0123456789abcdef'), '"0123456789abcdef0123456789abcdef"');
});

test('preserves multipart S3 ETags', () => {
  assert.equal(normalizeEtag('"0123456789abcdef0123456789abcdef-12"'), '"0123456789abcdef0123456789abcdef-12"');
});

test('rejects malformed and mismatched ETags', () => {
  for (const value of ['', 'not-an-etag', '0123', '"0123456789abcdef0123456789abcdef', '0123456789abcdef0123456789abcdef"']) {
    assert.throws(() => normalizeEtag(value), /valid S3 ETag/);
  }
});
