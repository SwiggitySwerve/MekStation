const path = require('node:path');

// better-sqlite3 ships one Node-API binary per platform, and plain Node and
// Electron load the same file. An image is always finished on the system it is
// for, so it keeps only the binary of the running one.
const musl =
  process.platform === 'linux' &&
  !process.report.getReport().header.glibcVersionRuntime;

// One descriptor owns what a native package builds from and what it ships.
const nativeModules = [
  {
    name: 'better-sqlite3',
    // `build` exists only after a local compile and would win over the shipped binary.
    buildSources: ['binding.gyp', 'build', 'deps', 'src'],
    runtimeBinding: path.join(
      'prebuilds',
      `${musl ? 'linuxmusl' : process.platform}-${process.arch}.node`,
    ),
  },
];

module.exports = { nativeModules };
