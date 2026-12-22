'use strict';

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createHash } = require('node:crypto');
const { execFile } = require('node:child_process');
const { promisify } = require('node:util');
const { setTimeout: delay } = require('node:timers/promises');

const { assertIndexScripts } = require('./native-shell-csp.cjs');

const awsCommand = promisify(execFile);
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const sha256 = /^[a-f0-9]{64}$/;
const contentTypes = {
  '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
  '.json': 'application/json', '.html': 'text/html', '.woff': 'font/woff',
  '.woff2': 'font/woff2', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.svg': 'image/svg+xml', '.png': 'image/png'
};
const immutable = 'public,max-age=31536000,immutable';
const targets = {
  dev: {
    bucket: 'vyracare-app-shell-dev', host: 'dnhcnj7sdnfel.cloudfront.net',
    distribution: 'E1LO39H4YR2SCZ', originPathPattern: /^\/\d{14}$/
  },
  hml: {
    bucket: 'vyracare-app-shell', host: 'd2ukbrzje889m2.cloudfront.net',
    distribution: 'E21HSV0KJOY9DD', originPathPattern: /^\/blue\/\d{14}$/
  },
  production: {
    bucket: 'vyracare-app-shell', host: 'd13ugmrrfi5a31.cloudfront.net',
    distribution: 'E29SIS85ZY02U8', originPathPattern: /^\/green\/\d{14}$/
  }
};

function deploymentTarget(environment) {
  if (!Object.hasOwn(targets, environment)) throw new Error('Unknown shell environment');
  const target = targets[environment];
  return { ...target, environment,
    releasePath: 'shell-releases/' + environment + '/', backupPath: 'shell-rollback/' + environment + '/' };
}

function safePath(name) {
  return typeof name === 'string' && /^[A-Za-z0-9._/-]+$/.test(name) &&
    name.split('/').every(part => part && part !== '.' && part !== '..');
}

function inventory(directory, prefix = '') {
  return fs.readdirSync(path.join(directory, prefix), { withFileTypes: true }).flatMap(entry => {
    const relative = prefix + entry.name;
    if (!safePath(relative)) throw new Error('Invalid file name in artifact');
    if (entry.isDirectory()) return inventory(directory, relative + '/');
    if (!entry.isFile()) throw new Error('Artifact must contain only regular files');
    return [relative];
  });
}

