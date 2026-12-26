/**
 * The record of a hosted match: what its first entry names, the digest of the
 * state after an entry, the text a signature covers, and how entries are
 * checked and two copies compared.
 *
 * The chain itself is `matchEventChainDigest`, the one checkpoints already
 * use. `DurableMatchStore.record.ts` stores all of it in the row of the event.
 */

import {
  createHash,
  createPublicKey,
  verify,
  type KeyObject,
} from 'node:crypto';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';
import type {
  IMatchRecordEntry,
  IMatchRecordHeader,
  IMatchRecordStretch,
  MatchRecordCheck,
  MatchRecordComparison,
} from '@/lib/multiplayer/server/matchRecordTypes';
import type { IGameState } from '@/types/gameplay/GameSessionInterfaces';

import {
  BUILD_VERSION,
  catalogFingerprint,
  rulesFingerprint,
} from '@/constants/appVersion';
import { canonicalizeJsonV1 } from '@/lib/events/journal/EventJournalCanonicalizer';
import { matchEventChainDigest } from '@/lib/multiplayer/server/history/matchStoreBranchSegmentReader';
import { sidesOfPlayer } from '@/lib/multiplayer/server/sideAssignments';
import { matchUnitOwners } from '@/lib/multiplayer/unitCommand';
import { toCanonicalJson } from '@/utils/events/hashUtils';
import { itemAt } from '@/utils/indexed';

function sha256(text: string): string {
  return createHash('sha256').update(text).digest('hex');
}

