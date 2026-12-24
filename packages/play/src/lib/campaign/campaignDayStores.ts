/**
 * The live state a campaign day reads and writes beside the campaign itself:
 * the roster, the pilot vault and the quarantine for deltas no unit could
 * take. The caller supplies it (the web app's stores), so the day processors
 * depend on none of them.
 *
 * Each `getState()` is a fresh read. A processor sees what an earlier one
 * wrote the same day, so read it where the value is needed; don't cache it.
 */

import type { ICampaignRosterEntry } from '@/types/campaign/CampaignRosterEntry';
import type { IUnappliedDeltaQuarantineRecord } from '@/types/campaign/LegacyCombatStateMigration';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IPilot } from '@/types/pilot';

/** The campaign's pilots and units. */
export interface ICampaignRosterPort {
  readonly getState: () => {
    readonly pilots: readonly ICampaignRosterEntry[];
    readonly units: readonly IRosterUnitProjection[];
    /** Merge the patches by pilot id in one write. */
    readonly applyPilotPatches: (
      patches: ReadonlyMap<string, Partial<ICampaignRosterEntry>>,
    ) => void;
  };
}

/** The pilot records a campaign's roster entries point to. */
export interface IPilotVaultPort {
  readonly getState: () => {
    readonly pilots: readonly IPilot[];
    /** True once a list load has applied; an unloaded vault is not an empty one. */
    readonly vaultLoaded: boolean;
    readonly loadPilots: () => Promise<void>;
    /** Save the awards and battle records the vault holds for a pilot. */
    readonly savePilotAwards: (pilotId: string) => Promise<boolean>;
  };
  /** Replace the pilots in memory, synchronously. */
  readonly setState: (
    update: (state: { readonly pilots: readonly IPilot[] }) => {
      pilots: IPilot[];
    },
  ) => void;
}

export interface ICampaignDayStores {
  readonly roster: ICampaignRosterPort;
  readonly vault: IPilotVaultPort;
  /** Keep a list load from dropping these pilots' unsaved vault writes. */
  readonly markUnsavedPilotAwards: (pilotIds: Iterable<string>) => void;
  /** Start storing deltas no unit could take; does not wait or throw. */
  readonly quarantineUnappliedDeltas: (
    campaignId: string,
    records: readonly IUnappliedDeltaQuarantineRecord[],
  ) => void;
}