function indexResources(html, target) {
  const resources = [];
  for (const match of html.toString('utf8').matchAll(/<(script|link)\s[^>]*>/gi)) {
    const attr = match[1].toLowerCase() === 'script' ? 'src' : 'href';
    const reference = match[0].match(new RegExp('\\b' + attr + '\\s*=\\s*("[^"]*"|\\x27[^\\x27]*\\x27)', 'i'))?.[1].slice(1, -1);
    if (!reference || reference.startsWith('https://')) continue;
    const isModulePreload = match[1].toLowerCase() === 'link' &&
      /\brel\s*=\s*["']?modulepreload["']?/i.test(match[0]);
    if (isModulePreload && !/^(?:\/|\.\.?\/|https?:\/\/)/.test(reference)) continue;
    const key = reference.replace(/^\/|^\.\//, '');
    if (!safePath(key) || !contentTypes[path.extname(key)] ||
        (key.startsWith('shell-releases/') && !key.startsWith(target.releasePath))) {
      throw new Error('Index references an invalid or cross-environment asset');
    }
    resources.push(key);
  }
  if (!resources.some(key => /^main(?:\.[a-f0-9]+)?\.js$/i.test(key) ||
      /(?:^|\/)main-[A-Za-z0-9]+\.js$/i.test(key))) {
    throw new Error('Index has no supported shell entry script');
  }
  return [...new Set(resources)];
}

function verifyArtifact(directory, target, sourceSha) {
  const paths = new Set(inventory(directory));
  if (!paths.delete('release-plan.json')) throw new Error('Missing shell release plan');
  const plan = JSON.parse(fs.readFileSync(path.join(directory, 'release-plan.json'), 'utf8'));
  if (plan.environment !== target.environment || !/^[a-f0-9]{40}$/.test(sourceSha) ||
      plan.sourceSha !== sourceSha || !sha256.test(plan.packageSha256) || plan.currentIndex !== 'index.html') {
    throw new Error('Release plan does not match the requested environment and source');
  }
  const prefix = target.releasePath + sourceSha + '/' + plan.packageSha256 + '/';
  if (plan.releaseIndex !== prefix + 'index.html' || !Array.isArray(plan.files) || !plan.files.length) {
    throw new Error('Invalid versioned shell release plan');
  }
  const files = [...plan.files, { key: plan.releaseIndex, relative: 'index.html', sha256: plan.indexSha256 }].map(item => {
    const mime = contentTypes[path.extname(item.key)];
    if (!safePath(item.relative) || item.key !== prefix + item.relative ||
        !paths.delete(item.key) || !sha256.test(item.sha256) || !mime) {
      throw new Error('Invalid, duplicate or unsupported release asset');
    }
    const bytes = fs.readFileSync(path.join(directory, item.key));
    if (digest(bytes) !== item.sha256) throw new Error('Release asset checksum mismatch: ' + item.key);
    return { key: item.key, mime, sha256: item.sha256, bytes };
  });
  if (paths.size) throw new Error('Artifact contains files outside the release plan');
  const filesByKey = new Map(files.map(asset => [asset.key, asset]));
  const index = filesByKey.get(plan.releaseIndex);
  const resources = indexResources(index.bytes, target);
  if (resources.some(key => !filesByKey.has(key)) ||
      !resources.some(key => key.startsWith(prefix) && /\/main-[A-Za-z0-9]+\.js$/.test(key))) {
    throw new Error('Native index must reference the current immutable release');
  }
  const manifest = JSON.parse(filesByKey.get(prefix + 'remoteEntry.json')?.bytes.toString('utf8') ?? 'null');
  if (manifest?.name !== 'vyracare-app-shell' || !Array.isArray(manifest.shared) || !manifest.shared.length ||
      manifest.shared.some(shared => !shared.entries || !Object.keys(shared.entries).length ||
        Object.values(shared.entries).some(key => !filesByKey.has(prefix + key)))) {
    throw new Error('Invalid Native shell host manifest');
  }
  return { files, index };
}

function checkDistribution(result, target) {
  const distribution = result.Distribution;
  const config = distribution?.DistributionConfig;
  const origins = config?.Origins?.Items ?? [];
  const defaultId = config?.DefaultCacheBehavior?.TargetOriginId;
  const root = origins.find(origin => origin.Id === defaultId);
  const behaviors = config?.CacheBehaviors?.Items ?? [];
  const versioned = behaviors.find(behavior => behavior.PathPattern === '/' + target.releasePath + '*');
  const assets = origins.find(origin => origin.Id === versioned?.TargetOriginId);
  const domain = target.bucket + '.s3.us-east-1.amazonaws.com';
  const originPath = root?.OriginPath;
  const expectedOriginPath = targets[target.environment]?.originPathPattern;
  if (distribution?.DomainName !== target.host || distribution?.Status !== 'Deployed' ||
      !root || root.DomainName !== domain || typeof originPath !== 'string' || !expectedOriginPath?.test(originPath) ||
      (target.originPath && target.originPath !== originPath) ||
      !assets || assets.Id === root.Id || assets.DomainName !== domain || assets.OriginPath !== '' ||
      config.DefaultRootObject !== 'index.html') {
    throw new Error('Unexpected default or immutable CloudFront origin for ' + target.environment);
  }
  return { ...target, originPath, indexKey: originPath.slice(1) + '/index.html' };
}

function awsClient(workDirectory) {
  async function call(...args) {
    const { stdout } = await awsCommand('aws', [...args, '--region', 'us-east-1', '--no-cli-pager', '--output', 'json'],
      { timeout: 70_000, maxBuffer: 8 * 1024 * 1024 });
    return JSON.parse(stdout || '{}');
  }
  return {
    distribution: target => call('cloudfront', 'get-distribution', '--id', target.distribution),
    async get(target, key) {
      const destination = path.join(workDirectory, 's3-read');
      const meta = await call('s3api', 'get-object', '--bucket', target.bucket, '--key', key, destination);
      return { bytes: fs.readFileSync(destination), etag: meta.ETag };
    },
    async put(target, key, bytes, { mime, cache, ifMatch }) {
      const object = path.join(workDirectory, 's3-write');
      const input = path.join(workDirectory, 's3-input.json');
      fs.writeFileSync(object, bytes);
      fs.writeFileSync(input, JSON.stringify({
        Bucket: target.bucket, Key: key, ContentType: mime, CacheControl: cache, ServerSideEncryption: 'AES256',
        ChecksumSHA256: createHash('sha256').update(bytes).digest('base64'),
        ...(ifMatch ? { IfMatch: ifMatch } : { IfNoneMatch: '*' })
      }));
      try {
        await call('s3api', 'put-object', '--cli-input-json', 'file://' + input, '--body', object);
        return true;
      } catch (error) {
        if (!ifMatch && /\(PreconditionFailed\)/.test(error.stderr ?? '')) return false;
        throw error;
      }
    },
    async invalidate(target) {
      const result = await call('cloudfront', 'create-invalidation', '--distribution-id', target.distribution, '--paths', '/*');
      return result.Invalidation?.Id;
    }
  };
}

async function fetchAsset(target, key) {
  const response = await fetch('https://' + target.host + '/' + key, { signal: AbortSignal.timeout(15_000) });
  if (response.status !== 200) throw new Error('CloudFront did not serve ' + key + ': ' + response.status);
  return { bytes: Buffer.from(await response.arrayBuffer()),
    mime: response.headers.get('content-type')?.split(';')[0], cache: response.headers.get('cache-control') ?? '', csp: response.headers.get('content-security-policy') };
}

async function checkImmutable(candidate, target, fetchFromCloudFront) {
  for (let offset = 0; offset < candidate.files.length; offset += 6) {
    await Promise.all(candidate.files.slice(offset, offset + 6).map(async file => {
      const served = await fetchFromCloudFront(target, file.key);
      if (digest(served.bytes) !== file.sha256 || served.mime !== file.mime || !served.cache.includes('immutable')) {
        throw new Error('Unexpected CloudFront bytes or headers for ' + file.key);
      }
    }));
  }
}

async function putImmutable(aws, target, file) {
  const created = await aws.put(target, file.key, file.bytes, { mime: file.mime, cache: immutable });
  if (!created && digest((await aws.get(target, file.key)).bytes) !== digest(file.bytes)) {
    throw new Error('Attempted change to retained immutable object: ' + file.key);
  }
}

async function confirmPublicIndex(target, expected, get = fetchAsset, attempts = 20) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    const indexes = await Promise.all(['index.html', 'login', 'dashboard'].map(route => get(target, route)))
      .catch(() => []);
    if (indexes.length === 3 && indexes.every(index => index.mime === 'text/html' && digest(index.bytes) === expected)) return;
    if (attempt + 1 < attempts) await delay(6000);
  }
  throw new Error('CloudFront index did not match ' + expected + ' at all three routes');
}

