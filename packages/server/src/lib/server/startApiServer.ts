/**
 * The server without Next: every route of src/pages/api and the multiplayer
 * WebSocket, on the same listener, refusals and database as the app. It serves
 * no pages and no files.
 *
 * scripts/server/build-api-server.mjs lists the route files and bundles this;
 * `npm run start:server` builds and starts it.
 *
 * @spec openspec/specs/multiplayer-server/spec.md
 */
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';

import * as sameHostGuard from '@/lib/api/sameHostGuard';
import { createApiRequestHandler } from '@/lib/server/apiRequestHandler';
import * as serverRuntime from '@/lib/server/customServerRuntime';
import {
  resolveListener,
  startMultiplayerHttpServer,
} from '@/lib/server/multiplayerHttpServer';
import { installCatalogJsonReader } from '@/services/units/CanonicalUnitService';
import { logger } from '@/utils/logger';

const PUBLIC_DIR = path.resolve('public');

/** Read a public JSON file, or undefined when it does not exist. */
async function readPublicJson(sitePath: string): Promise<unknown> {
  let text: string;
  try {
    text = await readFile(path.join(PUBLIC_DIR, sitePath), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw error;
  }
  return JSON.parse(text);
}

export function startApiServer(
  options: Parameters<typeof createApiRequestHandler>[0],
): void {
  const { hostname, port } = resolveListener({ packaged: true });
  if (!existsSync(path.join(PUBLIC_DIR, 'data', 'units'))) {
    logger.error(
      `[mp-boot] no unit catalog under ${PUBLIC_DIR}; start the server from the repository root`,
    );
    process.exit(1);
  }
  // The app answers the catalog's requests for its own files; nothing here does.
  installCatalogJsonReader(readPublicJson);
  startMultiplayerHttpServer({
    hostname,
    port,
    packaged: true,
    loadSameHostGuard: () => sameHostGuard,
    loadServerRuntime: () => serverRuntime,
    guardEveryRequest: true,
    handleRequest: createApiRequestHandler(options),
  }).catch((error: unknown) => {
    logger.error('[mp-boot] server failed to start', error);
    process.exit(1);
  });
}
