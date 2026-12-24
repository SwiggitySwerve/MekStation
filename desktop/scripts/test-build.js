#!/usr/bin/env node
/**
 * Test Build Script
 *
 * Mimics the CI build steps locally for the system it runs on: builds the web
 * app and Electron, packs an unpacked app with electron-builder, then runs the
 * packaged security audit and the multiplayer socket smoke against it.
 *
 * Usage:
 *   npm run test:build
 */

const { execFileSync, execSync } = require('child_process');
const path = require('path');
const fs = require('fs');

const PLATFORM =
  process.platform === 'win32'
    ? 'win'
    : process.platform === 'darwin'
      ? 'mac'
      : 'linux';

console.log(`🧪 Testing the Electron build for this system (${PLATFORM})...\n`);

const desktopDir = path.join(__dirname, '..');
const rootDir = path.join(desktopDir, '..');
const OUTPUT_DIR =
  process.env.MEKSTATION_TEST_BUILD_OUTPUT_DIR || 'release-test';
const OUTPUT_FLAG = `--config.directories.output=${OUTPUT_DIR}`;
const packagedSecurityScript = path.join(
  desktopDir,
  'scripts',
  'validate-packaged-security.js',
);
const packagedSocketScript = path.join(
  rootDir,
  'scripts',
  'server',
  'validate-multiplayer-packaged-socket.mjs',
);

function resolvePackagedRuntime(platform, releaseDir) {
  const candidates =
    platform === 'win'
      ? [path.join(releaseDir, 'win-unpacked', 'MekStation.exe')]
      : platform === 'mac'
        ? [
            path.join(
              releaseDir,
              'mac',
              'MekStation.app',
              'Contents',
              'MacOS',
              'MekStation',
            ),
            path.join(
              releaseDir,
              'mac-arm64',
              'MekStation.app',
              'Contents',
              'MacOS',
              'MekStation',
            ),
            path.join(
              releaseDir,
              'mac-universal',
              'MekStation.app',
              'Contents',
              'MacOS',
              'MekStation',
            ),
          ]
        : [
            path.join(releaseDir, 'linux-unpacked', 'mekstation'),
            path.join(releaseDir, 'linux-unpacked', 'MekStation'),
          ];

  const runtimePath = candidates.find((candidate) => fs.existsSync(candidate));
  if (!runtimePath) {
    throw new Error(
      `Packaged Electron runtime not found. Checked: ${candidates.join(', ')}`,
    );
  }
  return runtimePath;
}

function resolvePackagedStandaloneDir(platform, releaseDir) {
  const candidates =
    platform === 'win'
      ? [path.join(releaseDir, 'win-unpacked', 'resources', 'next-standalone')]
      : platform === 'mac'
        ? [
            path.join(
              releaseDir,
              'mac',
              'MekStation.app',
              'Contents',
              'Resources',
              'next-standalone',
            ),
            path.join(
              releaseDir,
              'mac-arm64',
              'MekStation.app',
              'Contents',
              'Resources',
              'next-standalone',
            ),
            path.join(
              releaseDir,
              'mac-universal',
              'MekStation.app',
              'Contents',
              'Resources',
              'next-standalone',
            ),
          ]
        : [
            path.join(
              releaseDir,
              'linux-unpacked',
              'resources',
              'next-standalone',
            ),
          ];

  const standaloneDir = candidates.find((candidate) =>
    fs.existsSync(candidate),
  );
  if (!standaloneDir) {
    throw new Error(
      `Packaged Next standalone resources not found. Checked: ${candidates.join(
        ', ',
      )}`,
    );
  }
  return standaloneDir;
}

// Step 1: Build Next.js application
console.log('📦 Step 1: Building Next.js application...');
try {
  execSync('npm run build', {
    cwd: rootDir,
    stdio: 'inherit',
    env: { ...process.env, NODE_ENV: 'production' },
  });
  console.log('✅ Next.js build complete\n');
} catch (error) {
  console.error('❌ Next.js build failed');
  process.exit(1);
}

// Step 2: Build Electron TypeScript
console.log('🔨 Step 2: Building Electron TypeScript...');
try {
  execSync('npm run build', {
    cwd: desktopDir,
    stdio: 'inherit',
  });
  console.log('✅ Electron TypeScript build complete\n');
} catch (error) {
  console.error('❌ Electron TypeScript build failed');
  process.exit(1);
}