async function releaseShell(options, aws, get = fetchAsset, confirm = confirmPublicIndex) {
  let { target } = options;
  const { operation, candidate, expected, rollback } = options;
  if (!sha256.test(expected ?? '')) throw new Error('Specify the expected SHA-256 of the active index');
  if (!['verify', 'publish', 'rollback'].includes(operation)) throw new Error('Unknown shell release operation');
  target = checkDistribution(await aws.distribution(target), target);
  const active = await aws.get(target, target.indexKey);
  const activeSha = digest(active.bytes);
  if (operation === 'verify') {
    if (activeSha !== expected) throw new Error('Active index SHA-256 differs from the requested revision');
    await confirm(target, expected, get);
    if (candidate) {
      if (candidate.index.sha256 !== expected) throw new Error('Active index does not match the verified artifact');
      await checkImmutable(candidate, target, get);
    }
    return { environment: target.environment, operation, activeSha };
  }

  const nextSha = operation === 'publish' ? candidate?.index.sha256 : rollback;
  if (!sha256.test(nextSha ?? '')) throw new Error('Specify a verified release or backup SHA-256');
  if (activeSha !== expected && activeSha !== nextSha) throw new Error('Active index changed since this operation was planned');
  const backupKey = target.backupPath + expected + '/index.html';
  let next;
  const currentCsp = (await get(target, 'index.html')).csp;
  if (operation === 'publish') {
    assertIndexScripts(candidate.index.bytes, currentCsp);
    for (const file of candidate.files) await putImmutable(aws, target, file);
    await checkImmutable(candidate, target, get);
    next = candidate.index.bytes;
  } else {
    next = (await aws.get(target, target.backupPath + nextSha + '/index.html')).bytes;
    if (digest(next) !== nextSha) throw new Error('Rollback index does not match the requested digest');
    assertIndexScripts(next, currentCsp);
    for (const key of indexResources(next, target)) {
      if ((await get(target, key)).mime !== contentTypes[path.extname(key)]) {
        throw new Error('Rollback entry asset is unavailable: ' + key);
      }
    }
  }

  if (activeSha !== nextSha) {
    if (!/^"[a-f0-9]{32}(?:-[0-9]+)?"$/i.test(active.etag ?? '')) throw new Error('Active S3 index ETag is missing');
    await putImmutable(aws, target, { key: backupKey, bytes: active.bytes, mime: 'text/html' });
    checkDistribution(await aws.distribution(target), target);
    await aws.put(target, target.indexKey, next, { mime: 'text/html', cache: 'no-cache', ifMatch: active.etag });
  } else if (expected !== nextSha && digest((await aws.get(target, backupKey)).bytes) !== expected) {
    throw new Error('Cannot confirm the previous revision for this retried operation');
  }
  const invalidation = await aws.invalidate(target);
  await confirm(target, nextSha, get);
  return { environment: target.environment, operation, activeSha: nextSha, previousSha: expected, invalidation };
}

async function main() {
  const [operation, environment, expected, argument, sourceSha] = process.argv.slice(2);
  const target = deploymentTarget(environment);
  const candidate = operation !== 'rollback' && argument ? verifyArtifact(argument, target, sourceSha) : undefined;
  if (operation === 'validate') return console.log(JSON.stringify({ files: candidate.files.length, index: candidate.index.sha256 }));
  const workDirectory = fs.mkdtempSync(path.join(os.tmpdir(), 'vyracare-shell-'));
  try {
    console.log(JSON.stringify(await releaseShell({ target, operation, candidate, expected, rollback: argument },
      awsClient(workDirectory))));
  } finally {
    for (const file of fs.readdirSync(workDirectory)) fs.unlinkSync(path.join(workDirectory, file));
    fs.rmdirSync(workDirectory);
  }
}

if (require.main === module) main().catch(error => {
  console.error(error.stderr?.trim() || error.message);
  process.exitCode = 1;
});

module.exports = { checkDistribution, deploymentTarget, releaseShell, verifyArtifact };
