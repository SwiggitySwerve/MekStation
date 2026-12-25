import type { NextConfig } from 'next';

import {
  PHASE_ANALYZE,
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_TEST,
} from 'next/constants';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildSecurityHeaders } from './desktop/electron/securityPolicy';
import { buildIdentity } from './scripts/next/build-identity.mjs';
import { deploymentTraceExcludes } from './scripts/next/deployment-files.mjs';

const FALLBACK_APP_VERSION = '0.0.0';
const FALLBACK_BUILD_NUMBER = '0';

function runCommand(command: string): string | undefined {
  try {
    const output = execSync(command, {
      stdio: ['ignore', 'pipe', 'ignore'],
    })
      .toString()
      .trim();

    return output.length > 0 ? output : undefined;
  } catch {
    return undefined;
  }
}

function readPackageVersion(): string {
  try {
    const packageJsonPath = join(process.cwd(), 'package.json');
    const packageJson = JSON.parse(readFileSync(packageJsonPath, 'utf-8')) as {
      version?: unknown;
    };

    if (typeof packageJson.version === 'string') {
      const version = packageJson.version.trim();
      if (version.length > 0) {
        return version;
      }
    }
  } catch {
    return FALLBACK_APP_VERSION;
  }

  return FALLBACK_APP_VERSION;
}

const appVersion =
  process.env.npm_package_version?.trim() || readPackageVersion();
const buildNumber =
  process.env.BUILD_NUMBER?.trim() ||
  process.env.GITHUB_RUN_NUMBER?.trim() ||
  runCommand('git rev-list --count HEAD') ||
  FALLBACK_BUILD_NUMBER;
const gitSha = runCommand('git rev-parse --short HEAD') || 'unknown';
const buildVersion = `${appVersion}+${buildNumber}`;

function productionHarnessAliases(production: boolean): Record<string, string> {
  if (!production || process.env.NEXT_PUBLIC_E2E_MODE === 'true') return {};
  return {
    '@/pages-modules/test-pages/TacticalMapE2EHarness':
      './src/pages-modules/test-pages/emptyTacticalMapE2EHarness.tsx',
    '@/lib/e2e/storeExposure': './src/lib/e2e/emptyStoreExposure.ts',
  };
}

const nextConfig = (phase: string): NextConfig => ({
  // Keep the transient Next Dev Tools badge out of Playwright's page scans.
  ...(phase === PHASE_DEVELOPMENT_SERVER &&
  process.env.NEXT_PUBLIC_E2E_MODE === 'true'
    ? { devIndicators: false }
    : {}),
  // Enable React strict mode for better development experience
  reactStrictMode: true,

  // Turbopack config — resolve Node.js-only modules for browser builds
  // (equipmentBVResolver.ts uses fs/path for catalog loading at runtime)
  turbopack: {
    // Browser bundles keep only zod's English messages (the loader says why).
    rules: {
      '**/zod/v4/locales/index.js': {
        condition: 'browser',
        loaders: ['./scripts/next/zod-english-locales-loader.cjs'],
      },
    },
    resolveAlias: {
      fs: {
        browser: './packages/engine/src/utils/construction/emptyModule.ts',
      },
      path: {
        browser: './packages/engine/src/utils/construction/emptyModule.ts',
      },
      // `next analyze` has its own phase and must report what a build ships.
      ...productionHarnessAliases(
        phase === PHASE_PRODUCTION_BUILD || phase === PHASE_ANALYZE,
      ),
    },
  },

  // Configure page extensions to exclude test files
  pageExtensions: ['ts', 'tsx', 'js', 'jsx'],

  // Enable standalone output for Docker and Electron deployment
  // This creates a self-contained build with all dependencies
  output: 'standalone',

  // Artifact creation is separate from validation. PR's required Lint and Test
  // aggregator and release validation gate typecheck, lint and desktop types.
  typescript: {
    ignoreBuildErrors: true,
  },

  // Pin the file-tracing root to this app directory. Without this, Next walks
  // up to the outermost lockfile — in a git worktree under .claude/worktrees/
  // that is the main checkout, which nests the standalone server under
  // .next/standalone/.claude/worktrees/<name>/ and breaks the hydrate step.
  outputFileTracingRoot: process.cwd(),
  outputFileTracingExcludes: {
    '/*': deploymentTraceExcludes,
  },

  // Next 16.3+ writes its own block into AGENTS.md when `next dev` starts, and
  // 16.4+ adds upgrade instructions there and checks for upgrades during builds.
  // The repository owns AGENTS.md and changes versions deliberately.
  agentRules: false,

  experimental: {
    agentUpgrade: false,
    // 16.3 turned the on-disk build cache on by default. Builds stay uncached,
    // as before the upgrade, until the cache is adopted deliberately: Next waits
    // for it to be written before exiting and a corrupt cache fails a build.
    turbopackFileSystemCacheForBuild: false,
  },

  // Enable static optimization
  trailingSlash: false,

  // Optimize images
  images: {
    // No runtime image optimization in the standalone server or Electron:
    // assets are pre-sized, and sharp is excluded from every deployment image
    // (its libvips never shipped; PARITY-PLAN 1.0.53).
    unoptimized: true,
    formats: ['image/webp', 'image/avif'],
    minimumCacheTTL: 31536000, // 1 year
  },

  // Enable compression
  compress: true,

  // Power-user settings
  poweredByHeader: false,

  async headers() {
    return [
      {
        source: '/:path*',
        headers: buildSecurityHeaders(process.env.NODE_ENV === 'development'),
      },
    ];
  },

  // Generate build ID for cache busting
  generateBuildId: async () => {
    return `${Date.now()}`;
  },

  // Environment variables for build optimization
  env: {
    BUILD_TIME: new Date().toISOString(),
    APP_VERSION: appVersion,
    BUILD_NUMBER: buildNumber,
    BUILD_VERSION: buildVersion,
    GIT_SHA: gitSha,
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_BUILD_NUMBER: buildNumber,
    NEXT_PUBLIC_BUILD_VERSION: buildVersion,
    NEXT_PUBLIC_GIT_SHA: gitSha,
    // A test run is no build. Jest loads this file on every start, and reading
    // all sources and the whole catalog would delay each run.
    ...(phase === PHASE_TEST ? {} : buildIdentity(process.cwd())),
  },
});

export default nextConfig;
