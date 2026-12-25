/**
 * Server-internal private-record contract (authority-audit PR 5, design D4).
 *
 * Separate storage class from action_audit: this module holds GM-private
 * payload, retention state, and a payload-free access log. Player-safe
 * rows may keep only the opaque ref. Live lookup/export/retention wiring
 * is owned by later PRs; nothing here is attached to a socket or command
 * path.
 *
 * Lookups, private export, erase, and redact MUST recheck through
 * authorizeHumanAction kind 'private-audit' and then require role gm.
 * No exported function returns payload without that gate pass.
 */

import type { AuthorizedViewerResolver } from '@/lib/multiplayer/server/authorization/AuthorizedViewer';

const PRIVATE_RECORD_KINDS = [
  'gm-reason',
  'gm-draft',
  'hidden-impact',
  'rejection-detail',
] as const;
export type PrivateRecordKind = (typeof PRIVATE_RECORD_KINDS)[number];

const PRIVATE_PAYLOAD_STATES = ['present', 'erased', 'redacted'] as const;
export type PrivatePayloadState = (typeof PRIVATE_PAYLOAD_STATES)[number];

const PRIVATE_RETENTION_CLASSES = [
  'session',
  'campaign',
  'audit-hold',
] as const;
export type PrivateRetentionClass = (typeof PRIVATE_RETENTION_CLASSES)[number];

const PRIVATE_RETENTION_POLICIES = ['keep', 'erase-on-expiry'] as const;
export type PrivateRetentionPolicy =
  (typeof PRIVATE_RETENTION_POLICIES)[number];

const PRIVATE_ACCESS_PURPOSES = [
  'write',
  'lookup',
  'export-attempt',
  'retention-action',
  'erasure',
  'redaction',
] as const;
export type PrivateAccessPurpose = (typeof PRIVATE_ACCESS_PURPOSES)[number];

const PRIVATE_ACCESS_RESULTS = ['granted', 'denied'] as const;
export type PrivateAccessResult = (typeof PRIVATE_ACCESS_RESULTS)[number];

const PRIVATE_ACCESS_REASON_CODES = [
  'invalid-request',
  'no-viewer',
  'scope-escalation',
  'wrong-session',
  'role-denied',
  'not-found',
  'already-terminal',
] as const;
export type PrivateAccessReasonCode =
  (typeof PRIVATE_ACCESS_REASON_CODES)[number];

const PRIVATE_RECORD_ACTOR_ROLES = ['gm', 'player'] as const;
export type PrivateRecordActorRole =
  (typeof PRIVATE_RECORD_ACTOR_ROLES)[number];

export type PrivateRecordErrorCode =
  | 'access-denied'
  | 'already-terminal'
  | 'invalid-record';

/** Constant public refusal: identical for absent-record and wrong-scope. */
export const PRIVATE_RECORD_ACCESS_DENIED_CODE = 'access-denied' as const;
export const PRIVATE_RECORD_ACCESS_DENIED_MESSAGE =
  'Private record access refused';

/** A guard for one closed list of words. */
function isOneOf<T extends string>(values: readonly T[]) {
  const words: ReadonlySet<string> = new Set(values);
  return (value: unknown): value is T =>
    typeof value === 'string' && words.has(value);
}

