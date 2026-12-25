/**
 * How the browser stores the event log of a battle result that waits for
 * review. The log is nearly all of such a result, and a browser stores about
 * five million characters in all, so it is stored packed: a text in place of
 * the list. Only the stored copy looks like that. In memory, on the server, for
 * another player and in an export file the log is the plain list.
 *
 * - A log is stored packed only when that text, read back, is the same log.
 * - A result that is stored with its plain log keeps it.
 * - A packed log that cannot be read is never taken for an empty one: the
 *   result says so (`unreadableLog`) and is not counted (`planBattleOutcome`).
 *   The server's copy takes its place where it can be read, and is never
 *   replaced by it (`withReadableLogs`).
 */
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';

import {
  holdsPackedText,
  isPackedText,
  packText,
  unpackText,
} from '@/utils/textPacking';

type Outcomes = readonly ICombatOutcome[];
type Log = ICombatOutcome['report']['log'];

/** The log as it is stored: older copies may lack the report too. */
const storedLog = (outcome: ICombatOutcome): unknown => outcome.report?.log;

const withLog = (outcome: ICombatOutcome, log: unknown): ICombatOutcome => ({
  ...outcome,
  report: { ...outcome.report, log: log as Log },
});

/** The packed text that reads back as `log`, or null. `known` is tried first. */
function packLog(log: Log, known?: string): string | null {
  const text = JSON.stringify(log);
  if (known !== undefined && unpackText(known) === text) return known;
  const packed = packText(text);
  return packed.length < text.length && unpackText(packed) === text
    ? packed
    : null;
}

function readLog(packed: string): Log | null {
  try {
    const log: unknown = JSON.parse(unpackText(packed) ?? 'null');
    return Array.isArray(log) ? log : null;
  } catch {
    return null;
  }
}

/** The results with every log as a list again. The same array if all were. */
export function unpackWaitingLogs<T extends Outcomes | undefined>(
  outcomes: T,
): T | Outcomes {
  if (!outcomes?.some((outcome) => isPackedText(storedLog(outcome))))
    return outcomes;
  return outcomes.map((outcome) => {
    const packed = storedLog(outcome);
    if (!isPackedText(packed)) return outcome;
    const log = readLog(packed);
    return log
      ? withLog(outcome, log)
      : { ...withLog(outcome, []), unreadableLog: packed };
  });
}

/**
 * The results with every log as a list, where one that cannot be read gives
 * way to the same battle's result in `other`, if that one can be read. The
 * same array if nothing changed.
 */
export function withReadableLogs<T extends Outcomes | undefined>(
  outcomes: T,
  other: Outcomes | undefined,
): T | Outcomes {
  const own = unpackWaitingLogs(outcomes);
  if (!own?.some(({ unreadableLog }) => unreadableLog !== undefined))
    return own;
  const readable = new Map(
    unpackWaitingLogs(other)
      ?.filter(({ unreadableLog }) => unreadableLog === undefined)
      .map((outcome) => [outcome.matchId, outcome]),
  );
  return own.map((outcome) =>
    outcome.unreadableLog === undefined
      ? outcome
      : (readable.get(outcome.matchId) ?? outcome),
  );
}

export interface IWaitingLogPacker {
  /** Note how the stored copy the page starts from holds its results. */
  readonly noteStored: (outcomes: Outcomes | undefined) => void;
  /** The results as they are stored. */
  readonly pack: (outcomes: Outcomes) => Outcomes;
}

/** For one store. It keeps each packed log for as long as its result waits. */
export function createWaitingLogPacker(): IWaitingLogPacker {
  let storedPlain: ReadonlySet<string> = new Set();
  let known: ReadonlyMap<
    string,
    { readonly log?: Log; readonly packed: string | null }
  > = new Map();
  return {
    noteStored: (outcomes = []) => {
      const packed = new Map<string, { readonly packed: string }>();
      const plain = new Set<string>();
      for (const outcome of outcomes) {
        const log = storedLog(outcome);
        if (isPackedText(log)) packed.set(outcome.matchId, { packed: log });
        else plain.add(outcome.matchId);
      }
      known = packed;
      storedPlain = plain;
    },
    pack: (outcomes) => {
      const kept = new Map<string, { log?: Log; packed: string | null }>();
      const stored = outcomes.map((outcome) => {
        const { unreadableLog, ...readable } = outcome;
        if (unreadableLog !== undefined)
          return withLog(readable, unreadableLog);
        const { matchId } = outcome;
        const log = outcome.report?.log;
        if (!log?.length || storedPlain.has(matchId)) return outcome;
        const last = known.get(matchId);
        const packed =
          last?.log === log
            ? last.packed
            : packLog(log, last?.packed ?? undefined);
        kept.set(matchId, { log, packed });
        return packed === null ? outcome : withLog(outcome, packed);
      });
      known = kept;
      return stored;
    },
  };
}

/** A stored text with `change` made to the waiting results of its campaign. */
function changeStored(
  text: string,
  change: (outcome: ICombatOutcome) => ICombatOutcome,
): string {
  let stored: Record<string, unknown> | null;
  try {
    stored = JSON.parse(text) as Record<string, unknown> | null;
  } catch {
    return text;
  }
  if (typeof stored !== 'object' || stored === null) return text;
  // A copy put aside, or a lifecycle slot, holds the stored text of a campaign.
  for (const inner of ['campaign', 'value']) {
    const copy = stored[inner];
    if (typeof copy === 'string') stored[inner] = changeStored(copy, change);
  }
  const { campaign } = (stored.state ?? {}) as {
    campaign?: { pendingBattleOutcomes?: Outcomes } | null;
  };
  if (Array.isArray(campaign?.pendingBattleOutcomes))
    campaign.pendingBattleOutcomes = campaign.pendingBattleOutcomes.map(change);
  return JSON.stringify(stored);
}

/** What the browser stores under a key, with plain logs, for an export file. */
export function withPlainLogs(text: string): string {
  if (!holdsPackedText(text)) return text;
  return changeStored(text, (outcome) => {
    const packed = storedLog(outcome);
    const log = isPackedText(packed) ? readLog(packed) : null;
    // One that cannot be read goes out as it is.
    return log ? withLog(outcome, log) : outcome;
  });
}

/** What an export file holds under a key, with packed logs. */
export function withPackedLogs(text: string): string {
  if (!text.includes('pendingBattleOutcomes')) return text;
  return changeStored(text, (outcome) => {
    const log = storedLog(outcome);
    const packed = Array.isArray(log) ? packLog(log) : null;
    return packed === null ? outcome : withLog(outcome, packed);
  });
}
