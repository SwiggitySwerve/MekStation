/**
 * getCampaignEventStore - environment-aware `ICampaignEventStore` selection.
 *
 *   - SQLite open                     -> the durable journal store.
 *   - durability promised, no SQLite  -> THROW: production refuses an
 *     in-memory substitute for the campaign log.
 *   - dev / test                      -> the ephemeral adapter, announced.
 *
 * `CAMPAIGN_EVENT_STORE=memory` forces the ephemeral adapter everywhere,
 * production included: an operator who names the downgrade accepts it.
 */

import type { ICampaignEventStore } from '@/lib/campaign/sync/ICampaignEventStore';
import type { ICampaignJournalEnvelope } from '@/lib/campaign/sync/JournalCampaignEventStore';

import { InMemoryCampaignEventStore } from '@/lib/campaign/sync/InMemoryCampaignEventStore';
import { JournalCampaignEventStore } from '@/lib/campaign/sync/JournalCampaignEventStore';
import { bindJournalCapabilityPorts } from '@/lib/campaign/sync/journalCapabilityPorts';
import { SQLiteEventJournal } from '@/lib/events/journal/SQLiteEventJournal';
import { getSQLiteService } from '@/services/persistence/SQLiteService';
import { logger } from '@/utils/logger';

/** Which log the selected store actually writes to. */
export type CampaignEventStoreDurability = 'journal' | 'ephemeral';

export interface ICampaignEventStoreSelection {
  readonly durability: CampaignEventStoreDurability;
  readonly store: ICampaignEventStore;
}

export class CampaignDurableStoreUnavailableError extends Error {
  constructor(reason: string) {
    super(
      `Durable campaign journal unavailable (${reason}); refusing an in-memory substitute`,
    );
    this.name = 'CampaignDurableStoreUnavailableError';
  }
}

/**
 * Constructed lazily: opening the database at module load would make an
 * unrelated import fail wherever SQLite is not initialised.
 */
function campaignJournal(): SQLiteEventJournal<ICampaignJournalEnvelope> {
  return new SQLiteEventJournal<ICampaignJournalEnvelope>(
    getSQLiteService().getDatabase(),
    () => new Date().toISOString(),
  );
}

/**
 * Set once the in-memory warning is logged. It is a fact about the process,
 * not one campaign, so it is not repeated per host.
 */
let announcedEphemeral = false;

/** Test-only: let a suite observe the announcement more than once. */
export function _resetCampaignEventStoreAnnouncementForTests(): void {
  announcedEphemeral = false;
}

/** The kept dev/test adapter - loud on first use, quiet thereafter. */
function ephemeralSelection(): ICampaignEventStoreSelection {
  if (!announcedEphemeral) {
    announcedEphemeral = true;
    logger.warn(
      '[CampaignEventStore] dev-only in-memory campaign log in use; campaign history will NOT survive a restart',
    );
  }
  return { durability: 'ephemeral', store: new InMemoryCampaignEventStore() };
}

/**
 * Pick the store: the `CAMPAIGN_EVENT_STORE` override (`durable` | `memory`)
 * first, then the live database, then the environment.
 */
export function selectCampaignEventStore(): ICampaignEventStoreSelection {
  const override = process.env.CAMPAIGN_EVENT_STORE?.toLowerCase();
  // Checked BEFORE the database: the lever's whole purpose is to keep a
  // process off the durable path even where the durable path would work.
  if (override === 'memory') {
    return ephemeralSelection();
  }
  if (getSQLiteService().isInitialized()) {
    return {
      durability: 'journal',
      // Server-only selection: bind ports here. The store no longer
      // imports journalCapabilityPorts itself, so a client bundle that
      // constructs the same class without this option stays off SQLite.
      store: new JournalCampaignEventStore(campaignJournal(), undefined, {
        capabilityPorts: bindJournalCapabilityPorts,
      }),
    };
  }
  if (override === 'durable') {
    throw new CampaignDurableStoreUnavailableError(
      'CAMPAIGN_EVENT_STORE=durable but SQLite is not initialized',
    );
  }
  if (process.env.NODE_ENV === 'production') {
    throw new CampaignDurableStoreUnavailableError(
      'production process has no initialized SQLite database',
    );
  }
  return ephemeralSelection();
}
