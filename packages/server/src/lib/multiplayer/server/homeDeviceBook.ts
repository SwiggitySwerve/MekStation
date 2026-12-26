/**
 * A remembered device may join this host's games. Each of its sessions still
 * belongs to one player of one match. A seat move changes the binding in the
 * same transaction as the session, without changing any signed match data.
 */
import type Database from 'better-sqlite3';

import { randomUUID } from 'node:crypto';

import type {
  HomeDeviceKind,
  IHomeDevice,
  IKeptGuest,
} from '@/lib/multiplayer/server/IMatchStore';

import {
  backupBeforeHomeDevices,
  type IHomeDeviceBackup,
} from './homeDeviceBackup';

interface IBinding {
  readonly matchId: string;
  readonly playerId: string;
  readonly sessionDigest: string;
}

interface IDeviceRow extends IHomeDevice {
  readonly proof: string;
  readonly sessions: string;
  readonly firstSeenAt: string;
  readonly lastSeenAt: string;
  readonly revokedAt: string | null;
}

function forHost({ deviceId, kind, displayName }: IHomeDevice): IHomeDevice {
  return { deviceId, kind, displayName };
}

const DEVICE_SCHEMA = `
  CREATE TABLE IF NOT EXISTS mp_home_devices (
    device_id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK(kind IN ('browser', 'mekstation')),
    proof TEXT NOT NULL,
    display_name TEXT NOT NULL,
    first_seen_at TEXT NOT NULL,
    last_seen_at TEXT NOT NULL,
    revoked_at TEXT,
    sessions TEXT NOT NULL CHECK(json_valid(sessions)),
    UNIQUE(kind, proof)
  )`;

/** The same binding and revocation rules for the dev book and SQLite. */
export abstract class HomeDeviceBook {
  private preparing?: Promise<void>;
  private pendingBackup?: IHomeDeviceBackup;
  private readonly memory = new Map<string, IDeviceRow>();

  constructor(private readonly storage?: Database.Database) {}

  abstract findPlayer(
    matchId: string,
    playerId: string,
  ): IKeptGuest | undefined;
  protected abstract writeGuest(
    matchId: string,
    guest: IKeptGuest,
    now: string,
  ): void;
  protected abstract clearSession(matchId: string, playerId: string): void;

