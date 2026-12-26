import { expect } from '@playwright/test';
import { spawn, type ChildProcess } from 'node:child_process';
import { createServer } from 'node:net';
import path from 'node:path';

/** Only a production build can start twice. */
export const OWN_SERVER = path.resolve('.next/standalone/server.js');

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const probe = createServer().on('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const address = probe.address();
      probe.close(() =>
        typeof address === 'object' && address
          ? resolve(address.port)
          : reject(new Error('no port')),
      );
    });
  });
}

/** Another computer: the same build with a data folder of its own. */
export async function startOwnServer(
  dataDir: string,
  restartPort?: number,
): Promise<{ url: string; server: ChildProcess }> {
  const port = restartPort ?? (await freePort());
  const server = spawn(process.execPath, [OWN_SERVER], {
    stdio: 'ignore',
    env: {
      ...process.env,
      NODE_ENV: 'production',
      HOSTNAME: '127.0.0.1',
      PORT: String(port),
      DATABASE_PATH: path.join(dataDir, 'mekstation.db'),
      MULTIPLAYER_STORE: 'durable',
      MULTIPLAYER_DB_PATH: path.join(dataDir, 'matches.db'),
    },
  });
  const url = `http://127.0.0.1:${port}`;
  await expect
    .poll(
      () =>
        fetch(`${url}/api/health`).then(
          (res) => res.ok,
          () => false,
        ),
      { timeout: 60_000 },
    )
    .toBe(true);
  return { url, server };
}
