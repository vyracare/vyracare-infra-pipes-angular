'use strict';

// Offline, conservative check of one CloudFront config and one verified release plan.
// It does not query AWS, inspect edge functions, or perform a deployment.
const fs = require('node:fs');
const DISABLED = '4135ea2d-6df8-44a3-9df3-4b5a84be39ad';
const VERSIONED_RELEASE_CACHE_POLICY_ID = 'f222a223-0efe-42e1-a0f1-96b9eb4c177b';

function matches(pattern, key) {
  if (typeof pattern !== 'string' || !pattern) throw Error('Invalid path pattern');
  const normalized = pattern.replace(/^\//, '');
  const expression = [...normalized].map(c => c === '*' ? '.*' : c === '?' ? '.' : c.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('');
  return new RegExp(`^${expression}$`).test(key);
}

function validate(config, plan, expectedOrigin) {
  if (!config?.DefaultCacheBehavior || !['dev', 'hml', 'production'].includes(plan?.environment) ||
      !Array.isArray(plan.files) || !plan.files.length || typeof expectedOrigin !== 'string' || !expectedOrigin) {
    throw Error('Expected distribution config, nonempty release plan and origin ID');
  }
  const origins = config.Origins?.Items;
  if (!Array.isArray(origins) || origins.filter(item => item.Id === expectedOrigin).length !== 1) {
    throw Error('Expected origin must exist exactly once');
  }
  const origin = origins.find(item => item.Id === expectedOrigin);
  if (origin.OriginPath !== '') throw Error('Versioned release origin must point to bucket root');
  const prefix = `releases/${plan.environment}/`;
  const keys = plan.files.map(file => {
    if (typeof file.key !== 'string' || !file.key.startsWith(prefix) || file.key.includes('..') || file.cacheControl !== 'no-cache') {
      throw Error('Unexpected release plan entry');
    }
    return file.key;
  });
  keys.push(`pointers/${plan.environment}/current.json`);
  const behaviors = config.CacheBehaviors?.Items || [];
  if (!Array.isArray(behaviors)) throw Error('Invalid cache behaviors');
  for (const key of keys) {
    const behavior = behaviors.find(item => matches(item.PathPattern, key)) || config.DefaultCacheBehavior;
    const isRelease = key.startsWith(prefix);
    const hasApprovedVersionedCache = isRelease &&
      behavior.PathPattern === `/releases/${plan.environment}/*` &&
      behavior.CachePolicyId === VERSIONED_RELEASE_CACHE_POLICY_ID;
    if (behavior.TargetOriginId !== expectedOrigin ||
        (behavior.CachePolicyId !== DISABLED && !hasApprovedVersionedCache)) {
      throw Error(`Unexpected origin or cache policy for ${key}`);
    }
  }
  return {environment: plan.environment, checkedReleaseFiles: keys.length - 1, pointer: keys.at(-1), cachePolicyId: DISABLED};
}

if (require.main === module) {
  try {
    const [configFile, planFile, origin] = process.argv.slice(2);
    if (!configFile || !planFile || !origin) throw Error('Usage: validate-cloudfront-cache.cjs CONFIG_JSON PLAN_JSON ORIGIN_ID');
    console.log(JSON.stringify(validate(JSON.parse(fs.readFileSync(configFile, 'utf8')), JSON.parse(fs.readFileSync(planFile, 'utf8')), origin)));
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
module.exports = {matches, validate};
