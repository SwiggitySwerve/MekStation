/**
 * What a hire leaves in the saved campaign, through the command route and
 * through a live co-op room: the payment under the offer's own id and the
 * recruit, once each, and what later commands and saves make of them. The
 * room's host reads the saved market as the production registry binds it.
 */

import type { SerializedCampaign } from '@/types/campaign/SerializedCampaign';

import { sourceRowMarketIntentContext } from '@/lib/campaign/authority/campaignSourceMarketContext';
import { readCampaign } from '@/services/campaignPersistence/CampaignPersistenceService';
import { getSQLiteService } from '@/services/persistence/SQLiteService';

import {
  createJournalNative,
  disjointCampaign,
  eventTypes,
  fixtureOffer,
  intentOf,
  openCoopHost,
  postCommand,
  putAtCurrentVersion,
  replayed,
  seatedCaller,
  storedRow,
  useTempCampaignDatabase,
} from './campaignJournalEffectsFixture';

const ANNA = {
  ...fixtureOffer('anna', 'Anna'),
  skills: { gunnery: 3, piloting: 4 },
};
const BORIS = fixtureOffer('boris', 'Boris');

type Initial = NonNullable<Parameters<typeof createJournalNative>[1]>;

/** The saved record as it is now. */
function saved(id: string): SerializedCampaign {
  const read = readCampaign(id);
  if (read.kind !== 'ok') throw new Error(read.kind);
  return read.record;
}

/** The people, the payments for hires, the offers and the money of the record. */
function hiresIn(id: string) {
  const { finances, personnelMarket, rosterProjection } = saved(id).body;
  return {
    people: rosterProjection?.pilots.map(({ pilotId }) => pilotId),
    paid: finances.transactions
      .filter((entry) => entry.id.startsWith('tx-hire-'))
      .map((entry) => [entry.id, entry.amount]),
    offers: personnelMarket?.map((offer) => offer.id),
    balance: finances.balance,
  };
}

/** Saves the record with `change` made to its body, as the host's page does. */
async function save(
  id: string,
  change: (body: SerializedCampaign['body']) => object = () => ({}),
): Promise<number> {
  const record = saved(id);
  const body = { ...record.body, ...change(record.body) };
  return (await putAtCurrentVersion({ ...record, body })).status;
}

/** A campaign with Anna and Boris on offer, unless `initial` says otherwise. */
async function campaignWith(id: string, initial: Initial = {}) {
  const { record } = await createJournalNative(id, {
    personnelMarket: [ANNA, BORIS],
    ...initial,
  });
  return record;
}

/** A live room on the record; `beforeAppend` runs ahead of each commit. */
async function roomOn(
  record: SerializedCampaign,
  beforeAppend?: () => Promise<unknown>,
) {
  const { campaignId: id } = record;
  const host = await openCoopHost(
    record,
    sourceRowMarketIntentContext(id, () => getSQLiteService().getDatabase()),
  );
  if (beforeAppend) {
    const { eventStore } = host as unknown as {
      eventStore: Required<
        Pick<
          import('@/lib/campaign/sync/JournalCampaignEventStore').JournalCampaignEventStore,
          'appendCommandBatch'
        >
      >;
    };
    const append = eventStore.appendCommandBatch;
    eventStore.appendCommandBatch = async (...batch) => {
      await beforeAppend();
      return append(...batch);
    };
  }
  return {
    hire: async (offerId: string, press = 'press') => {
      const result = await host.applyHostIntent(
        intentOf(id, `${press}-${offerId}`, 'HireOffer', { offerId }),
      );
      return result.ok ? 'hired' : result.reason;
    },
    spend: async () => {
      const result = await host.applyHostIntent(
        intentOf(id, 'spend', 'SpendFunds', { amount: 1_000, reason: 'Ammo' }),
      );
      expect(result.ok).toBe(true);
    },
  };
}

/** The command route, answering in the words of the room. */
async function routeOn({ campaignId: id }: SerializedCampaign) {
  const wire = await seatedCaller(id);
  const post = async (
    key: string,
    kind: 'HireOffer' | 'SpendFunds',
    payload: object,
  ) =>
    (
      await postCommand(
        id,
        { intent: intentOf(id, key, kind, payload), commandId: `cmd-${key}` },
        wire,
      )
    ).json;
  return {
    hire: async (offerId: string, press = 'press') => {
      const answer = await post(`${press}-${offerId}`, 'HireOffer', {
        offerId,
      });
      return ['committed', 'duplicate'].includes(String(answer.kind))
        ? 'hired'
        : String(answer.reason);
    },
    spend: async () => {
      const amount = { amount: 1_000, reason: 'Ammo' };
      expect((await post('spend', 'SpendFunds', amount)).kind).toBe(
        'committed',
      );
    },
  };
}

const DOORS = [
  ['the command route', routeOn],
  ['a live room', roomOn],
] as const;

