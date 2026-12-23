/**
 * Immutable producer-rules metadata, independent of schema/projector versions.
 * @spec openspec/changes/version-battle-turn-sequence/specs/replay-library/spec.md
 * Absent/1 and 2 keep their historical descriptions. Producer 3 records
 * the active battle choices and uses bounded deployment placements.
 * Producer 4 adds the chosen first side, alternating activations, early
 * melee and simultaneous shooting for new live battles.
 * @spec openspec/changes/activate-replay-fidelity-writer/specs/game-state-management/spec.md
 */
import { GameEventType } from './GameSessionCoreTypes';

export const CURRENT_REPLAY_FIDELITY_VERSION = 4;
export const LEGACY_REPLAY_FIDELITY_VERSION = 1;
export const REPLAY_FIDELITY_READER_MAX_VERSION =
  CURRENT_REPLAY_FIDELITY_VERSION;

/** The release description is immutable, including its two rule names. */
export const RECORDED_BATTLE_RELEASE = Object.freeze({
  writer: 3,
  rules: Object.freeze({
    recordedHouseRules: Object.freeze({
      introducedIn: 3,
      definition:
        'Require a complete, pinned houseRules block and seed in GameCreated. Resolve using the recorded values.',
    }),
    campaignDeployment: Object.freeze({
      introducedIn: 3,
      definition:
        'Use recorded campaign condition and place off-board starting units on the nearest free hex in their deployment half.',
    }),
  }),
} as const);
// Live launchers opt in. Historical continuations, simulations and tools
// that use the six-phase rules continue to write their original release.
export const LIVE_TURN_RELEASE = Object.freeze({
  writer: CURRENT_REPLAY_FIDELITY_VERSION,
  rules: Object.freeze({
    ...RECORDED_BATTLE_RELEASE.rules,
    sequencedTurns: Object.freeze({
      introducedIn: 4,
      definition:
        'Choose first side after initiative, alternate declarations, resolve early physical actions before simultaneous shooting and exclude early attackers from regular melee.',
    }),
  }),
} as const);
export type ReplayFidelityVersion =
  | 1
  | 2
  | typeof RECORDED_BATTLE_RELEASE.writer
  | typeof LIVE_TURN_RELEASE.writer;

export const REPLAY_FIDELITY_RELOAD_REASON =
  'reload-required: Reload this tab to open this match.';

export class ReplayFidelityVersionError extends Error {
  override readonly name = 'ReplayFidelityVersionError';

  constructor(
    readonly code:
      | 'invalid-fidelity-version'
      | 'reload-required'
      | 'invalid-battle-opening',
  ) {
    super(
      code === 'reload-required'
        ? REPLAY_FIDELITY_RELOAD_REASON
        : code === 'invalid-battle-opening'
          ? 'Invalid recorded battle opening.'
          : 'Invalid replay producer-rules version',
    );
  }
}

export function validateReplayFidelityVersion(
  value: unknown,
  readerMaximum = REPLAY_FIDELITY_READER_MAX_VERSION,
): number {
  if (
    typeof value !== 'number' ||
    !Number.isSafeInteger(value) ||
    value < LEGACY_REPLAY_FIDELITY_VERSION
  )
    throw new ReplayFidelityVersionError('invalid-fidelity-version');
  if (
    !Number.isSafeInteger(readerMaximum) ||
    readerMaximum < LEGACY_REPLAY_FIDELITY_VERSION
  )
    throw new ReplayFidelityVersionError('invalid-fidelity-version');
  if (value > readerMaximum)
    throw new ReplayFidelityVersionError('reload-required');
  return value;
}

/** Read only: never backfill, mutate, upcast or admit an unvalidated source. */
export function readReplayFidelityVersion(
  payload: unknown,
  readerMaximum = REPLAY_FIDELITY_READER_MAX_VERSION,
): number {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload))
    throw new ReplayFidelityVersionError('invalid-fidelity-version');
  const value = Object.hasOwn(payload, 'replayFidelityVersion')
    ? Reflect.get(payload, 'replayFidelityVersion')
    : LEGACY_REPLAY_FIDELITY_VERSION;
  return validateReplayFidelityVersion(value, readerMaximum);
}

/** Check every GameCreated in a log; a log with none reads as version 1. */
export function readLogReplayFidelityVersion(
  events: readonly unknown[],
  readerMaximum = REPLAY_FIDELITY_READER_MAX_VERSION,
): number {
  let version: number | undefined;
  for (const event of events) {
    if (
      typeof event === 'object' &&
      event !== null &&
      Reflect.get(event, 'type') === GameEventType.GameCreated
    ) {
      const read = readReplayFidelityVersion(
        Reflect.get(event, 'payload'),
        readerMaximum,
      );
      version ??= read;
    }
  }
  return version ?? LEGACY_REPLAY_FIDELITY_VERSION;
}

