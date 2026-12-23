import type { NextConfig } from 'next';
import type { Configuration, WebpackPluginInstance } from 'webpack';

import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
} from 'next/constants';
import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, resolve, sep } from 'node:path';

import { buildSecurityHeaders } from './desktop/electron/securityPolicy';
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
const campRuntimeRouted = /^[0-9a-f]{64}$/.test(
  process.env.CAMP01_RUNTIME_LEASE ?? '',
);
const camp00NextDistDir = process.env.CAMP01_NEXT_DIST_DIR;
const nextDistDir =
  camp00NextDistDir ??
  (campRuntimeRouted ? process.env.MEKSTATION_NEXT_DIST_DIR : undefined);
if (nextDistDir && !camp00NextDistDir) {
  const repositoryRoot = resolve(process.cwd());
  const resolvedNextDistDir = resolve(repositoryRoot, nextDistDir);
  if (
    resolvedNextDistDir === repositoryRoot ||
    !resolvedNextDistDir.startsWith(`${repositoryRoot}${sep}`)
  ) {
    throw new Error('Next output directory escaped the repository root.');
  }
}

interface WebpackContext {
  buildId: string;
  dev: boolean;
  isServer: boolean;
  defaultLoaders: unknown;
  webpack: {
    ProgressPlugin: new (options: {
      activeModules?: boolean;
      entries?: boolean;
      modules?: boolean;
      dependencies?: boolean;
    }) => WebpackPluginInstance;
  };
}

function productionHarnessAliases(
  production: boolean,
  absolute: boolean,
): Record<string, string> {
  if (!production || process.env.NEXT_PUBLIC_E2E_MODE === 'true') return {};
  const target = './src/testing/emptyTacticalMapE2EHarness.tsx';
  const storeExposure = './src/testing/emptyStoreExposure.ts';
  return {
    '@/testing/TacticalMapE2EHarness': absolute
      ? resolve(process.cwd(), target)
      : target,
    '@/lib/e2e/storeExposure': absolute
      ? resolve(process.cwd(), storeExposure)
      : storeExposure,
  };
}

const nextConfig = (phase: string): NextConfig => ({
  ...(nextDistDir ? { distDir: nextDistDir } : {}),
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
    resolveAlias: {
      fs: { browser: './src/utils/construction/emptyModule.ts' },
      path: { browser: './src/utils/construction/emptyModule.ts' },
      ...productionHarnessAliases(phase === PHASE_PRODUCTION_BUILD, false),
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
    // Retain Next's ESM externals policy for the remaining --webpack commands.
    esmExternals: true,
    agentUpgrade: false,
    // 16.3 turned the on-disk build cache on by default. Builds stay uncached,
    // as before the upgrade, until the cache is adopted deliberately: Next waits
    // for it to be written before exiting and a corrupt cache fails a build.
    turbopackFileSystemCacheForBuild: false,
  },

  // Webpack configuration for bundle optimization
  webpack: (
    config: Configuration,
    { dev, isServer, webpack }: WebpackContext,
  ): Configuration => {
    // Preserve the existing --webpack side-effect policy. This disables
    // package sideEffects optimization; Turbopack does not use this callback.
    if (!dev && config.optimization && config.module?.rules) {
      config.optimization.sideEffects = false;

      // Retain the legacy equipment rule for webpack builds on POSIX paths.
      config.module.rules.push({
        test: /src\/data\/equipment.*\.ts$/,
        sideEffects: false,
      });
    }

    // Analyze development bundles only when explicitly requested.
    if (dev && !isServer && process.env.ANALYZE === 'true' && config.plugins) {
      const { BundleAnalyzerPlugin } = createRequire(
        join(process.cwd(), 'next.config.ts'),
      )('webpack-bundle-analyzer') as typeof import('webpack-bundle-analyzer');
      config.plugins.push(
        new BundleAnalyzerPlugin({
          analyzerMode: 'server',
          analyzerPort: 8888,
          openAnalyzer: false,
        }),
      );
    }

    // Keep progress feedback for webpack analysis/profile/debug and CAMP-00.
    if (!dev && config.plugins) {
      config.plugins.push(
        new webpack.ProgressPlugin({
          activeModules: true,
          entries: true,
          modules: true,
          dependencies: true,
        }),
      );
    }

    // Optimize module resolution for faster builds
    if (config.resolve) {
      const browserNodeAliases: Record<string, string> = !isServer
        ? {
            fs: join(process.cwd(), 'src/utils/construction/emptyModule.ts'),
            path: join(process.cwd(), 'src/utils/construction/emptyModule.ts'),
          }
        : {};
      const e2eHarnessAliases = productionHarnessAliases(!dev, true);

      config.resolve.alias = {
        ...(config.resolve.alias as Record<string, string | false | string[]>),
        ...browserNodeAliases,
        ...e2eHarnessAliases,
        '@/services': './src/services',
        '@/utils': './src/utils',
        '@/components': './src/components',
        '@/data': './src/data',
        '@/types': './src/types',
      };
    }

    return config;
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
    BUNDLE_ANALYZE: process.env.ANALYZE === 'true' ? 'true' : 'false',
    BUILD_TIME: new Date().toISOString(),
    APP_VERSION: appVersion,
    BUILD_NUMBER: buildNumber,
    BUILD_VERSION: buildVersion,
    GIT_SHA: gitSha,
    NEXT_PUBLIC_APP_VERSION: appVersion,
    NEXT_PUBLIC_BUILD_NUMBER: buildNumber,
    NEXT_PUBLIC_BUILD_VERSION: buildVersion,
    NEXT_PUBLIC_GIT_SHA: gitSha,
  },
});

export default nextConfig;
