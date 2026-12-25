/**
 * Giving up a unit on the Solo desk: one payment by the rules of any campaign,
 * nothing of the unit left, and its crew still in the company.
 */
import type { SoloMode } from '@/services/campaignPersistence/SoloCampaignStore';

import {
  readSoloSource,
  soloDatabase,
} from '@/lib/campaign/authority/soloAuthority';
import {
  restart,
  withSoloDatabase,
} from '@/lib/campaign/battle/__tests__/soloFixture';
import {
  enrollSeededCompany,
  freshAccess,
  operationSettings,
  saveProgress,
  twoUnitCompany,
} from '@/lib/campaign/battle/__tests__/soloOperationsFixture';
import { simulateSoloBattle } from '@/lib/campaign/battle/soloEncounter';
import {
  launchSoloOperation,
  prepareSoloOperation,
  soloOperationDesk,
} from '@/lib/campaign/battle/soloOperations';
import { applySoloBattle } from '@/lib/campaign/battle/soloSettlement';
import { SELL_UNITS_OFF } from '@/lib/campaign/markets/unitSale';

import { chooseSoloWreck, sellSoloUnit } from '../soloUnitSale';

withSoloDatabase();

type Access = ReturnType<typeof freshAccess>;

const body = (access: Access) =>
  readSoloSource(soloDatabase(), access).record.body;

function enroll(mode: SoloMode): Access {
  const access = freshAccess();
  enrollSeededCompany(access, mode, twoUnitCompany(), {
    currentDate: '3025-01-01T00:00:00.000Z',
    rngSeed: 3,
  });
  return access;
}

function priceOf(access: Access, unitId: string): number {
  const entry = soloOperationDesk(access).sales!.find(
    (one) => one.unitId === unitId,
  )!;
  if (!('quote' in entry)) throw new Error(entry.refusal);
  return entry.quote.price;
}

function sell(
  access: Access,
  unitId: string,
  price: number,
  expected = soloOperationDesk(access).head,
) {
  sellSoloUnit(access, { kind: 'Sell', expected, unitId, price });
}

function prepare(access: Access) {
  const desk = soloOperationDesk(access);
  return prepareSoloOperation(access, {
    ...operationSettings,
    commandId: 'open',
    expected: desk.head,
    offerId: desk.offers[0].id,
    forceId: desk.forces[0].id,
  });
}

/** The Atlas is a wreck without its frame, and the employer offers money. */
function wreckAtlas(access: Access) {
  saveProgress(access, (saved) => {
    const limits = saved.unitMaxStates!.alpha!;
    return {
      ...saved,
      unitCombatStates: {
        ...saved.unitCombatStates,
        alpha: {
          unitId: 'alpha',
          currentArmorPerLocation: limits.maxArmorPerLocation,
          currentStructurePerLocation: {
            ...limits.maxStructurePerLocation,
            center_torso: 0,
          },
          destroyedLocations: ['center_torso'],
          destroyedComponents: [],
          heatEnd: 0,
          ammoRemaining: {},
          combatReady: false,
          leftOnField: true,
        },
      } as unknown as typeof saved.unitCombatStates,
      battleLossOffers: [
        {
          matchId: 'match',
          contractId: 'contract',
          unitId: 'alpha',
          unitName: 'Atlas AS7-D',
          amount: 1_000_000,
        },
      ],
    };
  });
}

