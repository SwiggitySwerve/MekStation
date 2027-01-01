/**
 * K14b PR4: the ledger projection keeps a viewer's market honest.
 *
 * Every viewer - the co-op host's own browser included - projects the
 * authoritative ledger onto its campaign with this one function. A recruit
 * whose deterministic `hired-<offerId>` pilot the ledger holds, and a
 * contract the ledger holds as accepted, are consumed: the projected
 * campaign must not offer them again. A decline stays only beside an offer
 * still listed (K14a's normalizer rule).
 */

import type { ICampaignWithCommand } from '@/types/campaign/CampaignCommandExtensions';

import { initializePersonnelMarket } from '@/lib/campaign/markets/personnelMarket';
import {
  SAMPLE_CANDIDATES,
  SAMPLE_OFFERS,
} from '@/stores/campaign/__fixtures__/commandFixtures';
import { createCampaign } from '@/types/campaign/Campaign';
import { createEmptyCampaignState } from '@/types/campaign/CampaignSync';
import {
  createGuestCoopSession,
  createHostCoopSession,
} from '@/types/campaign/CoopSession';
import { PersonnelMarketStyle } from '@/types/campaign/markets/marketTypes';

import {
  applyAuthoritativeStateToGuestCampaign,
  campaignDateFrom,
} from '../campaignMirrorProjection';

function campaignWithMarkets(): ICampaignWithCommand {
  return {
    ...createCampaign('Projection Co.', 'mercenary', {
      startingFunds: 1_000_000,
    }),
    id: 'campaign-projection',
    personnelMarket: SAMPLE_CANDIDATES.slice(0, 2),
    contractMarket: {
      offers: SAMPLE_OFFERS.slice(0, 2),
      declinedOfferIds: [SAMPLE_OFFERS[1].id, 'offer-long-gone'],
    },
  };
}

describe('applyAuthoritativeStateToGuestCampaign markets', () => {
  it('keeps initial source offers and removes only the recruit the ledger hired', () => {
    const campaign = initializePersonnelMarket(
      createCampaign('Fresh host', 'mercenary', {
        personnelMarketStyle: PersonnelMarketStyle.MEKHQ,
      }),
    );
    const first = campaign.personnelMarket?.[0];
    if (!first) throw new Error('Initial recruit missing');
    const state = createEmptyCampaignState(campaign.id);
    const before = applyAuthoritativeStateToGuestCampaign(
      campaign,
      state,
    ) as ICampaignWithCommand;
    expect(before.personnelMarket).toEqual(campaign.personnelMarket);
    const pilotId = `hired-${first.id}`;
    const after = applyAuthoritativeStateToGuestCampaign(campaign, {
      ...state,
      pilots: { [pilotId]: { pilotId, name: first.name } },
    }) as ICampaignWithCommand;
    expect(after.personnelMarket).toEqual(campaign.personnelMarket?.slice(1));
  });
  it('drops the recruits and contracts the ledger has consumed', () => {
    const [hired, open] = SAMPLE_CANDIDATES;
    const [accepted, kept] = SAMPLE_OFFERS;
    const state = {
      ...createEmptyCampaignState('campaign-projection'),
      balance: 900_000,
      pilots: {
        [`hired-${hired.id}`]: {
          pilotId: `hired-${hired.id}`,
          name: hired.name,
        },
      },
      contracts: {
        [accepted.id]: {
          contractId: accepted.id,
          name: accepted.name,
          employerFactionId: accepted.employerId,
        },
      },
    };

    const projected = applyAuthoritativeStateToGuestCampaign(
      campaignWithMarkets(),
      state,
    ) as ICampaignWithCommand;

    expect(projected.personnelMarket?.map((one) => one.id)).toEqual([open.id]);
    expect(projected.contractMarket?.offers.map((one) => one.id)).toEqual([
      kept.id,
    ]);
    expect(projected.contractMarket?.declinedOfferIds).toEqual([kept.id]);
  });

  it('leaves a campaign without markets without markets', () => {
    const { personnelMarket, contractMarket, ...bare } = campaignWithMarkets();
    void personnelMarket;
    void contractMarket;

    const projected = applyAuthoritativeStateToGuestCampaign(
      bare,
      createEmptyCampaignState('campaign-projection'),
    ) as ICampaignWithCommand;

    expect('personnelMarket' in projected).toBe(false);
    expect('contractMarket' in projected).toBe(false);
  });
});

