/**
 * Per-event-type default access-scope classification (design D3 / task
 * 3.1). Emission sites stamp `scope` at construction; this table is the
 * default when the call site does not know a tighter classification
 * (for example a GM-authored hidden fact passes `gm` as an override).
 *
 * The `satisfies Record<CampaignEventType, CampaignEventScope>` clause
 * makes a new event type a compile error until it is classified.
 */

import type {
  CampaignEventScope,
  CampaignEventType,
} from '@/types/campaign/CampaignSync';

/**
 * Default scope for each of the eight ledger event types.
 *
 * All eight current types are shared-ledger facts (day, funds, roster,
 * contract, pilot, salvage, and the full-state snapshot). They default
 * to `campaign` so every participant granted the campaign scope can
 * replay them. None of the current types is a GM-hidden fact; a future
 * hidden-opportunity event would either default to `gm` or pass an
 * explicit override at its emission site. Reclassification after
 * append is a new revelation event, never an edit of a stamped row.
 */
export const CAMPAIGN_EVENT_DEFAULT_SCOPE = {
  CampaignDayAdvanced: 'campaign',
  FundsChanged: 'campaign',
  PilotHired: 'campaign',
  ContractAccepted: 'campaign',
  RosterUnitChanged: 'campaign',
  SalvageAllocated: 'campaign',
  ParticipantRemoved: 'campaign',
  CampaignMissionLaunched: 'campaign',
  MissionForceChosen: 'campaign',
  BattleResultRecorded: 'campaign',
  CampaignSnapshotPublished: 'campaign',
} as const satisfies Record<CampaignEventType, CampaignEventScope>;

/**
 * A FundsChanged was given a scope other than `campaign`.
 *
 * Every FundsChanged carries the absolute balance after the change, so a
 * funds event hidden from some viewers still shows through the balance on
 * the next one they can see. Typed so a caller can tell this refusal apart
 * without parsing a message.
 */
export class CampaignFundsScopeError extends Error {
  public override readonly name = 'CampaignFundsScopeError';
  public readonly code = 'FUNDS_SCOPE_NOT_CAMPAIGN';
  public constructor(
    public readonly type: CampaignEventType,
    public readonly scope: CampaignEventScope,
  ) {
    super(
      `${type} carries the campaign balance and cannot be scoped '${scope}'`,
    );
  }
}

/**
 * Resolve the scope to stamp: an explicit override wins, otherwise the
 * per-type default. Callers that know a tighter audience (GM-only,
 * team, or player) pass the override; everyone else inherits the table.
 * A FundsChanged with any override other than `campaign` throws
 * `CampaignFundsScopeError` instead of resolving.
 */
export function resolveCampaignEventScope(
  type: CampaignEventType,
  override?: CampaignEventScope,
): CampaignEventScope {
  if (
    type === 'FundsChanged' &&
    override !== undefined &&
    override !== 'campaign'
  ) {
    throw new CampaignFundsScopeError(type, override);
  }
  return override ?? CAMPAIGN_EVENT_DEFAULT_SCOPE[type];
}

/**
 * Freeze a campaign event so `scope` cannot be rewritten after
 * emission. Shallow freeze is enough: scope is a top-level string.
 * Nested payload mutation is a separate concern and is not a
 * reclassification path.
 */
export function freezeCampaignEvent<T extends object>(event: T): T {
  return Object.freeze(event);
}