/**
 * HTTP twin of `SessionJoin.replayFidelityReaderMaxVersion`: a stored-log
 * GET names the highest version its build can fold. Old pages send none.
 */
export const REPLAY_FIDELITY_READER_MAX_PARAM = 'replayFidelityReaderMax';
export const REPLAY_FIDELITY_READER_MAX_QUERY = `${REPLAY_FIDELITY_READER_MAX_PARAM}=${REPLAY_FIDELITY_READER_MAX_VERSION}`;

/** Absent or invalid means 1, as for an absent SessionJoin capability. */
export function parseReplayFidelityReaderMax(value: unknown): number {
  const parsed =
    typeof value === 'string' && /^[1-9][0-9]*$/.test(value)
      ? Number(value)
      : Number.NaN;
  return Number.isSafeInteger(parsed) ? parsed : LEGACY_REPLAY_FIDELITY_VERSION;
}

/**
 * True when any GameCreated is stamped above the requester's maximum,
 * whatever malformed stamps come before or after it. A log whose only
 * problem is a malformed stamp is not this gate's refusal: the route serves
 * it as it always has, and the requester's own reader refuses it.
 */
export function isReplayLogAboveReaderMax(
  log: unknown,
  readerMaximum: number,
): boolean {
  if (!Array.isArray(log)) return false;
  return log.some((event) => {
    try {
      readLogReplayFidelityVersion([event], readerMaximum);
      return false;
    } catch (error) {
      if (!(error instanceof ReplayFidelityVersionError)) throw error;
      return error.code === 'reload-required';
    }
  });
}

export function isReplayFidelityReloadRequired(error: {
  readonly reason?: string;
}): boolean {
  return error.reason?.startsWith('reload-required:') === true;
}

export interface IReplayFidelityRule {
  readonly introducedIn: number;
  /** Immutable description of the introduced semantics. */
  readonly definition: string;
}
export interface IReplayFidelityRelease {
  readonly writer: number;
  readonly rules: Readonly<Record<string, IReplayFidelityRule>>;
}

/** Append named introductions when their semantic PR raises the writer. */
export const REPLAY_FIDELITY_RULES: Readonly<
  Record<string, IReplayFidelityRule>
> = LIVE_TURN_RELEASE.rules;
export const REPLAY_FIDELITY_RELEASES: readonly IReplayFidelityRelease[] =
  Object.freeze([
    Object.freeze({ writer: 1, rules: Object.freeze({}) }),
    Object.freeze({ writer: 2, rules: Object.freeze({}) }),
    RECORDED_BATTLE_RELEASE,
    LIVE_TURN_RELEASE,
  ]);

/** Consumers use the named registry entry instead of ad-hoc numeric guards. */
export function isReplayFidelityRuleEnabled(
  version: number,
  rule: IReplayFidelityRule,
): boolean {
  assertSemanticRule(rule);
  return version >= rule.introducedIn;
}

/** Compare against frozen published-release fixtures and behavior witnesses. */
export function assertReplayFidelityRuleRelease(
  previous: IReplayFidelityRelease,
  next: IReplayFidelityRelease,
): void {
  if (
    !Number.isSafeInteger(previous.writer) ||
    previous.writer < 1 ||
    !Number.isSafeInteger(next.writer) ||
    next.writer < previous.writer ||
    next.writer > previous.writer + 1
  )
    throw new Error('Replay release must retain or increment the writer once');
  for (const release of [previous, next]) {
    for (const rule of Object.values(release.rules)) {
      assertSemanticRule(rule);
      if (rule.introducedIn > release.writer)
        throw new Error('Replay rule precedes its producer release');
    }
  }
  let introduced = false;
  for (const [name, rule] of Object.entries(previous.rules)) {
    const retained = next.rules[name];
    if (
      !retained ||
      retained.introducedIn !== rule.introducedIn ||
      retained.definition !== rule.definition
    )
      throw new Error(`Published replay rule changed: ${name}`);
  }
  for (const [name, rule] of Object.entries(next.rules)) {
    if (Object.hasOwn(previous.rules, name)) continue;
    introduced = true;
    if (
      rule.introducedIn !== previous.writer + 1 ||
      rule.introducedIn !== next.writer
    )
      throw new Error(`Replay rule reuses a published version: ${name}`);
  }
  if (introduced && next.writer !== previous.writer + 1)
    throw new Error(
      'A semantic release must increment the writer exactly once',
    );
}

/** Published versions 1 and 2 are permanently rule-free. */
function assertSemanticRule(rule: IReplayFidelityRule): void {
  if (
    !Number.isSafeInteger(rule.introducedIn) ||
    rule.introducedIn <= 2 ||
    rule.definition.trim().length === 0
  )
    throw new Error(
      'Replay rules require a semantic release at version 3 or later',
    );
}
