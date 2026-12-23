// Separate from default discovery and the BattleMech-only observer.
const base = require('./runtime-roundtrip.config.js');
module.exports = {
  ...base,
  setupFilesAfterEnv: ['<rootDir>/jest.setup.js'],
  testMatch: [
    '<rootDir>/scripts/runtime-parity/roundtrip/family-library.jest.js',
  ],
};
