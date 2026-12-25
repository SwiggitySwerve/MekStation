import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { initializePersonnelMarket } from '@/lib/campaign/markets/personnelMarket';
import {
  deserializeCampaignBody,
  serializeCampaign as serializeCampaignBody,
} from '@/lib/campaign/persistence/serializeCampaign';
import { applyPreset } from '@/lib/campaign/presetService';
import { CampaignPreset } from '@/types/campaign/CampaignPreset';
import { CampaignType } from '@/types/campaign/CampaignType';
import { createHostCoopSession } from '@/types/campaign/CoopSession';
import { CampaignPersonnelRole } from '@/types/campaign/enums/CampaignPersonnelRole';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import { useCampaignPersistenceStore } from '../useCampaignPersistenceStore';
import { resetCampaignStore, useCampaignStore } from '../useCampaignStore';
import {
  deserializeCampaign,
  serializeCampaign,
} from '../useCampaignStore.persistence';

/** Trades that apply now and then, each on dice of its own: `RARE_TRADES`. */
const RARE_ROLES: readonly CampaignPersonnelRole[] = [
  CampaignPersonnelRole.VEHICLE_CREW_VTOL,
  CampaignPersonnelRole.CONVENTIONAL_AIRCRAFT_PILOT,
  CampaignPersonnelRole.VESSEL_PILOT,
  CampaignPersonnelRole.VESSEL_GUNNER,
  CampaignPersonnelRole.VESSEL_CREW,
];

describe('initial personnel market at campaign creation', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    localStorage.clear();
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
  });

  afterEach(() => {
    useCampaignPersistenceStore.getState().reset();
    resetCampaignStore();
    jest.useRealTimers();
  });

  it.each(['local', 'host'] as const)(
    'publishes %s recruits before the first save or day advance, and both serializers retain them',
    (mode) => {
      const store = useCampaignStore();
      store
        .getState()
        .createCampaign(
          'Market Co.',
          'mercenary',
          { personnelMarketStyle: PersonnelMarketStyle.MEKHQ },
          mode === 'host'
            ? { coopSession: createHostCoopSession('ROOMBB', 'match-b') }
            : undefined,
        );
      const campaign = store.getState().campaign as ICampaignWithCommand;

      const offers = campaign.personnelMarket ?? [];
      const rare = offers.filter(({ role }) => RARE_ROLES.includes(role));
      // On some days a rare trade comes on top of the 1 to 3 others, once each.
      expect(new Set(rare.map(({ role }) => role)).size).toBe(rare.length);
      expect(offers.length - rare.length).toBeGreaterThanOrEqual(1);
      expect(offers.length - rare.length).toBeLessThanOrEqual(3);
      expect(campaign.currentDate).toEqual(campaign.campaignStartDate);
      expect(campaign.finances.transactions).toEqual([]);
      expect(useCampaignPersistenceStore.getState().baseVersion).toBe(0);

      const saved = serializeCampaign(campaign);
      const loaded = deserializeCampaign(saved) as ICampaignWithCommand;
      const body = serializeCampaignBody(campaign);
      const loadedBody = deserializeCampaignBody(body) as ICampaignWithCommand;
      for (const pool of [
        saved.personnelMarket,
        loaded.personnelMarket,
        body.personnelMarket,
        loadedBody.personnelMarket,
      ]) {
        expect(pool).toEqual(campaign.personnelMarket);
      }
    },
  );

  it('opens the hiring market of a new Standard co-op campaign', () => {
    const store = useCampaignStore();
    store
      .getState()
      .createCampaign(
        'Standard host',
        CampaignType.MERCENARY,
        applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
        { coopSession: createHostCoopSession('ROOMBB', 'match-b') },
      );
    const campaign = store.getState().campaign as ICampaignWithCommand;
    expect(campaign.personnelMarket?.length).toBeGreaterThan(0);
  });

  it.each([PersonnelMarketStyle.DISABLED, undefined])(
    'leaves hiring off in a saved campaign that has it %s',
    (personnelMarketStyle) => {
      const store = useCampaignStore();
      store
        .getState()
        .createCampaign(
          'Older save',
          CampaignType.MERCENARY,
          applyPreset(CampaignPreset.STANDARD, CampaignType.MERCENARY),
        );
      const { personnelMarket: _open, ...saved } = store.getState()
        .campaign as ICampaignWithCommand;
      const loaded = deserializeCampaignBody(
        serializeCampaignBody({
          ...saved,
          options: { ...saved.options, personnelMarketStyle },
        }),
      );
      expect(loaded.options.personnelMarketStyle).toBe(personnelMarketStyle);
      expect(initializePersonnelMarket(loaded).personnelMarket).toBe(undefined);
    },
  );

  it('never invents a personnel market for a guest mirror', () => {
    const store = useCampaignStore();
    store.getState().createGuestMirrorCampaign('match-b', {
      campaignId: 'host-campaign-b',
      campaignName: 'Market Co.',
      factionId: 'mercenary',
      roomCode: 'ROOMBB',
    });
    expect(
      (store.getState().campaign as ICampaignWithCommand).personnelMarket,
    ).toBeUndefined();
  });
});
