/** Version and persisted-state contract for staged completion. */
import { z } from 'zod';

/** The rules a newly signed contract gets. Never above the reader level. */
export const CURRENT_LIFECYCLE_RULES_WRITER = 3;
export const MAX_SUPPORTED_LIFECYCLE_RULES_VERSION = 3;

/** Append-only: never attach a new rule to an already-written version. */
export const CONTRACT_LIFECYCLE_RULES = Object.freeze({
  stagedCompletion: Object.freeze({ introducedIn: 2 }),
  installments: Object.freeze({ introducedIn: 2 }),
  monthlyMorale: Object.freeze({ introducedIn: 2 }),
  startsOnArrival: Object.freeze({ introducedIn: 3 }),
});

export type ContractLifecyclePolicy =
  | { readonly kind: 'legacy'; readonly version: 1 }
  | { readonly kind: 'staged'; readonly version: 2 | 3 }
  | { readonly kind: 'unsupported'; readonly version: unknown };

export function getContractLifecyclePolicy(
  version: unknown,
): ContractLifecyclePolicy {
  if (version === undefined || version === 1)
    return { kind: 'legacy', version: 1 };
  if (version === 2 || version === 3) return { kind: 'staged', version };
  return { kind: 'unsupported', version };
}

// ---------------------------------------------------------------------------
// Reader floor (S1b). The reader level is what a build's PROCESSORS implement,
// not what its validator can parse. Raise it only with the processors.
// Invariant: WRITER <= READER <= MAX_SUPPORTED.
// ---------------------------------------------------------------------------

/** Request header a client sends: the highest rules level its processors implement. */
export const LIFECYCLE_RULES_REQUEST_HEADER = 'X-MekStation-Lifecycle-Rules';
export const LIFECYCLE_RULES_READER_MAX = 3;
/** The level every client shipped before S1b reads, and which never changes. */
export const SHIPPED_LIFECYCLE_READER = 1;

const READER_HEADER_PATTERN = /^[1-9][0-9]{0,5}$/;

/**
 * The reader level a request header declares. Absent, malformed or repeated
 * (Node joins repeats with ", ") is level 1, never an error: the least capable
 * reading is the safe one, and `declared` is false because such a caller is
 * not known to display what it cannot read.
 */
export function readLifecycleReaderHeader(raw: unknown): {
  readonly level: number;
  readonly declared: boolean;
} {
  if (typeof raw === 'string' && READER_HEADER_PATTERN.test(raw)) {
    return { level: Number(raw), declared: true };
  }
  return { level: SHIPPED_LIFECYCLE_READER, declared: false };
}

/**
 * The reader level needed to process a stored version: absent or 1 is 1, any
 * other positive safe integer is itself, anything else is `null` (unreadable
 * by every reader).
 */
export function requiredLifecycleReaderVersion(
  version: unknown,
): number | null {
  if (version === undefined || version === 1) return SHIPPED_LIFECYCLE_READER;
  return typeof version === 'number' &&
    Number.isSafeInteger(version) &&
    version > 0
    ? version
    : null;
}

/** Whether a required rules level is above what this build's processors implement. */
function exceedsReaderLevel(required: number): boolean {
  return required > LIFECYCLE_RULES_READER_MAX;
}

export type ContractInertReason = 'newer-rules' | 'unreadable';

/**
 * Why this build must carry a contract without acting on it, or `null`.
 * The ONE predicate every reader asks (S1b answer 2); judged against the
 * reader level, never the validator's maximum.
 */
export function contractInertReason(contract: {
  readonly lifecycleRulesVersion?: unknown;
}): ContractInertReason | null {
  const required = requiredLifecycleReaderVersion(
    contract.lifecycleRulesVersion,
  );
  if (required === null) return 'unreadable';
  return exceedsReaderLevel(required) ? 'newer-rules' : null;
}

export function isContractInert(contract: {
  readonly lifecycleRulesVersion?: unknown;
}): boolean {
  return contractInertReason(contract) !== null;
}

export function hasContractLifecycleRule(
  contract: { readonly lifecycleRulesVersion?: unknown },
  rule: keyof typeof CONTRACT_LIFECYCLE_RULES,
): boolean {
  const policy = getContractLifecyclePolicy(contract.lifecycleRulesVersion);
  return (
    policy.kind !== 'unsupported' &&
    policy.version >= CONTRACT_LIFECYCLE_RULES[rule].introducedIn
  );
}

/**
 * Whether the contract's time runs on `date`. One signed under the arrival
 * rule waits for its start date; any earlier contract ran from the day it was
 * signed.
 */
export function hasContractStarted(
  contract: {
    readonly lifecycleRulesVersion?: unknown;
    readonly startDate?: string;
  },
  date: Date,
): boolean {
  return (
    !hasContractLifecycleRule(contract, 'startsOnArrival') ||
    !contract.startDate ||
    new Date(contract.startDate) <= date
  );
}

const unsignedInteger = z
  .number()
  .int()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER);
const campaignDate = z
  .string()
  .date()
  .or(z.string().datetime({ offset: true }));
const scenarioResult = z
  .object({
    matchId: z.string().min(1),
    appliedOn: campaignDate,
    result: z.enum(['victory', 'defeat', 'draw', 'unscored']),
  })
  .strict()
  .readonly();

const lifecycleState = z
  .object({
    termDays: unsignedInteger.positive(),
    results: z.array(scenarioResult).readonly(),
    /** A routed garrison enemy may return after this day. */
    routedUntil: campaignDate.optional(),
    installments: z
      .object({ paidThrough: unsignedInteger, creditedCents: unsignedInteger })
      .strict()
      .readonly(),
    settlement: z
      .object({
        verdict: z.enum(['SUCCESS', 'PARTIAL', 'FAILED', 'BREACH']),
        settledOn: campaignDate,
        paidCents: unsignedInteger,
        txId: z.string().min(1),
      })
      .strict()
      .readonly()
      .optional(),
  })
  .strict()
  .refine(
    (state) =>
      new Set(state.results.map((result) => result.matchId)).size ===
      state.results.length,
    'Duplicate lifecycle matchId',
  )
  .readonly();

export type IContractScenarioResult = z.infer<typeof scenarioResult>;
export type IContractLifecycleState = z.infer<typeof lifecycleState>;

/** Validate without normalizing or adding keys to the stored record. */
export function validateContractLifecycleState(
  value: unknown,
): asserts value is IContractLifecycleState {
  const parsed = lifecycleState.safeParse(value);
  if (!parsed.success)
    throw new Error(`Invalid contract lifecycle: ${parsed.error.message}`);
}
