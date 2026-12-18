'use strict';

const fs = require('node:fs');

function defaultOrigin(config) {
  const target = config?.DefaultCacheBehavior?.TargetOriginId;
  const matches = (config?.Origins?.Items ?? []).filter(origin => origin.Id === target);
  if (!target || matches.length !== 1) throw new Error('CloudFront default origin could not be identified');
  return matches[0];
}

function locateDistribution(result, bucket, comment, prefix) {
  const candidates = (result.DistributionList?.Items ?? []).map(item => ({
    item, origin: defaultOrigin(item)
  })).filter(({ origin }) => origin.DomainName.startsWith(bucket + '.s3'));
  const match = candidates.find(({ item }) => item.Comment === comment) ??
    candidates.find(({ origin }) => (origin.OriginPath ?? '').startsWith(prefix));
  const identity = (match ?? candidates[0])?.origin.S3OriginConfig?.OriginAccessIdentity ?? '';
  return {
    distributionId: match?.item.Id ?? '',
    oaiId: identity.replace(/^origin-access-identity\/cloudfront\//, '')
  };
}

function switchDefaultOrigin(config, nextPath) {
  if (typeof nextPath !== 'string' || (nextPath !== '' && !nextPath.startsWith('/'))) {
    throw new Error('Invalid CloudFront origin path');
  }
  defaultOrigin(config).OriginPath = nextPath;
  return config;
}

if (require.main === module) {
  try {
    const [operation, ...args] = process.argv.slice(2);
    const input = JSON.parse(fs.readFileSync(0, 'utf8'));
    switch (operation) {
      case 'detect':
        console.log(JSON.stringify(locateDistribution(input, ...args)));
        break;
      case 'path':
        console.log(defaultOrigin(input).OriginPath ?? '');
        break;
      case 'set-path':
        console.log(JSON.stringify(switchDefaultOrigin(input, ...args)));
        break;
      default:
        throw new Error('Unknown CloudFront origin operation');
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { defaultOrigin, locateDistribution, switchDefaultOrigin };
