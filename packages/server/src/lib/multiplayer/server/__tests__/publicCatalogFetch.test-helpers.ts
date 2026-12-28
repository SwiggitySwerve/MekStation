/**
 * Shared public/ catalog fetch doubles for server tests. Not a test file.
 */

import * as fs from 'fs';
import * as path from 'path';

/**
 * Serves public/ like the listening server does (post-listen HTTP): a
 * missing file answers 404 rather than throwing. Pass `root` to serve the
 * public/ folder of another directory.
 */
export function publicCatalogFetch(root?: string): typeof fetch {
  return (async (input: string | URL | Request) => {
    const raw = typeof input === 'string' ? input : input.toString();
    const pathname = raw.startsWith('http') ? new URL(raw).pathname : raw;
    // A static server decodes the URL path; catalog file names are encoded
    // per segment because they may contain spaces and `#`.
    const file = path.join(
      root ?? process.cwd(),
      'public',
      decodeURIComponent(pathname),
    );
    const found = fs.existsSync(file);
    const body = found ? fs.readFileSync(file, 'utf8') : '';
    return {
      ok: found,
      status: found ? 200 : 404,
      json: async () => JSON.parse(body) as unknown,
    } as Response;
  }) as typeof fetch;
}

/**
 * Serves public/ and throws for a file that is not there. Pass `root` when the
 * suite replaces process.cwd.
 */
export function strictCatalogFetch(root?: string): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = new URL(String(input), 'http://localhost');
    const body = fs.readFileSync(
      path.join(
        root ?? process.cwd(),
        'public',
        decodeURIComponent(url.pathname),
      ),
      'utf8',
    );
    return {
      ok: true,
      status: 200,
      json: async () => JSON.parse(body) as unknown,
    } as Response;
  }) as typeof fetch;
}
