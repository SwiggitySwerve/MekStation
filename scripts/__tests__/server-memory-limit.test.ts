import { execFileSync } from 'node:child_process';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as path from 'node:path';

import { EmbeddedServer } from '../../desktop/electron/main.server';

const mockSpawn = jest.fn();
jest.mock('child_process', () => ({
  ...jest.requireActual<object>('child_process'),
  spawn: (...args: unknown[]) => mockSpawn(...args),
}));

const LIMIT_FILE = 'packages/server/src/lib/server/server.env';
const LIMIT = `--env-file=${LIMIT_FILE}`;

/** Heap limit in bytes that Node reports for these flags. It counts the room for new objects. */
function heapLimit(...flags: string[]): number {
  const env = { ...process.env };
  delete env.NODE_OPTIONS;
  const code = 'console.log(v8.getHeapStatistics().heap_size_limit)';
  return Number(
    execFileSync(process.execPath, [...flags, '-e', code], {
      encoding: 'utf8',
      env,
    }),
  );
}

describe('memory limit of the shipped server', () => {
  it('is in the start command of npm start and of the Docker image', () => {
    const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    expect(scripts.start).toBe(
      `node ${LIMIT} scripts/next/start-standalone.mjs`,
    );
    expect(fs.readFileSync('Dockerfile', 'utf8')).toContain(
      `CMD ["node", "${LIMIT}", "server.js"]`,
    );
  });

  it('is in the start command of the desktop app', () => {
    const child = Object.assign(new EventEmitter(), { kill: jest.fn() });
    mockSpawn.mockReturnValue(child);
    const serverPath = path.join('srv', 'server.js');
    const server = new EmbeddedServer({
      cwd: 'srv',
      env: process.env,
      serverPath,
    });
    void server.waitUntilReady().catch(() => undefined);
    child.emit('error', new Error('not started in this test'));
    expect(mockSpawn).toHaveBeenCalledWith(
      process.execPath,
      [`--env-file=${path.join('srv', LIMIT_FILE)}`, serverPath],
      expect.objectContaining({ cwd: 'srv' }),
    );
  });

  it('makes Node keep less room for new objects', () => {
    const limited = heapLimit(LIMIT);
    expect(limited).toBe(heapLimit('--max-semi-space-size=8'));
    expect(limited).toBeLessThan(heapLimit());
  });
});
