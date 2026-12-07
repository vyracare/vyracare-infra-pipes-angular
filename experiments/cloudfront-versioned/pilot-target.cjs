'use strict';

// Restricted to disposable pilot buckets; never accepts regular environment buckets.
function isPilotBucket(bucket, environment) {
  if (!['dev', 'hml', 'production'].includes(environment) || typeof bucket !== 'string') return false;
  return /^vyracare-nf-pilot-[a-f0-9]{12}$/.test(bucket) ||
    new RegExp(`^vyracare-nf-${environment}-pilot-[a-f0-9]{12}$`).test(bucket);
}
module.exports = {isPilotBucket};
