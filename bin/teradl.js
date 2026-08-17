#!/usr/bin/env node
'use strict';

// If someone runs this straight from a git clone/zip without `npm install`,
// requiring a dependency throws a raw MODULE_NOT_FOUND stack trace that
// looks like a bug in the package. Catch that specific case and print a
// clear instruction instead.
const REQUIRED_DEPS = ['chalk', 'axios', 'm3u8-parser', 'fluent-ffmpeg', 'node-fetch', 'playwright'];

const missing = REQUIRED_DEPS.filter((dep) => {
  try {
    require.resolve(dep);
    return false;
  } catch (e) {
    return true;
  }
});

if (missing.length > 0) {
  console.error('\nteradl: missing dependencies: ' + missing.join(', '));
  console.error('Run this once from the package folder, then try again:\n');
  console.error('  npm install\n');
  process.exit(1);
}

const { run } = require('../src/cli.js');

run(process.argv.slice(2));