export class PrivateRecordError extends Error {
  public override readonly name = 'PrivateRecordError';
  public constructor(
    public readonly code: PrivateRecordErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** True only for PrivateRecordError instances, not structural copies. */
export function isPrivateRecordError(
  candidate: unknown,
): candidate is PrivateRecordError {
  return candidate instanceof PrivateRecordError;
}

/** True when value is a closed private-record kind. */
export const isPrivateRecordKind = isOneOf(PRIVATE_RECORD_KINDS);

/** True when value is a closed payload_state. */
export const isPrivatePayloadState = isOneOf(PRIVATE_PAYLOAD_STATES);

/** True when value is a closed retention class. */
export const isPrivateRetentionClass = isOneOf(PRIVATE_RETENTION_CLASSES);

/** True when value is a closed retention policy. */
export const isPrivateRetentionPolicy = isOneOf(PRIVATE_RETENTION_POLICIES);

/** True when value is a closed access-audit purpose. */
export const isPrivateAccessPurpose = isOneOf(PRIVATE_ACCESS_PURPOSES);

/** True when value is a closed id-free access reason. */
export const isPrivateAccessReasonCode = isOneOf(PRIVATE_ACCESS_REASON_CODES);

/** True when value is a server-derived gm/player role. */
export const isPrivateRecordActorRole = isOneOf(PRIVATE_RECORD_ACTOR_ROLES);

/**
 * Gate inputs shared by lookup, private export, erase, and redact.
 * `matchId` is authorizeHumanAction's session key (resolver
 * campaignSessionId), never a client-claimed target.
 */
export interface IPrivateRecordGateInput {
  readonly resolver: AuthorizedViewerResolver;
  readonly principalId: string;
  readonly matchId: string;
  readonly streamId?: string;
  readonly occurredAt: string;
}

export interface IPrivateRecordCreate {
  readonly campaignSessionId: string;
  readonly commandId: string | null;
  readonly recordKind: PrivateRecordKind;
  readonly payload: string;
  readonly retentionClass: PrivateRetentionClass;
  readonly createdAt: string;
}

/**
 * A human-initiated private write. The repository rechecks the
 * server-derived viewer before inserting and records the result as a
 * payload-free access-audit row.
 */
export interface IPrivateRecordAuthorizedCreate
  extends IPrivateRecordCreate, IPrivateRecordGateInput {}

interface IPrivateRecordIdentity {
  readonly opaqueRef: string;
  readonly campaignSessionId: string;
  readonly commandId: string | null;
  readonly recordKind: PrivateRecordKind;
  readonly retentionClass: PrivateRetentionClass;
  readonly createdAt: string;
  readonly updatedAt: string;
}

/** Present or redacted view: payload is the live private body. */
export interface IPrivateRecordOpenView extends IPrivateRecordIdentity {
  readonly payloadState: 'present' | 'redacted';
  readonly payload: string;
}

/** Erased view: no payload key; payload_state is the unavailable marker. */
export interface IPrivateRecordErasedView extends IPrivateRecordIdentity {
  readonly payloadState: 'erased';
}

export type IPrivateRecordView =
  | IPrivateRecordOpenView
  | IPrivateRecordErasedView;

/** Default export shape: safe fact plus unavailable-detail marker. */
export interface IPrivateRecordExportView {
  readonly opaqueRef: string;
  readonly payloadState: PrivatePayloadState;
  readonly recordKind: PrivateRecordKind;
}

/** Explicit includePrivate export; payload may be null after erasure. */
export interface IPrivateRecordPrivateExportView extends IPrivateRecordExportView {
  readonly payload: string | null;
}

export interface IPrivateAccessAuditRecord {
  readonly id: number;
  readonly opaqueRef: string;
  readonly actorPrincipalId: string;
  readonly actorRole: PrivateRecordActorRole | null;
  readonly purpose: PrivateAccessPurpose;
  readonly result: PrivateAccessResult;
  readonly safeReasonCode: PrivateAccessReasonCode | null;
  readonly occurredAt: string;
}

export interface IPrivateRecordLookupInput extends IPrivateRecordGateInput {
  readonly opaqueRef: string;
}

export interface IPrivateRecordEraseInput extends IPrivateRecordGateInput {
  readonly opaqueRef: string;
}

export interface IPrivateRecordRedactInput extends IPrivateRecordGateInput {
  readonly opaqueRef: string;
  readonly replacement: string;
}

export type IPrivateRecordExportInput =
  | { readonly opaqueRef: string; readonly includePrivate?: false }
  | (IPrivateRecordGateInput & {
      readonly opaqueRef: string;
      readonly includePrivate: true;
    });

export interface IPrivateRetentionConfig {
  readonly retentionClass: PrivateRetentionClass;
  readonly policy: PrivateRetentionPolicy;
  readonly configuredAt: string;
}

/**
 * Retention sweep input. Caller injects cutoff and clock; the repository
 * never reads Date.now. actorPrincipalId is the server job identity
 * recorded on retention-action rows (not a human viewer).
 */
export interface IPrivateRetentionRun {
  readonly cutoffAt: string;
  readonly occurredAt: string;
  readonly actorPrincipalId: string;
}

/**
 * Private-record store. Implementations MUST NOT touch action_audit or
 * journal tables, MUST NOT return payload from an ungated path, and MUST
 * NOT hash payload into the opaque ref.
 */
export interface IPrivateRecordRepository {
  createPrivateRecord(input: IPrivateRecordCreate): IPrivateRecordOpenView;
  createAuthorizedPrivateRecord(
    input: IPrivateRecordAuthorizedCreate,
  ): Promise<IPrivateRecordOpenView>;
  lookupPrivate(input: IPrivateRecordLookupInput): Promise<IPrivateRecordView>;
  exportView(
    input: IPrivateRecordExportInput,
  ): Promise<IPrivateRecordExportView | IPrivateRecordPrivateExportView | null>;
  erase(input: IPrivateRecordEraseInput): Promise<IPrivateRecordErasedView>;
  redact(input: IPrivateRecordRedactInput): Promise<IPrivateRecordOpenView>;
  listAccessAudit(opaqueRef: string): readonly IPrivateAccessAuditRecord[];
  configureRetention(input: IPrivateRetentionConfig): void;
  runRetention(input: IPrivateRetentionRun): readonly string[];
}
