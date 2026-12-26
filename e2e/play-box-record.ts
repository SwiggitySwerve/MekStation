import Database from 'better-sqlite3';
import { resolve } from 'node:path';
const box = process.argv[2];
export interface IMatchEvent {
  id: string;
  type: string;
  turn: number;
  phase: string;
  actorId: string;
  payload: Record<string, unknown>;
}
export function events(name: string, id: string): IMatchEvent[] {
  const db = new Database(resolve(box, name, 'matches.db'), { readonly: true });
  try {
    return (
      db
        .prepare(
          'SELECT event_json FROM mp_match_events WHERE match_id=? ORDER BY sequence',
        )
        .pluck()
        .all(id) as string[]
    ).map((row) => JSON.parse(row));
  } finally {
    db.close();
  }
}

export function seats(id: string) {
  const db = new Database(resolve(box, 'host', 'matches.db'), {
    readonly: true,
  });
  try {
    const meta = db
      .prepare('SELECT meta_json FROM mp_matches WHERE match_id=?')
      .pluck()
      .get(id) as string;
    return JSON.parse(meta).seats;
  } finally {
    db.close();
  }
}

export function receipt(matchId: string, intentId: string) {
  const db = new Database(resolve(box, 'host', 'matches.db'), {
    readonly: true,
  });
  try {
    return db
      .prepare(
        'SELECT actor_id, event_count FROM mp_command_receipts WHERE match_id=? AND command_id=?',
      )
      .all(matchId, intentId);
  } finally {
    db.close();
  }
}