describe('a hire in the saved campaign', () => {
  useTempCampaignDatabase('hired-recruit-');

  describe.each(DOORS)('through %s', (_door, open) => {
    it('is paid under the id of its offer and brings the recruit', async () => {
      const record = await campaignWith('hire');
      const door = await open(record);

      expect(await door.hire('anna')).toBe('hired');

      const { body, version } = saved('hire');
      expect(version).toBe(record.version + 1);
      expect(body.finances).toEqual({
        ...record.body.finances,
        balance: record.body.finances.balance - 12_000,
        transactions: [
          ...record.body.finances.transactions,
          {
            id: 'tx-hire-anna',
            type: 'expense',
            amount: 12_000,
            date: record.body.currentDate,
            description: 'Hired Anna (Pilot)',
          },
        ],
      });
      expect(body.personnelMarket?.map(({ id }) => id)).toEqual(['boris']);
      expect(body.rosterProjection).toEqual({
        ...record.body.rosterProjection,
        pilots: [
          expect.objectContaining({
            pilotId: 'hired-anna',
            pilotName: 'Anna',
            primaryRole: 'Pilot',
            experienceLevel: 'regular',
            hireDate: record.body.currentDate,
            statblockData: { name: 'Anna', gunnery: 3, piloting: 4 },
          }),
        ],
      });
      expect((await replayed('hire')).balance).toBe(body.finances.balance);
    });

    it('happens once, however often it is asked for', async () => {
      const door = await open(await campaignWith('again'));
      await door.hire('anna');
      const after = saved('again');

      expect(await door.hire('anna')).toBe('hired');
      expect(await door.hire('anna', 'second')).not.toBe('hired');
      expect(saved('again')).toEqual(after);
    });

    it('costs nothing in a campaign that does not pay for hiring', async () => {
      const { options } = disjointCampaign('free');
      const record = await campaignWith('free', {
        options: { ...options, payForRecruitment: false },
      });
      const door = await open(record);

      expect(await door.hire('anna')).toBe('hired');
      expect(hiresIn('free')).toEqual({
        people: ['hired-anna'],
        paid: [],
        offers: ['boris'],
        balance: record.body.finances.balance,
      });
    });

    it('keeps two recruits of the same price apart', async () => {
      const record = await campaignWith('two');
      const door = await open(record);

      // The second offer of the list first, so the price cannot pick it.
      expect(await door.hire('boris')).toBe('hired');
      expect(hiresIn('two').offers).toEqual(['anna']);
      expect(await door.hire('anna')).toBe('hired');
      expect(hiresIn('two')).toEqual({
        people: ['hired-boris', 'hired-anna'],
        paid: [
          ['tx-hire-boris', 12_000],
          ['tx-hire-anna', 12_000],
        ],
        offers: [],
        balance: record.body.finances.balance - 24_000,
      });
    });

    it('records the amount that was taken for a price with a fraction', async () => {
      const record = await campaignWith('fraction', {
        personnelMarket: [{ ...ANNA, hireCost: 12_000.4 }],
      });
      const door = await open(record);

      expect(await door.hire('anna')).toBe('hired');
      expect(hiresIn('fraction')).toMatchObject({
        paid: [['tx-hire-anna', 12_000]],
        balance: record.body.finances.balance - 12_000,
      });
    });

    it('takes the offer as the last save left it', async () => {
      const record = await campaignWith('changed');
      expect(
        await save('changed', () => ({
          personnelMarket: [{ ...ANNA, name: 'Anya', hireCost: 15_000 }],
        })),
      ).toBe(200);
      const door = await open(saved('changed'));

      expect(await door.hire('boris')).toBe('offer-not-found');
      expect(await door.hire('anna')).toBe('hired');
      expect(hiresIn('changed')).toEqual({
        people: ['hired-anna'],
        paid: [['tx-hire-anna', 15_000]],
        offers: [],
        balance: record.body.finances.balance - 15_000,
      });
      expect(saved('changed').body.rosterProjection?.pilots[0].pilotName).toBe(
        'Anya',
      );
    });

    it('is refused before anything is taken while the save has no roster', async () => {
      const { body } = await campaignWith('no-roster');
      expect(
        await save('no-roster', () => ({ rosterProjection: undefined })),
      ).toBe(200);
      const before = saved('no-roster');
      const events = eventTypes('no-roster');
      const door = await open(before);

      expect(await door.hire('anna')).toBe('offer-source-unavailable');
      expect(saved('no-roster')).toEqual(before);
      expect(eventTypes('no-roster')).toEqual(events);

      // Its owner's page saves the company, and the same order goes through.
      const company = body.rosterProjection!;
      expect(company.units).not.toEqual([]);
      expect(
        await save('no-roster', () => ({ rosterProjection: company })),
      ).toBe(200);
      const next = await open(saved('no-roster'));
      expect(await next.hire('anna', 'second')).toBe('hired');
      expect(hiresIn('no-roster')).toEqual({
        people: ['hired-anna'],
        paid: [['tx-hire-anna', 12_000]],
        offers: ['boris'],
        balance: body.finances.balance - 12_000,
      });
      expect(saved('no-roster').body.rosterProjection?.units).toEqual(
        company.units,
      );
    });

    it('takes every copy of its offer off the market', async () => {
      const door = await open(
        await campaignWith('copies', {
          personnelMarket: [ANNA, BORIS, { ...ANNA, hireCost: 1 }],
        }),
      );

      expect(await door.hire('anna')).toBe('hired');
      expect(hiresIn('copies')).toMatchObject({
        people: ['hired-anna'],
        paid: [['tx-hire-anna', 12_000]],
        offers: ['boris'],
      });
    });

    it('replaces an entry the roster already has for the person', async () => {
      await campaignWith('known');
      const stray = { pilotId: 'hired-anna', pilotName: 'Stray' };
      expect(
        await save('known', ({ rosterProjection }) => ({
          rosterProjection: { ...rosterProjection, pilots: [stray] },
        })),
      ).toBe(200);
      const door = await open(saved('known'));

      expect(await door.hire('anna')).toBe('hired');
      expect(
        saved('known').body.rosterProjection?.pilots.map(
          ({ pilotName }) => pilotName,
        ),
      ).toEqual(['Anna']);
    });

    it('outlasts the next command and the next save', async () => {
      const door = await open(await campaignWith('later'));
      await door.hire('anna');
      const { balance, ...hired } = hiresIn('later');
      expect(hired).toMatchObject({
        people: ['hired-anna'],
        paid: [['tx-hire-anna', 12_000]],
      });

      await door.spend();
      expect(hiresIn('later')).toEqual({ ...hired, balance: balance - 1_000 });
      expect(await save('later')).toBe(200);
      expect(hiresIn('later')).toEqual({ ...hired, balance: balance - 1_000 });
      expect((await replayed('later')).pilots).toHaveProperty('hired-anna');
    });

    it('does not bring back a recruit who has left', async () => {
      const door = await open(await campaignWith('gone'));
      await door.hire('anna');
      expect(
        await save('gone', ({ rosterProjection }) => ({
          rosterProjection: { ...rosterProjection, pilots: [] },
        })),
      ).toBe(200);

      await door.spend();
      expect(hiresIn('gone')).toMatchObject({
        people: [],
        paid: [['tx-hire-anna', 12_000]],
      });
    });
  });

  it.each([
    ['the offer', { personnelMarket: [BORIS] }],
    ['the roster', { rosterProjection: undefined }],
  ])(
    'takes no money in a room when the row lacks %s at the commit',
    async (what, lost) => {
      const id = `lacks-${what.slice(4)}`;
      const record = await campaignWith(id);
      const room = await roomOn(record, async () => {
        // Not a save, which would move the log and refuse the order by itself.
        const { body, ...rest } = saved(id);
        getSQLiteService()
          .getDatabase()
          .prepare('UPDATE campaigns SET payload = ? WHERE id = ?')
          .run(JSON.stringify({ ...rest, body: { ...body, ...lost } }), id);
      });

      await expect(room.hire('anna')).rejects.toThrow('hire');
      expect(hiresIn(id)).toMatchObject({
        paid: [],
        balance: record.body.finances.balance,
      });
      expect(await replayed(id)).toMatchObject({
        pilots: {},
        balance: record.body.finances.balance,
      });
    },
  );

  it('takes no money in a room whose saved row does not follow the log', async () => {
    const record = await campaignWith('apart');
    const room = await roomOn(record);
    getSQLiteService()
      .getDatabase()
      .prepare('DELETE FROM campaign_authority_migration')
      .run();

    await expect(room.hire('anna')).rejects.toThrow('hire');
    expect(saved('apart')).toEqual(record);
    expect((await replayed('apart')).pilots).toEqual({});
  });

  it('takes no money in a room whose campaign is deleted before the commit', async () => {
    const room = await roomOn(await campaignWith('deleted'), async () => {
      getSQLiteService().getDatabase().prepare('DELETE FROM campaigns').run();
    });

    await expect(room.hire('anna')).rejects.toThrow('hire');
    expect((await replayed('deleted')).pilots).toEqual({});
  });

  it.each([
    ['repriced', [{ ...ANNA, hireCost: 90_000 }, BORIS]],
    ['removed', [BORIS]],
  ])(
    'is refused by the room when a save %s the offer after it was read',
    async (what, personnelMarket) => {
      const id = `race-${what}`;
      const record = await campaignWith(id);
      const room = await roomOn(record, async () => {
        expect(await save(id, () => ({ personnelMarket }))).toBe(200);
      });

      expect(await room.hire('anna')).not.toBe('hired');
      expect(storedRow(id).version).toBe(record.version + 1);
      expect(hiresIn(id)).toEqual({
        people: [],
        paid: [],
        offers: personnelMarket.map((offer) => offer.id),
        balance: record.body.finances.balance,
      });
      expect((await replayed(id)).pilots).toEqual({});
    },
  );
});
