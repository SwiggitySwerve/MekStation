/** The server co-op host judges a journey against the saved campaign. */
import Database from 'better-sqlite3';

import type { ICampaign } from '@/types/campaign/Campaign';

import { createDefaultStanding } from '@/lib/campaign/factionStanding/standingService';
import { serializeCampaign } from '@/lib/campaign/persistence/serializeCampaign';
import { loadStarMap } from '@/lib/starmap/starMap';
import { createCampaign } from '@/types/campaign/Campaign';

import { sourceRowMarketIntentContext } from '../campaignSourceMarketContext';

beforeAll(loadStarMap);

it('closes the systems of a faction that outlawed the saved company', () => {
  const db = new Database(':memory:');
  db.exec('CREATE TABLE campaigns (id TEXT, version INTEGER, payload TEXT)');
  const campaign = {
    ...createCampaign('Saved Company', 'Davion'),
    currentDate: new Date('3025-01-01T00:00:00.000Z'),
    currentSystemId: 'terra',
    factionStandings: {
      Kurita: { ...createDefaultStanding('Kurita'), regard: -50 },
    },
  };
  db.prepare('INSERT INTO campaigns VALUES (?, 1, ?)').run(
    'saved',
    JSON.stringify({ body: serializeCampaign(campaign) }),
  );
  const context = sourceRowMarketIntentContext('saved', () => db);

  expect(context.journeyClosed?.('luthien')).toBe(true);
  expect(context.journeyClosed?.('new-avalon')).toBe(false);
  expect(
    sourceRowMarketIntentContext('unsaved', () => db).journeyClosed?.(
      'luthien',
    ),
  ).toBe(false);
  db.close();
});

it.each([
  [undefined, 40_000],
  [true, 40_000],
  [false, 0],
])(
  'prices a hire by the saved payForRecruitment %s',
  (payForRecruitment, cost) => {
    const db = new Database(':memory:');
    db.exec('CREATE TABLE campaigns (id TEXT, version INTEGER, payload TEXT)');
    const saved = createCampaign('Saved Company', 'Davion');
    const campaign = {
      ...saved,
      options: { ...saved.options, payForRecruitment },
      personnelMarket: [
        {
          id: 'recruit-1',
          name: 'Ada',
          hireCost: 40_000,
          expirationDate: '9999-01-01',
        },
      ],
    };
    db.prepare('INSERT INTO campaigns VALUES (?, 1, ?)').run(
      'saved',
      JSON.stringify({
        body: {
          ...serializeCampaign(campaign as ICampaign),
          rosterProjection: {
            campaignId: campaign.id,
            units: [],
            pilots: [],
            missions: [],
            activeMissionId: null,
            missionCount: 0,
          },
        },
      }),
    );
    const context = sourceRowMarketIntentContext('saved', () => db);

    expect(context.personnelOffer?.('recruit-1')).toMatchObject({
      hireCost: cost,
    });
    db.close();
  },
);
