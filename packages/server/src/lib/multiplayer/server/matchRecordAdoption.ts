/**
 * Entries and first entries that another device sent: the checks they pass
 * before a row is written, and the match row kept for a record unknown here.
 * All of it came over the network.
 */

import { z } from 'zod';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IMatchRecordEntry,
  IMatchRecordHeader,
  IMatchRecordRefusal,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type {
  IGameCreatedPayload,
  IGameState,
} from '@/types/gameplay/GameSessionInterfaces';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';
import { serializeEvent } from '@/utils/gameplay/gameEvents/serialization';
import {
  opensOnRectangle,
  SANDBOX_ONLY,
} from '@/utils/gameplay/rectangleDoors';

import type {
  IProvenEntryRow,
  MatchRecordBook,
} from './DurableMatchStore.record';

import { digestRecordedState, findBrokenEntry } from './matchRecord';
import { refused } from './matchRecordOpenness';

const text = z.string().max(256);
const id = text.min(1);

/**
 * Strict: the signatures cover every field of the header, so one this build
 * does not know is refused rather than dropped.
 */
const headerSchema = z.strictObject({
  formatVersion: z.literal(1),
  matchId: id,
  startedAt: id,
  appVersion: text,
  rulesFingerprint: text.nullable(),
  catalogFingerprint: text.nullable(),
  gmPlayerId: id,
  players: z
    .array(
      z.strictObject({
        playerId: id,
        displayName: text.exactOptional(),
        side: z.enum(GameSide).exactOptional(),
        unitIds: z.array(id).max(256).exactOptional(),
      }),
    )
    .max(32),
});

/** The header, or null for anything that is not one. */
export function readRecordHeader(header: unknown): IMatchRecordHeader | null {
  return headerSchema.safeParse(header).data ?? null;
}

/**
 * A finished match without an invite code, so that no restart starts a host
 * for it: another device leads this game.
 */
export function keptMatchMeta(
  header: IMatchRecordHeader,
  { config }: IGameCreatedPayload,
  now: string,
): IMatchMeta {
  return {
    matchId: header.matchId,
    hostPlayerId: header.gmPlayerId,
    // Someone on several sides is listed once for each.
    playerIds: Array.from(new Set(header.players.map((each) => each.playerId))),
    sideAssignments: header.players.flatMap(({ playerId, side }) =>
      side ? [{ playerId, side }] : [],
    ),
    status: 'completed',
    createdAt: header.startedAt,
    updatedAt: now,
    config: {
      mapRadius: config.mapRadius,
      turnLimit: config.turnLimit,
      optionalRules: config.optionalRules,
      ...(config.fogOfWar === undefined ? {} : { fogOfWar: config.fogOfWar }),
    },
  };
}

/** What is checked is what the row will hold, not the object that came in. */
export function asRows(
  entries: readonly IMatchRecordEntry[],
): readonly IProvenEntryRow[] | IMatchRecordRefusal {
  const rows: IProvenEntryRow[] = [];
  for (const entry of entries) {
    try {
      if (opensOnRectangle(entry.event))
        return refused('changed', entry.sequence, SANDBOX_ONLY);
      const eventJson = serializeEvent(entry.event, 'match-broadcast');
      rows.push({ ...entry, eventJson, event: JSON.parse(eventJson) });
    } catch {
      return refused(
        'changed',
        entry.sequence,
        `Entry ${entry.sequence} holds an event this build cannot read.`,
      );
    }
  }
  return rows;
}

/** Why `added` does not follow `after` as entries that `signer` wrote. */
export function proveArrived(
  added: readonly IProvenEntryRow[],
  expected: {
    readonly headerDigest: string;
    readonly after: {
      readonly sequence: number;
      readonly digest: string;
    } | null;
    readonly signer: string | null;
  },
): IMatchRecordRefusal | null {
  const broken = findBrokenEntry(added, {
    ...expected,
    lastSequence: (expected.after?.sequence ?? -1) + added.length,
  });
  if (broken) return refused(broken.problem, broken.sequence, broken.message);
  const foreign = added.find(({ signer }) => signer !== expected.signer);
  return foreign
    ? refused(
        'foreign-key',
        foreign.sequence,
        `Entry ${foreign.sequence} is signed by another device than the one that leads this record.`,
      )
    : null;
}

/** Plays `added` on `before`, and names the first other state than recorded. */
export function playOn(
  book: MatchRecordBook,
  matchId: string,
  before: IGameState | null | undefined,
  added: readonly IProvenEntryRow[],
): number | null {
  let state = before;
  let stateDiffersAt: number | null = null;
  for (const { event, sequence, stateDigest } of added) {
    if (state !== undefined) state = book.tryStateAfter(matchId, state, event);
    if (
      stateDigest !== null &&
      (state === undefined || digestRecordedState(state) !== stateDigest)
    )
      stateDiffersAt ??= sequence;
  }
  return stateDiffersAt;
}
