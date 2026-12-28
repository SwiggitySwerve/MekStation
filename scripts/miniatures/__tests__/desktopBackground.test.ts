/** @jest-environment node */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { background } from '../desktopBackground';

test('auto-starts once and keeps Pause and Remove across workers', async () => {
  const root = mkdtempSync(join(tmpdir(), 'background-'));
  try {
    const dest = join(root, 'pack');
    let phase = 'absent';
    const start = jest.fn(async (signal: AbortSignal) => {
      phase = 'downloading';
      await new Promise((resolve) => signal.addEventListener('abort', resolve));
      phase = 'paused';
    });
    const remove = jest.fn(async () => {
      phase = 'absent';
    });
    const models = {
      start,
      remove,
      notice: async () => '',
      status: () => ({
        phase: phase as 'absent',
        remaining: 10,
        total: 10,
        installedBytes: 14,
        notices: false,
      }),
    };
    const first = await background(dest, models);
    expect(start).toHaveBeenCalledTimes(1);
    await first.command('start');
    expect(start).toHaveBeenCalledTimes(1);
    await first.command('stop');
    const second = await background(dest, models);
    expect(start).toHaveBeenCalledTimes(1);
    await second.command('start');
    expect(start).toHaveBeenCalledTimes(2);
    await second.command('remove');
    expect(remove).toHaveBeenCalledTimes(1);
    await background(dest, models);
    expect(start).toHaveBeenCalledTimes(2);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a network loss retries later unless the player pauses', async () => {
  const root = mkdtempSync(join(tmpdir(), 'background-'));
  jest.useFakeTimers();
  try {
    const start = jest.fn(async () => {});
    const service = await background(
      join(root, 'pack'),
      {
        start,
        remove: async () => {},
        notice: async () => '',
        status: () => ({
          phase: 'offline',
          remaining: 1,
          total: 1,
          installedBytes: 2,
          notices: false,
        }),
      },
      { jitter: () => 0 },
    );
    await jest.advanceTimersByTimeAsync(60000);
    expect(start).toHaveBeenCalledTimes(2);
    await service.command('stop');
    expect(await service.command('status')).toMatchObject({ phase: 'paused' });
    await jest.advanceTimersByTimeAsync(120000);
    expect(start).toHaveBeenCalledTimes(2);
  } finally {
    jest.useRealTimers();
    rmSync(root, { recursive: true, force: true });
  }
});

test('Remove aborts and frees space even when there is no room for a pause marker', async () => {
  const root = mkdtempSync(join(tmpdir(), 'full-'));
  const dest = join(root, 'pack');
  const calls: string[] = [];
  try {
    const service = await background(
      dest,
      {
        start: async (signal) =>
          new Promise((resolve) =>
            signal.addEventListener('abort', () => {
              calls.push('stop');
              resolve();
            }),
          ),
        remove: async () => {
          calls.push('remove');
        },
        notice: async () => '',
        status: () => ({
          phase: 'downloading',
          remaining: 1,
          total: 1,
          installedBytes: 2,
          notices: false,
        }),
      },
      {
        savePause: async () => {
          calls.push('marker');
          throw Object.assign(new Error('full'), { code: 'ENOSPC' });
        },
      },
    );
    await expect(service.command('remove')).rejects.toThrow();
    expect(calls).toEqual(['stop', 'remove', 'marker']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('a wake signal retries immediately, and checking files leaves a deliberate pause intact', async () => {
  const root = mkdtempSync(join(tmpdir(), 'background-'));
  try {
    const dest = join(root, 'pack');
    const start = jest.fn(async () => {});
    const models = {
      start,
      status: () => ({
        phase: 'offline' as const,
        remaining: 1,
        total: 1,
        installedBytes: 2,
        notices: false,
      }),
      notice: async () => '',
      remove: async () => {},
    };
    const service = await background(dest, models);
    await service.command('wake');
    expect(start).toHaveBeenCalledTimes(2);
    await service.command('stop');
    await service.command('verify');
    expect(start).toHaveBeenLastCalledWith(
      expect.any(AbortSignal),
      undefined,
      true,
      true,
    );
    await service.command('wake');
    await background(dest, models);
    expect(start).toHaveBeenCalledTimes(3);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('Pause aborts before recording intent, even while an active writer drains', async () => {
  const root = mkdtempSync(join(tmpdir(), 'pause-'));
  const calls: string[] = [];
  let finish: () => void = () => {};
  const active = new Promise<void>((resolve) => {
    finish = resolve;
  });
  try {
    const job = await background(
      join(root, 'pack'),
      {
        start: async (signal) => {
          signal.addEventListener('abort', () => calls.push('abort'));
          await active;
        },
        status: () => ({
          phase: 'downloading',
          remaining: 1,
          total: 1,
          installedBytes: 2,
          notices: false,
        }),
        remove: async () => {},
        notice: async () => '',
      },
      {
        savePause: async () => {
          calls.push('marker');
        },
      },
    );
    const stopped = job.command('stop');
    const early = calls.slice();
    finish();
    await stopped;
    expect(early).toEqual(['abort', 'marker']);
  } finally {
    finish();
    rmSync(root, { recursive: true, force: true });
  }
});

test.each(['offline', 'failed'] as const)(
  'cancelling a check restores retry after %s',
  async (phaseBefore) => {
    const root = mkdtempSync(join(tmpdir(), 'cancel-retry-'));
    try {
      let phase: 'checking' | 'offline' | 'failed' = phaseBefore;
      const start = jest.fn(
        async (signal: AbortSignal, _arrived: unknown, verify?: boolean) => {
          if (!verify) return;
          phase = 'checking';
          await new Promise<void>((resolve) =>
            signal.addEventListener('abort', () => resolve(), { once: true }),
          );
          phase = phaseBefore;
        },
      );
      const job = await background(join(root, 'pack'), {
        start,
        notice: async () => '',
        remove: async () => {},
        status: () => ({
          phase,
          retryable: phase === 'failed',
          notices: true,
          remaining: 10,
          total: 20,
          installedBytes: 30,
        }),
      });
      await job.command('verify');
      await job.command('cancel-check');
      expect(start).toHaveBeenCalledTimes(3);
      await job.command('stop');
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  },
);
