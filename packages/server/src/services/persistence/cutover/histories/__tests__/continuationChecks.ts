import Database from 'better-sqlite3';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

import type { IGameEvent } from '@/types/gameplay';

/** A match's stored events in order, read from the match database file. */
export function readMatchEvents(
  matchPath: string,
  matchId: string,
): IGameEvent[] {
  const db = new Database(matchPath, { readonly: true, fileMustExist: true });
  try {
    return (
      db
        .prepare(
          'SELECT event_json FROM mp_match_events WHERE match_id = ? ORDER BY sequence',
        )
        .all(matchId) as { event_json: string }[]
    ).map((row) => JSON.parse(row.event_json) as IGameEvent);
  } finally {
    db.close();
  }
}

/** Makes every HTTP request in the calling test file fail, and returns the spy. */
export function refuseFetch(): jest.Mock {
  let realFetch: typeof globalThis.fetch | undefined;
  const fetchSpy = jest.fn(async () => {
    throw new Error('Verification never fetches');
  });
  beforeEach(() => {
    fetchSpy.mockClear();
    realFetch = globalThis.fetch;
    globalThis.fetch = fetchSpy as unknown as typeof fetch;
  });
  afterEach(() => {
    globalThis.fetch = realFetch as typeof fetch;
  });
  return fetchSpy;
}

export const fileSha = (file: string) =>
  createHash('sha256').update(readFileSync(file)).digest('hex');
