#!/usr/bin/env node
/**
 * Check if mm-data assets exist (for postinstall hook).
 *
 * This script is designed to be fast and non-blocking:
 * - Checks every file config/mm-data-assets.json requires, not just the
 *   version stamp (an older install keeps a matching stamp but lacks files
 *   the config added later)
 * - If any are missing, names them and suggests running fetch:assets
 * - Never fails the build (returns 0 even if assets missing)
 *
 * Usage:
 *   node scripts/mm-data/check-assets.js [--quiet]
 *
 * Options:
 *   --quiet    Suppress informational output (only show warnings)
 */

const fs = require('fs');
const path = require('path');

const { getExpectedAssets, findMissingAssets } = require('./asset-list.js');

const QUIET = process.argv.includes('--quiet');
const OUTPUT_DIR = path.join(process.cwd(), 'public/record-sheets');
const CONFIG_PATH = path.join(process.cwd(), 'config/mm-data-assets.json');

function log(msg) {
  if (!QUIET) {
    console.log(msg);
  }
}

function warn(msg) {
  console.warn(msg);
}

function main() {
  // Check if config exists
  if (!fs.existsSync(CONFIG_PATH)) {
    warn('⚠ mm-data config not found. Skipping asset check.');
    return 0;
  }

  const config = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf-8'));
  const expected = getExpectedAssets(config);
  const missing = findMissingAssets(expected, OUTPUT_DIR);

  if (missing.length === 0) {
    log(
      `✓ mm-data assets present (${config.version}, ${expected.length} files)`,
    );
    return 0;
  }

  if (missing.length < expected.length) {
    warn('');
    warn(
      `⚠ ${missing.length} of ${expected.length} required mm-data assets are missing:`,
    );
    for (const assetPath of missing.slice(0, 20)) {
      warn(`  - ${assetPath}`);
    }
    if (missing.length > 20) {
      warn(`  ... and ${missing.length - 20} more`);
    }
    warn('  Record sheets that use them will not render.');
    warn('  Run "npm run fetch:assets" to download the missing files.');
    warn('');
    return 0;
  }

  // Assets not present - provide helpful message
  warn('');
  warn('╭─────────────────────────────────────────────────────────────╮');
  warn('│  mm-data assets not found                                   │');
  warn('│                                                             │');
  warn('│  Record sheet templates and armor pips need to be fetched.  │');
  warn('│  Run the following command:                                 │');
  warn('│                                                             │');
  warn('│    npm run fetch:assets                                     │');
  warn('│                                                             │');
  warn('│  This downloads ~500 SVG files from jsDelivr CDN.           │');
  warn('│  The app will work without them, but PDF export and         │');
  warn('│  record sheet rendering will be unavailable.                │');
  warn('╰─────────────────────────────────────────────────────────────╯');
  warn('');

  // Always return success - don't block npm install
  return 0;
}

process.exit(main());
