'use strict';

const retained = require('./rollback-retained.cjs');

if (require.main === module) retained.main('dev', process.argv.slice(2));

module.exports = retained;
