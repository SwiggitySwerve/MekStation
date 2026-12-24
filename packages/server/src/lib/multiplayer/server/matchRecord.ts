/**
 * The record of a hosted match: what its first entry names, the digest of the
 * state after an entry and the text a signature covers.
 *
 * The chain itself is `matchEventChainDigest`, the one checkpoints already
 * use. `DurableMatchStore.record.ts` stores all of it in the row of the event.
 */

import { createHash } from 'node:crypto';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type { IMatchRecordHeader } from '@/lib/multiplayer/server/matchRecordTypes';
import type { IGameState } from '@/types/gameplay/GameSessionInterfaces';

import {
  BUILD_VERSION,
  catalogFingerprint,
  rulesFingerprint,
} from '@/constants/appVersion';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { sideOfPlayer } from '@/lib/multiplayer/server/sideAssignments';
import { toCanonicalJson } from '@/utils/events/hashUtils';

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Names the build, the GM and the players as they stand in `meta`. */
export function describeMatchRecord(
  meta: IMatchMeta,
  startedAt: string,
): IMatchRecordHeader {
  const names = new Map(
    (meta.seats ?? []).flatMap(({ kind, occupant }) =>
      kind === 'human' && occupant
        ? [[occupant.playerId, occupant.displayName] as const]
        : [],
    ),
  );
  const playing = new Set([
    ...meta.sideAssignments.map(({ playerId }) => playerId),
    ...Array.from(names.keys()),
  ]);
  return {
    formatVersion: 1,
    matchId: meta.matchId,
    startedAt,
    appVersion: BUILD_VERSION,
    rulesFingerprint: rulesFingerprint() ?? null,
    catalogFingerprint: catalogFingerprint() ?? null,
    gmPlayerId: meta.hostPlayerId,
    players: Array.from(playing).map((playerId) => {
      const displayName = names.get(playerId);
      const side = sideOfPlayer(meta.sideAssignments, playerId);
      const unitIds = (meta.unitBootstrap ?? []).flatMap((unit) =>
        unit.ownerPlayerId === playerId ? [unit.unitId] : [],
      );
      return {
        playerId,
        ...(displayName === undefined ? {} : { displayName }),
        ...(side === undefined ? {} : { side }),
        ...(unitIds.length === 0 ? {} : { unitIds }),
      };
    }),
  };
}

export function matchRecordHeaderDigest(header: IMatchRecordHeader): string {
  return sha256(canonicalizeJsonV1(header));
}

/** States share the units an event left alone, so each is digested once. */
const unitDigests = new WeakMap<object, string>();

/**
 * Digest of the state after an entry, over the fields
 * `digestCommandPostState` covers. That one reads every unit again on each
 * call, about 5 ms for 24 units; this one reads only the units that changed.
 *
 * The state is the GM's: it holds a sealed choice before it is revealed, so
 * the digest must not be handed to a player while one is pending.
 */
export function digestRecordedState(state: IGameState): string {
  const units: Record<string, string> = {};
  for (const [unitId, unit] of Object.entries(state.units)) {
    let digest = unitDigests.get(unit);
    if (digest === undefined) {
      digest = sha256(toCanonicalJson(unit));
      unitDigests.set(unit, digest);
    }
    units[unitId] = digest;
  }
  return sha256(
    toCanonicalJson({
      status: state.status,
      turn: state.turn,
      phase: state.phase,
      activationIndex: state.activationIndex,
      initiativeWinner: state.initiativeWinner ?? null,
      firstMover: state.firstMover ?? null,
      units,
    }),
  );
}

/** The bytes a signature covers: the first entry's names and this entry. */
export function matchEntrySigningBytes(entry: {
  readonly headerDigest: string;
  readonly sequence: number;
  readonly digest: string;
  readonly stateDigest: string | null;
}): Buffer {
  return Buffer.from(
    [
      'mekstation-match-entry-v1',
      entry.headerDigest,
      entry.sequence,
      entry.digest,
      entry.stateDigest ?? '-',
    ].join('\n'),
  );
}