// Step 3: Prepare an Electron-only Next.js standalone copy and rebuild native modules
// there. Root `.next/standalone` must stay plain-Node compatible for `npm run start`.
console.log(
  '🧩 Step 3: Preparing Electron standalone native modules (isolated ABI copy)...',
);
try {
  execSync('npm run rebuild:next-standalone', {
    cwd: desktopDir,
    stdio: 'inherit',
  });
  console.log('✅ Electron standalone native rebuild complete\n');
} catch (error) {
  console.error('❌ Electron standalone native rebuild failed');
  process.exit(1);
}

// Step 4: Verify build outputs exist
console.log('🔍 Step 4: Verifying build outputs...');
const mainJsPath = path.join(desktopDir, 'dist', 'electron', 'main.js');
if (!fs.existsSync(mainJsPath)) {
  console.error(`❌ Main entry file not found: ${mainJsPath}`);
  process.exit(1);
}
console.log('✅ Build outputs verified\n');

// Step 5: Pack with electron-builder and check the packed app
console.log('🚀 Step 5: Testing electron-builder configuration...\n');

try {
  // Use pack mode for faster testing (doesn't create installer, just unpacks)
  console.log(`Running: npm run pack (testing ${PLATFORM} configuration)\n`);

  // Clear problematic cache before building to avoid symlink issues
  if (PLATFORM === 'win') {
    const electronCache = path.join(desktopDir, '.electron-cache');
    if (fs.existsSync(electronCache)) {
      console.log('Clearing electron-builder cache to avoid symlink issues...');
      try {
        // Clear the entire cache, not just winCodeSign
        execSync(`rmdir /s /q "${electronCache}"`, { stdio: 'ignore' });
      } catch (e) {
        console.warn(
          'Warning: Could not clear cache (may be in use):',
          e.message,
        );
      }
    }
  }

  // Keep executable icon/metadata editing enabled, matching release builds.
  // signExecutable=false skips code signing without skipping those resources.
  const packCommand =
    PLATFORM === 'win'
      ? `npx electron-builder --win --x64 --dir ${OUTPUT_FLAG} --config.win.signExecutable=false`
      : PLATFORM === 'mac'
        ? `npx electron-builder --mac --dir ${OUTPUT_FLAG} --config.mac.sign=false`
        : `npx electron-builder --linux --dir ${OUTPUT_FLAG}`;

  execSync(packCommand, {
    cwd: desktopDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      // Prevent publishing during test
      CI: 'false',
      // Disable signing to avoid downloading signing tools
      CSC_IDENTITY_AUTO_DISCOVERY: 'false',
      // Skip code signing completely
      SKIP_NOTARIZATION: 'true',
      ELECTRON_BUILDER_CACHE: path.join(desktopDir, '.electron-cache'),
    },
  });

  // Verify output exists
  const releaseDir = path.join(desktopDir, OUTPUT_DIR);
  if (fs.existsSync(releaseDir)) {
    const files = fs.readdirSync(releaseDir);
    if (files.length > 0) {
      console.log('\nRunning packaged security audit...');
      execFileSync(
        process.execPath,
        [packagedSecurityScript, `--output-dir=${OUTPUT_DIR}`],
        {
          cwd: desktopDir,
          stdio: 'inherit',
        },
      );
      console.log('\nRunning packaged multiplayer socket smoke...');
      const packagedRuntime = resolvePackagedRuntime(PLATFORM, releaseDir);
      const packagedStandaloneDir = resolvePackagedStandaloneDir(
        PLATFORM,
        releaseDir,
      );
      execFileSync(
        process.execPath,
        [
          packagedSocketScript,
          `--repo-root=${rootDir}`,
          `--standalone-dir=${packagedStandaloneDir}`,
          `--electron-node-exe=${packagedRuntime}`,
        ],
        {
          cwd: rootDir,
          stdio: 'inherit',
        },
      );
      console.log(`\n✅ ${PLATFORM} build test successful!`);
      console.log(`   Output: ${releaseDir}`);
    } else {
      throw new Error('Release directory is empty');
    }
  } else {
    throw new Error('Release directory not created');
  }
} catch (error) {
  console.error(`\n❌ ${PLATFORM} build test failed - ${error.message}`);
  console.log('\nCommon issues:');
  console.log('  - Missing LICENSE file (should be at ../LICENSE)');
  console.log('  - Icon files missing (currently optional)');
  console.log('  - Path configuration issues in electron-builder.yml');
  console.log('  - Missing dependencies or build tools');
  process.exit(1);
}

console.log('\n💡 Next steps:');
console.log('   - Full installer: cd desktop && npm run dist');
console.log('   - Test in CI: Push changes and check GitHub Actions');