  private hasTable(): boolean {
    return !!this.storage
      ?.prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='mp_home_devices'",
      )
      .get();
  }

  async prepareDevices(): Promise<void> {
    const db = this.storage;
    if (!db || this.hasTable()) return;
    this.preparing ??= backupBeforeHomeDevices(db, this.pendingBackup)
      .then((backup) => {
        this.pendingBackup = backup;
        db.exec(DEVICE_SCHEMA);
        this.pendingBackup = undefined;
      })
      .finally(() => {
        this.preparing = undefined;
      });
    await this.preparing;
  }

  private active(): IDeviceRow[] {
    if (!this.storage)
      return [...this.memory.values()].filter((row) => !row.revokedAt);
    if (!this.hasTable()) return [];
    return this.storage
      .prepare(
        `SELECT device_id AS deviceId, kind, proof, display_name AS displayName,
              first_seen_at AS firstSeenAt, last_seen_at AS lastSeenAt,
              revoked_at AS revokedAt, sessions
         FROM mp_home_devices WHERE revoked_at IS NULL ORDER BY rowid`,
      )
      .all() as IDeviceRow[];
  }

  private save(row: IDeviceRow): void {
    if (!this.storage) {
      this.memory.set(JSON.stringify([row.kind, row.proof]), row);
      return;
    }
    this.storage
      .prepare(
        `INSERT INTO mp_home_devices
         (device_id, kind, proof, display_name, first_seen_at, last_seen_at, revoked_at, sessions)
       VALUES (@deviceId, @kind, @proof, @displayName, @firstSeenAt, @lastSeenAt, @revokedAt, @sessions)
       ON CONFLICT(kind, proof) DO UPDATE SET
         device_id = excluded.device_id, display_name = excluded.display_name,
         first_seen_at = excluded.first_seen_at, last_seen_at = excluded.last_seen_at,
         revoked_at = excluded.revoked_at, sessions = excluded.sessions`,
      )
      .run(row);
  }

  private atomic<T>(run: () => T): T {
    return this.storage ? this.storage.transaction(run).immediate() : run();
  }

  devices(): readonly IHomeDevice[] {
    // Reapproval reuses the old row, but starts a new approval period.
    return this.active()
      .sort((a, b) => a.firstSeenAt.localeCompare(b.firstSeenAt))
      .map(forHost);
  }

  device(kind: HomeDeviceKind, proof: string): IHomeDevice | undefined {
    const row = this.active().find((d) => d.kind === kind && d.proof === proof);
    return row && forHost(row);
  }

  private isCurrent({ matchId, playerId, sessionDigest }: IBinding): boolean {
    return (
      !!sessionDigest &&
      this.findPlayer(matchId, playerId)?.sessionDigest === sessionDigest
    );
  }

  ownsSession(matchId: string, playerId: string, deviceId: string): boolean {
    const row = this.active().find((device) => device.deviceId === deviceId);
    return (
      !!row &&
      (JSON.parse(row.sessions) as IBinding[]).some(
        (link) =>
          link.matchId === matchId &&
          link.playerId === playerId &&
          this.isCurrent(link),
      )
    );
  }

  allow(kind: HomeDeviceKind, proof: string, displayName: string): IHomeDevice {
    return this.atomic(() => {
      const known = this.active().find(
        (d) => d.kind === kind && d.proof === proof,
      );
      const now = new Date().toISOString();
      const row: IDeviceRow = {
        deviceId: known?.deviceId ?? randomUUID(),
        kind,
        proof,
        displayName,
        firstSeenAt: known?.firstSeenAt ?? now,
        lastSeenAt: now,
        revokedAt: null,
        sessions: known?.sessions ?? '[]',
      };
      this.save(row);
      return forHost(row);
    });
  }

  keep(matchId: string, guest: IKeptGuest, deviceId?: string): string {
    return this.atomic(() => {
      const active = this.active();
      if (
        deviceId !== undefined &&
        !active.some((d) => d.deviceId === deviceId)
      ) {
        throw new Error('This device is no longer allowed.');
      }
      const { playerId, sessionDigest } = guest;
      const previous = this.findPlayer(matchId, playerId);
      const now = new Date().toISOString();
      for (const row of active) {
        const links = JSON.parse(row.sessions) as IBinding[];
        const old = links.find(
          (s) => s.matchId === matchId && s.playerId === playerId,
        );
        // A code rotation keeps the binding. Moving to another device removes it.
        const bind =
          deviceId !== undefined
            ? row.deviceId === deviceId
            : !!old && old.sessionDigest === previous?.sessionDigest;
        if (!old && !bind) continue;
        const next = links.filter((s) => s !== old);
        if (bind) next.push({ matchId, playerId, sessionDigest });
        this.save({
          ...row,
          sessions: JSON.stringify(next),
          lastSeenAt: bind ? now : row.lastSeenAt,
        });
      }
      this.writeGuest(matchId, guest, now);
      return now;
    });
  }

  forget(deviceId: string): readonly { matchId: string; playerId: string }[] {
    return this.atomic(() => {
      const row = this.active().find((d) => d.deviceId === deviceId);
      if (!row) return [];
      const ended: { matchId: string; playerId: string }[] = [];
      for (const link of JSON.parse(row.sessions) as IBinding[]) {
        if (!this.isCurrent(link)) continue;
        const { matchId, playerId } = link;
        this.clearSession(matchId, playerId);
        ended.push({ matchId, playerId });
      }
      this.save({
        ...row,
        revokedAt: new Date().toISOString(),
        sessions: '[]',
      });
      return ended;
    });
  }
}
