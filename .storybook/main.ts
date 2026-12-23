import type { StorybookConfig } from '@storybook/react-vite';

import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'path';
import { mergeConfig, type Plugin } from 'vite';

import { aliasPaths, SOURCE_ROOTS } from '../scripts/lib/package-roots.cjs';

/**
 * Resolves `@/` through the package roots in order. A Vite alias has a single
 * target, so it cannot. The mocks below are aliases, which Vite applies first.
 */
const packageRoots: Plugin = {
  name: 'package-roots',
  enforce: 'pre',
  async resolveId(source, importer, options) {
    if (!source.startsWith('@/')) return null;
    for (const file of aliasPaths(source)) {
      const found = await this.resolve(
        resolve(process.cwd(), file),
        importer,
        options,
      );
      if (found) return found;
    }
    return null;
  },
};

const config: StorybookConfig = {
  stories: SOURCE_ROOTS.flatMap((root) => [
    `../${root}/**/*.mdx`,
    `../${root}/**/*.stories.@(js|jsx|mjs|ts|tsx)`,
  ]),
  addons: [
    '@storybook/addon-essentials',
    '@storybook/addon-a11y',
    '@storybook/addon-interactions',
  ],
  framework: {
    name: '@storybook/react-vite',
    options: {},
  },
  docs: {
    autodocs: 'tag',
  },
  staticDirs: ['../public'],
  viteFinal: async (config) => {
    return mergeConfig(config, {
      plugins: [packageRoots, tailwindcss()],
      publicDir: false,
      resolve: {
        alias: {
          'next/link': resolve(process.cwd(), '.storybook/mocks/next-link.tsx'),
          'next/head': resolve(process.cwd(), '.storybook/mocks/next-head.tsx'),
          'next/router': resolve(
            process.cwd(),
            '.storybook/mocks/next-router.tsx',
          ),
          'next/navigation': resolve(
            process.cwd(),
            '.storybook/mocks/next-router.tsx',
          ),
          '@/hooks/useDeviceCapabilities': resolve(
            process.cwd(),
            '.storybook/mocks/useDeviceCapabilities.tsx',
          ),
        },
      },
      css: {
        postcss: {},
      },
    });
  },
};

export default config;
