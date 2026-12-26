/**
 * Optional fields the campaign command screens read off the live `ICampaign`.
 *
 * @module campaign/CampaignCommandExtensions
 */

import type { ICampaign } from './Campaign';
import type { ICampaignLoan } from './CampaignLoan';
import type {
  IPersonnelMarketOffer,
  IUnitDelivery,
  IUnitMarketOffer,
} from './markets/marketTypes';
import type { IContract } from './Mission';

/**
 * The current contract-market state surfaced to the Contract Market page.
 * `declinedOfferIds` records the offers the player declined this cycle —
 * they stay hidden until the next `contractMarketProcessor` refresh
 * replaces the `offers` list.
 */
export interface ICampaignContractMarket {
  /** Current contract offers on the market. */
  readonly offers: readonly IContract[];

  /** Ids of offers the player declined this market cycle. */
  readonly declinedOfferIds: readonly string[];

  /** The campaign day (YYYY-MM-DD) the offers were drawn; older saves lack it. */
  readonly drawnOn?: string;
}

/**
 * @deprecated Derive active contracts from `campaign.missions` with
 * `selectActiveContract`. This projection remains only so legacy saves
 * can deserialize safely.
 *
 * Active contract snapshot shown by the campaign dashboard command cards.
 *
 * This is intentionally a compact status projection instead of a full
 * `IContract`: the dashboard only needs the contract identity, employer,
 * deadline, and objective progress for recovery after route reloads.
 */
export interface ICampaignActiveContract {
  readonly id: string;
  readonly name?: string;
  readonly employerFactionId?: string;
  readonly deadlineDay?: number;
  readonly objectivesCompleted?: number;
  readonly objectivesTotal?: number;
}

/**
 * Optional command-tier fields attached to the campaign. Every field is
 * optional so a campaign that has never opened a command surface still
 * type-checks; selectors default each to an empty projection.
 */
export interface ICampaignCommandExtensions {
  /** The campaign's loan ledger. */
  readonly loans?: readonly ICampaignLoan[];

  /** Current personnel-market hiring offers. */
  readonly personnelMarket?: readonly IPersonnelMarketOffer[];

  /** Current contract-market state. */
  readonly contractMarket?: ICampaignContractMarket;

  /**
   * @deprecated Derive active contracts from `campaign.missions` with
   * `selectActiveContract`. Retained for legacy-save read tolerance.
   */
  readonly activeContract?: ICampaignActiveContract;

  /** Current unit-market offers, refreshed monthly by the `unit-market` day processor. */
  readonly unitMarket?: readonly IUnitMarketOffer[];

  /** Bought units that have not arrived yet. */
  readonly unitDeliveries?: readonly IUnitDelivery[];
}

/** `ICampaign` widened with the optional command-tier extension fields. */
export type ICampaignWithCommand = ICampaign & ICampaignCommandExtensions;
