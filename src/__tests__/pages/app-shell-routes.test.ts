import * as fs from 'node:fs';
import * as path from 'node:path';

/**
 * Every page of the app has one place in `e2e/app-shell-route-manifest.json`,
 * the list the browser route checks and the layout sweep work through. A new
 * page missing from it would get neither.
 */
interface RouteGroup {
  readonly label: string;
  readonly patterns: readonly string[];
}

interface RouteManifest {
  readonly primaryRoutes: readonly { readonly path: string }[];
  readonly recoveryRoutes: readonly { readonly pattern: string }[];
  readonly delegatedRoutes: readonly RouteGroup[];
  readonly knownGapRoutes: readonly RouteGroup[];
  readonly testHarnessRoutes: readonly RouteGroup[];
}

const root = process.cwd();
const PAGES = path.join(root, 'src/pages');

/** `/units/[id]` for `src/pages/units/[id].tsx`; an optional rest is dropped. */
function pageRoutes(): string[] {
  return fs
    .readdirSync(PAGES, { recursive: true, encoding: 'utf8' })
    .map((file) => file.split(path.sep).join('/'))
    .filter((file) => /\.tsx?$/.test(file) && !/^(api\/|_)/.test(file))
    .map((file) => `/${file.replace(/\.tsx?$/, '')}`)
    .map((route) => route.replace(/\/(index|\[\[\.\.\..+\]\])$/, '') || '/')
    .sort();
}

describe('app shell routes', () => {
  it('lists every page exactly once', () => {
    const manifest = JSON.parse(
      fs.readFileSync(
        path.join(root, 'e2e/app-shell-route-manifest.json'),
        'utf8',
      ),
    ) as RouteManifest;
    const listed = [
      ...manifest.primaryRoutes.map((route) => route.path),
      ...manifest.recoveryRoutes.map((route) => route.pattern),
      ...[
        ...manifest.delegatedRoutes,
        ...manifest.knownGapRoutes,
        ...manifest.testHarnessRoutes,
      ].flatMap((group) => group.patterns),
    ];

    expect(pageRoutes().length).toBeGreaterThan(50);
    // A link to a part of a page (`/settings#vault`) is not a page of its own.
    expect(listed.filter((route) => !route.includes('#')).sort()).toEqual(
      pageRoutes(),
    );
  });
});