describe('applyAuthoritativeStateToGuestCampaign owed day work', () => {
  const start = new Date('3025-07-01T00:00:00.000Z');
  const campaignOn = (day: string, owedDayWork?: readonly string[]) => ({
    ...createCampaign('Projection Co.', 'mercenary'),
    id: 'campaign-projection',
    campaignStartDate: start,
    currentDate: new Date(day),
    owedDayWork,
  });
  const stateOnDay = (day: number) => ({
    ...createEmptyCampaignState('campaign-projection'),
    day,
  });

  it('records each day the ledger moves the host over, once', () => {
    const coopSession = createHostCoopSession('ABC234', 'match-1');
    const moved = applyAuthoritativeStateToGuestCampaign(
      { ...campaignOn('3025-07-02T00:00:00.000Z'), coopSession },
      stateOnDay(3),
    );
    expect(moved.currentDate.toISOString()).toBe('3025-07-04T00:00:00.000Z');
    expect(moved.owedDayWork).toEqual([
      '3025-07-02T00:00:00.000Z',
      '3025-07-03T00:00:00.000Z',
    ]);
    expect(
      applyAuthoritativeStateToGuestCampaign(moved, stateOnDay(3)).owedDayWork,
    ).toEqual(moved.owedDayWork);
  });

  it('owes nothing for a day the host already saved, and never on a guest', () => {
    const saved = applyAuthoritativeStateToGuestCampaign(
      {
        ...campaignOn('3025-07-02T00:00:00.000Z'),
        coopSession: createHostCoopSession('ABC234', 'match-1'),
      },
      stateOnDay(1),
    );
    expect(saved.owedDayWork).toBeUndefined();
    const guest = applyAuthoritativeStateToGuestCampaign(
      {
        ...campaignOn('3025-07-02T00:00:00.000Z'),
        coopSession: createGuestCoopSession('match-1', 'ABC234'),
      },
      stateOnDay(2),
    );
    expect(guest.owedDayWork).toBeUndefined();
  });
});

describe('campaignDateFrom', () => {
  const at = (iso: string) => new Date(iso);
  const host = (currentDate: string, owedDayWork?: readonly string[]) => ({
    currentDate: at(currentDate),
    owedDayWork,
    coopSession: createHostCoopSession('ABC234', 'match-1'),
  });

  it.each([
    // The date is the UTC one, whatever the time of day or the reader's zone.
    ['3025-01-02T23:30:00.000Z', '3025-01-03T00:00:00.000Z', 1],
    ['3025-01-02T00:00:00.000Z', '3025-01-02T23:30:00.000Z', 0],
    // Over a change to daylight-saving time, and over a month.
    ['3025-03-08T06:30:00.000Z', '3025-03-10T06:30:00.000Z', 2],
    ['3025-01-31T00:00:00.000Z', '3025-02-01T00:00:00.000Z', 1],
  ])('moves the host from %s to %s, owing %s', (from, to, owed) => {
    const moved = campaignDateFrom(host(from), at(to));
    expect(moved.currentDate).toEqual(at(to));
    expect(moved.owedDayWork ?? []).toHaveLength(owed);
    // The same date once more adds nothing.
    expect(campaignDateFrom({ ...host(from), ...moved }, at(to))).toEqual(
      moved,
    );
  });

  it('keeps a later date and what is owed on it', () => {
    const owed = ['3025-01-01T00:00:00.000Z'];
    const later = host('3025-01-04T00:00:00.000Z', owed);
    expect(campaignDateFrom(later, at('3025-01-03T00:00:00.000Z'))).toEqual({
      currentDate: later.currentDate,
      owedDayWork: owed,
    });
  });
});
