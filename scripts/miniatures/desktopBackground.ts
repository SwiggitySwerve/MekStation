import { randomInt } from 'node:crypto';
import { lstat } from 'node:fs/promises';

import type {
  IMiniatureDownload,
  MiniatureAction,
  IMiniatureStatus,
} from '../../desktop/types/Miniatures';

import { removeWithRetry, writeAtomic } from './fetch/disk';

interface IBackgroundOptions {
  readonly savePause?: (path: string) => Promise<void>;
  readonly arrived?: (previews: boolean) => void;
  readonly jitter?: () => number;
}
const minutes = [1, 2, 5, 15, 60];

/** One job for all windows. Checking while paused does not resume automatic delivery. */
export async function background(
  dest: string,
  models: IMiniatureDownload,
  {
    savePause = (path) => writeAtomic(path, Buffer.from('paused')),
    arrived,
    jitter = () => randomInt(0, 10001),
  }: IBackgroundOptions = {},
) {
  const marker = dest + '.paused';
  let automatic = await lstat(marker).then(
    () => false,
    (error) => {
      if (error.code === 'ENOENT') return true;
      throw error;
    },
  );
  let active: AbortController | undefined;
  let finished: Promise<void> | undefined;
  let retry: NodeJS.Timeout | undefined;
  let failures = 0;
  function start(verify = false) {
    if (
      active ||
      (!verify && (!automatic || models.status().phase === 'ready'))
    )
      return;
    clearTimeout(retry);
    const controller = new AbortController();
    active = controller;
    const before = models.status().remaining;
    finished = models
      .start(controller.signal, arrived, verify, !automatic)
      .finally(() => {
        active = undefined;
        const state = models.status();
        if (state.remaining < before) failures = 0;
        if (
          !controller.signal.aborted &&
          automatic &&
          (state.phase === 'offline' || state.retryable)
        ) {
          const backoff = minutes[Math.min(failures++, minutes.length - 1)];
          retry = setTimeout(() => start(), backoff * 60000 + jitter());
        }
      });
  }
  async function stop() {
    clearTimeout(retry);
    active?.abort();
    await finished;
  }
  if (automatic) start();
  return {
    async command(action: MiniatureAction): Promise<IMiniatureStatus> {
      if (action === 'wake' && models.status().phase === 'offline') start();
      if (action === 'verify') {
        await stop();
        failures = 0;
        start(true);
      }
      if (action === 'cancel-check' && models.status().phase === 'checking') {
        await stop();
        // Resume only a transfer that was automatic before the check.
        const restored = models.status();
        if (
          restored.phase === 'paused' ||
          restored.phase === 'offline' ||
          restored.retryable
        )
          start();
      }
      if (action === 'start') {
        await removeWithRetry(marker);
        automatic = true;
        failures = 0;
        start();
      }
      if (action === 'stop' || action === 'remove') {
        automatic = false;
        // Signal cancellation immediately. Pause persists while outstanding
        // writes drain. Remove must first free space even on a full disk.
        const draining = stop();
        if (action === 'remove') {
          await draining;
          await models.remove();
          await savePause(marker);
        } else {
          try {
            await savePause(marker);
          } finally {
            await draining;
          }
        }
      }
      const state = models.status();
      return !automatic && state.phase === 'offline'
        ? { ...state, phase: 'paused', error: undefined }
        : state;
    },
    async repair() {
      if (automatic && !active && models.status().phase === 'ready')
        start(true);
    },
  };
}
