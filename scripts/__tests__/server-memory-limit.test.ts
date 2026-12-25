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

/** Most room, in MB, that Node takes for new objects while it creates many. */
const PROBE = `
  const v8 = require('node:v8');
  const kept = [];
  let most = 0;
  for (let i = 0; i < 2e6; i++) {
    kept[i % 60000] = { i, pair: [i, i] };
    if (i % 20000) continue;
    const space = v8.getHeapSpaceStatistics().find((s) => s.space_name === 'new_space');
    most = Math.max(most, space.space_size / 1048576);
  }
  console.log(most);
`;

describe('memory limit of the shipped server', () => {
  it('is in the start command of npm start and of the Docker image', () => {
    const { scripts } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
    expect(scripts.start).toBe(`node ${LIMIT} .next/standalone/server.js`);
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

  it('keeps the room for new objects at two halves of 8 MB', () => {
    const env = { ...process.env };
    delete env.NODE_OPTIONS;
    const most = execFileSync(process.execPath, [LIMIT, '-e', PROBE], {
      encoding: 'utf8',
      env,
    });
    expect(Number(most)).toBeGreaterThan(8);
    expect(Number(most)).toBeLessThanOrEqual(16);
  });
});
