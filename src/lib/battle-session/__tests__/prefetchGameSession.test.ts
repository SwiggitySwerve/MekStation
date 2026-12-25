/** The battle page's files are in the browser before its route change. */
import { prefetchGameSession } from '../tacticalNavigation';

const scripts: Record<string, string> = {
  '/_next/static/chunks/entry.js': `__turbopack_load_page_chunks__("/gameplay/games/[id]", [
    "static/chunks/own.js",
    "static/chunks/shared~1.js"
  ])`,
  '/_next/static/chunks/plain.js': 'load("static/chunks/battle-screen.js")',
};
const page = window as { __BUILD_MANIFEST?: Record<string, string[]> };
const realFetch = global.fetch;
let fetched: string[];

beforeEach(() => {
  fetched = [];
  global.fetch = jest.fn(async (url: string) => {
    fetched.push(url);
    return { text: async () => scripts[url] ?? '' };
  }) as unknown as typeof fetch;
});
afterEach(() => {
  global.fetch = realFetch;
  delete page.__BUILD_MANIFEST;
});

it('fetches the files that the page names, not those of the battle screen', async () => {
  page.__BUILD_MANIFEST = {
    '/gameplay/games/[id]': [
      'static/chunks/entry.js',
      'static/chunks/plain.js',
    ],
  };
  const prefetch = jest.fn(async () => {});
  await prefetchGameSession('a b', { prefetch }, { spectator: true });
  expect(prefetch).toHaveBeenCalledWith('/gameplay/games/a%20b?spectator=1');
  expect(fetched).toEqual([
    '/_next/static/chunks/entry.js',
    '/_next/static/chunks/plain.js',
    '/_next/static/chunks/own.js',
    '/_next/static/chunks/shared~1.js',
  ]);
});

it('fetches nothing more where there is no build manifest', async () => {
  await prefetchGameSession('a', { prefetch: async () => {} });
  expect(fetched).toEqual([]);
});