describe.each(['snapshot', 'journal'] as const)('%s campaign', (mode) => {
  it('sells a unit once and leaves nothing of it but its pilot', () => {
    const access = enroll(mode);
    const before = soloOperationDesk(access);
    const pilotId = before.units.find(({ unit }) => unit.unitId === 'alpha')!
      .unit.pilotId;
    const price = priceOf(access, 'alpha');
    expect(price).toBeGreaterThan(0);
    sell(access, 'alpha', price);
    restart();
    const after = soloOperationDesk(access);
    expect(after.balance).toBe(before.balance + price);
    expect(after.units.map(({ unit }) => unit.unitId)).toEqual(['bravo']);
    expect(after.forces.flatMap(({ unitIds }) => unitIds)).not.toContain(
      'alpha',
    );
    const pilot = after.pilots.find((one) => one.pilotId === pilotId)!;
    expect(pilot.assignedUnitId).toBeUndefined();
    expect(body(access).unitMaxStates).not.toHaveProperty('alpha');
    expect(after.transactions.at(-1)!.description).toBe('Sold Atlas AS7-D');

    sell(access, 'alpha', price, before.head);
    expect(soloOperationDesk(access)).toEqual(after);
  });

  it('refuses a wrong price, a sale switched off and an open deployment', () => {
    const access = enroll(mode);
    const price = priceOf(access, 'alpha');
    const refused = (amount: number, reason: string) => {
      const saved = body(access);
      expect(() => sell(access, 'alpha', amount)).toThrow(reason);
      expect(body(access)).toEqual(saved);
    };
    refused(price + 1, 'The price has changed');
    prepare(access);
    expect(soloOperationDesk(access)).not.toHaveProperty('sales');
    refused(price, '');

    const closed = enroll2(mode);
    saveProgress(closed, (saved) => ({
      ...saved,
      options: { ...saved.options, sellUnits: false },
    }));
    expect(soloOperationDesk(closed).sales![0]).toEqual({
      unitId: 'alpha',
      refusal: SELL_UNITS_OFF,
    });
    expect(() => sell(closed, 'alpha', price)).toThrow(SELL_UNITS_OFF);
  });

  it('sells a unit that has fought, and keeps its battle on record', async () => {
    const access = enroll(mode);
    const { session } = await launchSoloOperation(access, prepare(access));
    simulateSoloBattle(access, session.id, session.events.length);
    applySoloBattle(access, session.id);
    const offered = soloOperationDesk(access);
    for (const { unitId } of offered.wrecks ?? [])
      chooseSoloWreck(access, {
        kind: 'ChooseWreck',
        expected: soloOperationDesk(access).head,
        unitId,
        choice: 'wreck',
      });
    sell(access, 'alpha', priceOf(access, 'alpha'));
    const after = soloOperationDesk(access);
    expect(after.receipts).toHaveLength(1);
    expect(after.recovery!.some((one) => one.unitId === 'alpha')).toBe(false);
  });

  it('takes the money for a wreck once, or keeps it for a sale', () => {
    const choose = (access: Access, choice: 'money' | 'wreck') => {
      wreckAtlas(access);
      const before = soloOperationDesk(access);
      expect(before.wrecks).toHaveLength(1);
      expect(before.sales![0]).toHaveProperty('refusal');
      const send = () =>
        chooseSoloWreck(access, {
          kind: 'ChooseWreck',
          expected: before.head,
          unitId: 'alpha',
          choice,
        });
      send();
      const after = soloOperationDesk(access);
      send();
      expect(soloOperationDesk(access)).toEqual(after);
      expect(after.wrecks).toBeUndefined();
      return { before, after };
    };
    /** The other choice is no repeat of the saved one. */
    const refuse = (
      access: Access,
      choice: 'money' | 'wreck',
      unitId = 'alpha',
    ) => {
      const saved = body(access);
      const { head: expected } = soloOperationDesk(access);
      expect(() =>
        chooseSoloWreck(access, {
          kind: 'ChooseWreck',
          expected,
          unitId,
          choice,
        }),
      ).toThrow('This offer is no longer open.');
      expect(body(access)).toEqual(saved);
    };
    const taker = enroll(mode);
    const paid = choose(taker, 'money');
    expect(paid.after.balance).toBe(paid.before.balance + 1_000_000);
    expect(paid.after.units).toHaveLength(1);
    refuse(taker, 'wreck');
    refuse(taker, 'money', 'bravo');
    const keeper = enroll2(mode);
    const kept = choose(keeper, 'wreck');
    refuse(keeper, 'money');
    expect(kept.after.balance).toBe(kept.before.balance);
    expect(kept.after.sales![0]).toHaveProperty('quote.damaged', true);
  });
});

/** A second company in the same vault. */
function enroll2(mode: SoloMode): Access {
  const access = freshAccess('blue-thunder');
  const company = twoUnitCompany();
  enrollSeededCompany(
    access,
    mode,
    {
      ...company,
      selectedPilots: company.selectedPilots.map((one) => ({
        ...one,
        id: `b-${one.id}`,
      })),
      pilotAssignments: { alpha: 'b-p2', bravo: 'b-p1' },
    },
    { currentDate: '3025-01-01T00:00:00.000Z', rngSeed: 4 },
  );
  return access;
}
