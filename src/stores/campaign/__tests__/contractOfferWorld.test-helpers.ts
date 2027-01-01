/**
 * Test-only: a saved co-op host campaign with two contract offers that can be
 * bargained over, against a campaign server that holds its answers. The second
 * offer has a locked term.
 */
import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';
import type { IContractTermSteps } from '@/types/campaign/contracts/contractTerms';

import { generateAtBContracts } from '@/lib/campaign/contractMarket';
import { contractFieldsFromTerms } from '@/lib/campaign/contracts/contractTerms';
import { DayPhase } from '@/lib/campaign/dayPipeline';
import { recruitRosterEntry } from '@/lib/campaign/markets/hiredRecruit';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { MarketExperienceLevel } from '@/types/campaign/markets/marketTypes';

import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { useCampaignRosterStore } from '../useCampaignRosterStore';
import { useCampaignStore as campaignStore } from '../useCampaignStore';
import {
  battleRosterEntry,
  buildDayWorld,
  type DayWorldMode,
} from './campaignDayWorld.test-helpers';

export const OPEN_OFFER = 'offer-open';
export const LOCKED_OFFER = 'offer-locked';
export const OFFER_MATCH = 'match-offers';
const OFFERED: IContractTermSteps = {
  pay: 7,
  support: 5,
  transport: 7,
  salvage: 5,
  command: 9,
};
export const AGREED: IContractTermSteps = { ...OFFERED, transport: 5, pay: 8 };

export const live = (): ICampaignWithCommand =>
  campaignStore().getState().campaign!;

export async function buildOfferWorld(mode: DayWorldMode = 'coop') {
  const world = await buildDayWorld(mode, {
    matchId: OFFER_MATCH,
    date: new Date('3025-06-10T00:00:00Z'),
    processor: {
      id: 'nothing',
      phase: DayPhase.UNITS,
      displayName: 'Nothing',
      process: (campaign) => ({ campaign, events: [] }),
    },
    rosterEntry: battleRosterEntry,
  });
  const offers = [OPEN_OFFER, LOCKED_OFFER].map((id) => {
    const [made] = generateAtBContracts(
      live(),
      1,
      0,
      0,
      () => 0.5,
      () => id,
    );
    return {
      ...made,
      name: `Contract ${id}`,
      ...contractFieldsFromTerms({
        offered: OFFERED,
        agreed: OFFERED,
        fullPay: 1_000_000,
        ...(id === LOCKED_OFFER && { locked: ['pay'] as const }),
      }),
    };
  });
  useCampaignRosterStore.getState().addPilot(
    recruitRosterEntry(
      {
        id: 'admin-1',
        name: 'Ada Quill',
        role: CampaignPersonnelRole.ADMIN_COMMAND,
        skills: {},
        experienceLevel: MarketExperienceLevel.ELITE,
      },
      live().currentDate,
    ),
  );
  campaignStore().setState({
    campaign: {
      ...live(),
      rngSeed: 7,
      contractMarket: { offers, declinedOfferIds: [] },
    } as ICampaignWithCommand,
  });
  if (mode === 'coop') {
    useCampaignPersistenceStore.getState().markDirty();
    await useCampaignPersistenceStore.getState().saveCampaign();
    world.server.holdPuts = true;
  }
  return world;
}

/** Waits for the save on its way, and says how the server answers it. */
export async function heldSave(
  server: Awaited<ReturnType<typeof buildOfferWorld>>['server'],
): Promise<(mode: 'ok' | 'fail') => void> {
  for (let turn = 0; turn < 200 && server.heldPuts.length === 0; turn += 1)
    await new Promise((resolve) => setTimeout(resolve, 0));
  const [answer] = server.heldPuts.splice(0, 1);
  if (!answer) throw new Error('no save was sent');
  return (mode) => {
    server.holdPuts = false;
    answer(mode);
  };
}

/** Another campaign takes the place of this one, and it may come back. */
export function leaveCampaign(): { readonly comeBack: () => void } {
  const left = live();
  const { switchCampaign } = campaignStore().getState();
  switchCampaign({ ...left, id: 'another', name: 'Another' });
  return { comeBack: () => switchCampaign(left) };
}