/** Names the build, the GM and the players as they stand in `meta`. */
export function describeMatchRecord(
  meta: IMatchMeta,
  startedAt: string,
): IMatchRecordHeader {
  const seated = (meta.seats ?? []).flatMap(({ kind, occupant }) =>
    kind === 'human' && occupant ? [occupant] : [],
  );
  const names = new Map([
    ...Object.entries(meta.coopMission?.playerNames ?? {}),
    ...seated.map(
      ({ playerId, displayName }) => [playerId, displayName] as const,
    ),
  ]);
  const playing = new Set([
    ...meta.sideAssignments.map(({ playerId }) => playerId),
    ...seated.map(({ playerId }) => playerId),
  ]);
  const bootstrap = meta.unitBootstrap ?? [];
  const owners = matchUnitOwners(
    meta,
    bootstrap.map(({ unitId, side }) => ({ id: unitId, side })),
  );
  return {
    formatVersion: 1,
    matchId: meta.matchId,
    startedAt,
    appVersion: BUILD_VERSION,
    rulesFingerprint: rulesFingerprint() ?? null,
    catalogFingerprint: catalogFingerprint() ?? null,
    gmPlayerId: meta.hostPlayerId,
    // One entry for each side of a player, and one for who holds none.
    players: Array.from(playing).flatMap((playerId) => {
      const displayName = names.get(playerId);
      const sides = sidesOfPlayer(meta.sideAssignments, playerId);
      return (sides.length > 0 ? sides : [undefined]).map((side) => {
        const unitIds = bootstrap.flatMap((unit) =>
          owners.get(unit.unitId) === playerId &&
          (sides.length < 2 || unit.side === side)
            ? [unit.unitId]
            : [],
        );
        return {
          playerId,
          ...(displayName === undefined ? {} : { displayName }),
          ...(side === undefined ? {} : { side }),
          ...(unitIds.length === 0 ? {} : { unitIds }),
        };
      });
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

/** What `verify` needs for the entry's own signature; throws on a bad key. */
function signatureCheck(
  entry: IMatchRecordEntry,
  headerDigest: string,
): [null, Buffer, KeyObject, Buffer] | null {
  if (!entry.signer || !entry.signature || !entry.digest) return null;
  return [
    null,
    matchEntrySigningBytes({
      headerDigest,
      sequence: entry.sequence,
      digest: entry.digest,
      stateDigest: entry.stateDigest,
    }),
    createPublicKey({
      key: Buffer.from(entry.signer, 'base64'),
      format: 'der',
      type: 'spki',
    }),
    Buffer.from(entry.signature, 'base64'),
  ];
}

function signatureFits(
  entry: IMatchRecordEntry,
  headerDigest: string,
): boolean {
  try {
    const check = signatureCheck(entry, headerDigest);
    return check !== null && verify(...check);
  } catch {
    // A signer or signature that is not even one.
    return false;
  }
}

/** The thread pool also reads files: this many hold it up for about 10 ms. */
const SIGNATURES_AT_ONCE = 200;

/** `signatureFits` on Node's thread pool, so other requests get their turn. */
function signatureFitsInPool(
  entry: IMatchRecordEntry,
  headerDigest: string,
): Promise<boolean> {
  return new Promise((resolve) => {
    try {
      const check = signatureCheck(entry, headerDigest);
      if (check === null) resolve(false);
      else verify(...check, (error, fits) => resolve(!error && fits));
    } catch {
      resolve(false);
    }
  });
}

/**
 * The first of `entries` that is missing, moved, changed or not signed by the
 * key it names, or null. They must run from the entry after `after` (null:
 * from the first) to `lastSequence`.
 */
export function findBrokenEntry(
  entries: readonly IMatchRecordEntry[],
  expected: {
    readonly headerDigest: string;
    readonly after: {
      readonly sequence: number;
      readonly digest: string;
    } | null;
    readonly lastSequence: number;
    /** Signatures up to this entry were checked before; the chain is not. */
    readonly signedThrough?: number;
  },
): Extract<MatchRecordCheck, { kind: 'broken' }> | null {
  const broken = (
    problem: Extract<MatchRecordCheck, { kind: 'broken' }>['problem'],
    sequence: number,
    detail: string,
  ) => ({
    kind: 'broken' as const,
    problem,
    sequence,
    message: `Entry ${sequence} ${detail}.`,
  });

  let previous = expected.after?.digest ?? null;
  let sequence = (expected.after?.sequence ?? -1) + 1;
  for (const entry of entries) {
    if (entry.sequence !== sequence)
      return entries.some((other) => other.sequence === sequence)
        ? broken('moved', sequence, 'is not in its place')
        : broken('missing', sequence, 'is missing');
    if (entry.event.sequence !== sequence)
      return broken(
        'moved',
        sequence,
        `holds what was written as entry ${entry.event.sequence}`,
      );
    if (sequence > expected.lastSequence || entry.digest === null)
      return broken('changed', sequence, 'was added outside the game');
    if (matchEventChainDigest(previous, entry.event) !== entry.digest)
      return broken('changed', sequence, 'was changed after it was written');
    previous = entry.digest;
    sequence += 1;
  }
  if (sequence <= expected.lastSequence)
    return broken('missing', sequence, 'is missing');

  // Every one, though the last covers the events before it: the state
  // digest of an entry is covered only by the entry's own signature.
  const forged = entries.find(
    (entry) =>
      entry.sequence > (expected.signedThrough ?? -1) &&
      !signatureFits(entry, expected.headerDigest),
  );
  return forged
    ? broken('signature', forged.sequence, 'does not fit its signature')
    : null;
}

/**
 * True when `findBrokenEntry` finds nothing wrong with a whole record. Every
 * signature is checked, on Node's thread pool.
 */
export async function isWholeRecordIntact(
  entries: readonly IMatchRecordEntry[],
  headerDigest: string,
  lastSequence: number,
): Promise<boolean> {
  const unsigned = {
    headerDigest,
    after: null,
    lastSequence,
    signedThrough: lastSequence,
  };
  if (findBrokenEntry(entries, unsigned) !== null) return false;
  for (let from = 0; from < entries.length; from += SIGNATURES_AT_ONCE) {
    const fits = await Promise.all(
      entries
        .slice(from, from + SIGNATURES_AT_ONCE)
        .map((entry) => signatureFitsInPool(entry, headerDigest)),
    );
    if (fits.includes(false)) return false;
  }
  return true;
}

/**
 * Compares two whole copies of a record, each from its first entry. A digest
 * stands for everything before it, so the first two that differ are where the
 * copies part. It trusts the digests: `findBrokenEntry` is what proves them.
 */
export function compareMatchRecords(
  mine: IMatchRecordStretch,
  theirs: IMatchRecordStretch,
): MatchRecordComparison {
  if (mine.headerDigest !== theirs.headerDigest)
    return { kind: 'other-record' };
  const shared = Math.min(mine.entries.length, theirs.entries.length);
  for (let at = 0; at < shared; at += 1) {
    if (itemAt(mine.entries, at).digest !== itemAt(theirs.entries, at).digest)
      return { kind: 'split', at };
  }
  if (mine.entries.length === theirs.entries.length) return { kind: 'same' };
  return {
    kind: mine.entries.length < theirs.entries.length ? 'behind' : 'ahead',
    from: shared,
  };
}
