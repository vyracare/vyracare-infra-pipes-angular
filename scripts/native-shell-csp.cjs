'use strict';

const path = require('node:path');
const fs = require('node:fs');
const { createHash } = require('node:crypto');
const configs = require('./native-shell-csp-origins.json');
const MAX_CLOUDFRONT_CSP_LENGTH = 1783;
const unique = values => [...new Set(values)].sort();

function target(environment) {
  if (!Object.hasOwn(configs, environment)) throw new Error('Unknown shell environment');
  return configs[environment];
}

function policyFor(environment) {
  const { native, legacy, api, hashes } = target(environment);
  const remotes = unique([...native, ...legacy]);
  const scripts = [...remotes, ...hashes.map(hash => "'sha256-" + hash + "'")];
  const header = [
    "default-src 'self'", "base-uri 'self'", "object-src 'none'", "frame-ancestors 'none'", "form-action 'self'",
    "script-src 'self' blob: " + scripts.join(' '),
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self' " + [...remotes, ...api].join(' ')
  ].join('; ');
  if (header.length > MAX_CLOUDFRONT_CSP_LENGTH) throw new Error('CloudFront CSP exceeds the supported length');
  return header;
}

function assertIndexScripts(html, policy) {
  const source = Buffer.isBuffer(html) ? html.toString('utf8') : html;
  if (!policy) return;
  const scripts = policy.split(';').map(part => part.trim()).find(part => part.startsWith('script-src '));
  if (!scripts) throw new Error('CloudFront CSP has no explicit script-src');
  const tokens = new Set(scripts.split(/\s+/));

  for (const [, attributes, content] of source.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
    if (/(?:^|\s)src\s*=/i.test(attributes) || !content) continue;
    const hash = createHash('sha256').update(content.replace(/\r\n?/g, '\n')).digest('base64');
    if (!tokens.has("'sha256-" + hash + "'")) throw new Error('CloudFront CSP does not allow an inline script in the candidate index');
  }
  if (/<[a-z][^>]*\son[a-z]+\s*=/i.test(source)) throw new Error('Candidate index contains an inline handler');
}

function policyConfig(environment) {
  return {
    Name: 'vyracare-native-shell-csp-' + environment,
    Comment: 'VyraCare web shell with Native and legacy release origins',
    SecurityHeadersConfig: {
      ContentSecurityPolicy: { Override: true, ContentSecurityPolicy: policyFor(environment) },
      ContentTypeOptions: { Override: true },
      ReferrerPolicy: { Override: true, ReferrerPolicy: 'strict-origin-when-cross-origin' }
    }
  };
}

if (require.main === module) {
  try {
    const [environment, ...files] = process.argv.slice(2);
    const policy = policyConfig(environment);
    for (const file of files) {
      if (!fs.statSync(file).isFile()) throw new Error('Expected an index file: ' + path.basename(file));
      assertIndexScripts(fs.readFileSync(file), policy.SecurityHeadersConfig.ContentSecurityPolicy.ContentSecurityPolicy);
    }
    console.log(JSON.stringify(policy));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { assertIndexScripts, policyFor, policyConfig, target };
