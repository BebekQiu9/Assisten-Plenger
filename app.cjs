'use strict';

// CommonJS entrypoint for Rumahweb cPanel (Phusion Passenger / Setup Node.js App).
// Bridges CommonJS require() cleanly into the ESM unified entrypoint (start.js)
// without triggering ERR_REQUIRE_ESM on Node 18/20.
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const startEntryUrl = pathToFileURL(path.join(__dirname, 'start.js')).href;

import(startEntryUrl).catch((err) => {
  console.error('[cpanel-entry] Failed to boot ASSISTEN PLENGER via app.cjs:', err);
  process.exit(1);
});
