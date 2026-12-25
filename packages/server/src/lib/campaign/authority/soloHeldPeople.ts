/**
 * Decide about captured people between missions, by the rules any campaign
 * has: ransom for our own people and for prisoners, release and recruiting.
 * The amounts and the people come from the source. The payment, who leaves,
 * who comes home or joins and a recruit's pilot record are saved together or
 * not at all.
 */
import type { SerializedCampaignBody } from '@/types/campaign/SerializedCampaign';
import type { ISoloCampaignAccess } from '@/types/campaign/SoloCampaign';

import { SoloOperationConflict } from '@/lib/campaign/authority/soloOperationConflict';
import {
  betweenSoloMissions,
  soloRoster,
} from '@/lib/campaign/authority/soloRoster';
import { hiredPilotId } from '@/lib/campaign/markets/offerLifecycle';
import {
  deserializeRosterEntry,
  serializeRosterEntry,
} from '@/lib/campaign/persistence/rosterEntry';
import {
  deserializeCampaignBody,
  serializeCampaign,
} from '@/lib/campaign/persistence/serializeCampaign';
import { campaignPilotRecords } from '@/lib/campaign/personnel/campaignPilotRecords';
import { homecoming } from '@/lib/campaign/prisoners/captives';
import {
  boughtBackPeople,
  buyBackPaymentId,
  captiveRansomPrefix,
  prisonerRansomPrefix,
  ransomedPrisoners,
  recruitedPrisoner,
  releasedPrisoner,
} from '@/lib/campaign/prisoners/choices';
import { readSoloOperation } from '@/services/campaignPersistence/SoloOperationStore';
import { applyCampaignPilotRecords } from '@/services/pilots/campaignPilotRecords';
import {
  soloHeldPeopleSchema,
  type SoloHeldPeopleChoice,
} from '@/types/campaign/SoloHeldPeople';

import {
  assertSoloOperationHead,
  readSoloSource,
  soloDatabase,
} from './soloAuthority';
import { saveSoloProgress } from './soloProgress';
import { assertSoloWorkspace } from './soloWorkspace';

/** Its message is one of the shared rules' own refusals. */
export class SoloHeldPeopleRefused extends Error {}

/** Whether this choice was already saved, so a retry has nothing to write. */
function isDecided(
  body: SerializedCampaignBody,
  choice: SoloHeldPeopleChoice,
): boolean {
  const paid = (prefix: string) =>
    body.finances.transactions.some(({ id }) => id.startsWith(prefix));
  const today = new Date(body.currentDate);
  const held = (prisonerId: string) =>
    !!body.prisoners?.some(({ id }) => id === prisonerId);
  const recruited = (prisonerId: string) =>
    soloRoster(body).pilots.some(
      ({ pilotId }) => pilotId === hiredPilotId(prisonerId),
    );
  switch (choice.kind) {
    case 'PayRansom':
      return !body.capturedRansomOffer && paid(captiveRansomPrefix(today));
    case 'BuyBack':
      return (
        !body.capturedPeople?.some(
          ({ pilotId }) => pilotId === choice.pilotId,
        ) &&
        body.finances.transactions.some(
          ({ id }) => id === buyBackPaymentId(today, choice.pilotId),
        )
      );
    case 'AcceptRansom':
      return paid(prisonerRansomPrefix(choice.offeredOn));
    case 'Release':
      return !held(choice.prisonerId) && !recruited(choice.prisonerId);
    case 'Recruit':
      return !held(choice.prisonerId) && recruited(choice.prisonerId);
  }
}

/** The body after the choice, and who joins the company by it. */
function decided(body: SerializedCampaignBody, choice: SoloHeldPeopleChoice) {
  const campaign = deserializeCampaignBody(body);
  const pilots = soloRoster(body).pilots.map(deserializeRosterEntry);
  const allowed = <T>(result: T | string): T => {
    if (typeof result === 'string') throw new SoloHeldPeopleRefused(result);
    return result;
  };
  const saved = (
    change: Partial<typeof campaign>,
    roster: typeof pilots,
  ): SerializedCampaignBody => ({
    ...body,
    ...serializeCampaign({ ...campaign, ...change }),
    rosterProjection: {
      ...soloRoster(body),
      pilots: roster.map(serializeRosterEntry),
    },
  });
  switch (choice.kind) {
    case 'PayRansom':
    case 'BuyBack': {
      const bought = allowed(
        boughtBackPeople(
          campaign,
          pilots,
          choice.kind === 'BuyBack' ? choice.pilotId : undefined,
        ),
      );
      const patches = homecoming(bought.home, pilots);
      return {
        body: saved(
          bought.campaign,
          pilots.map((one) => ({ ...one, ...patches.get(one.pilotId) })),
        ),
      };
    }
    case 'AcceptRansom':
      return { body: saved(allowed(ransomedPrisoners(campaign)), pilots) };
    case 'Release':
      return {
        body: saved(
          allowed(releasedPrisoner(campaign, choice.prisonerId)),
          pilots,
        ),
      };
    case 'Recruit': {
      const { campaign: change, recruit } = allowed(
        recruitedPrisoner(campaign, choice.prisonerId),
      );
      return { body: saved(change, [...pilots, recruit]), recruit };
    }
  }
}

export function decideSoloHeldPeople(
  access: ISoloCampaignAccess,
  input: unknown,
): void {
  const { expected, choice } = soloHeldPeopleSchema.parse(input);
  const db = soloDatabase();
  db.transaction(() => {
    assertSoloWorkspace(access);
    const source = readSoloSource(db, access);
    const { body, campaignId } = source.record;
    if (isDecided(body, choice)) return;
    assertSoloOperationHead(source.head, expected);
    if (!betweenSoloMissions(body, !!readSoloOperation(db, campaignId)))
      throw new SoloOperationConflict('pending');
    const { body: next, recruit } = decided(body, choice);
    // Before the save: afterwards the pilot belongs to this workspace, whose
    // records the shared route may not touch.
    if (recruit)
      applyCampaignPilotRecords(
        db,
        campaignPilotRecords(campaignId, [recruit]),
      );
    saveSoloProgress(db, access, source, {
      ...next,
      updatedAt: new Date().toISOString(),
    });
  }).immediate();
}
