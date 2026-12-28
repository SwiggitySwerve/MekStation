/** Hosted Windows only. Replace a model that another process is still reading. */
import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

import { writeAtomic } from '../miniatures/fetch/disk';
import { lockFile } from './machine.ts';

const folder = await mkdtemp(join(tmpdir(), 'miniature-lock-'));
try {
  const target = join(folder, 'sample.board.glb');
  await writeFile(target, 'old');
  const unlock = await lockFile(target);
  const release = sleep(750).then(unlock);
  try {
    await writeAtomic(target, Buffer.from('new'));
  } finally {
    await release;
  }
  assert.equal(await readFile(target, 'utf8'), 'new');
} finally {
  await rm(folder, { recursive: true, force: true });
}
