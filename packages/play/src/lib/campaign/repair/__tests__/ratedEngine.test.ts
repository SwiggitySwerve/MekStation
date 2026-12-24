/**
 * A 'Mech asks for the engine of its own type, rating and tonnage; engines
 * stored without a rating still fit any unit.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type {
  IUnitCombatState,
  IUnitMaxState,
} from '@/types/campaign/UnitCombatState';

import {
  ratedEngine,
  ratedEngineName,
  ratedEnginePrice,
} from '@/lib/unit-cost/ratedEngine';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import { EngineType } from '@/types/construction/EngineType';

import { unitNewPrice } from '../../maxState/unitNewPrice';
import { partIdFor } from '../../partIdentity';
import { consumeRequiredParts, hasRequiredParts } from '../../partsInventory';
import { soloWorkshopOrders } from '../../recovery/soloWorkshop';
import { unitTargets } from '../../recovery/soloWorkshopTargets';
import { partsNeeded } from '../partsNeeded';
import { buildTicketsFromUnitState } from '../repairQueueBuilder';
import { orderedPartPrice, SUPPLY_RATES } from '../supplyPrice';

const RATED = 'Engine 200 Fusion (50 Tons)';

const max = (enginePart?: string): IUnitMaxState => ({
  unitId: 'u1',
  maxArmorPerLocation: {},
  maxStructurePerLocation: {},
  maxAmmoPerBin: {},
  newPrice: {
    cBills: 1,
    priceGroup: 'mech',
    ...(enginePart && { enginePart }),
  },
});

const damaged: IUnitCombatState = {
  unitId: 'u1',
  currentArmorPerLocation: {},
  currentStructurePerLocation: {},
  destroyedLocations: [],
  destroyedComponents: [
    {
      location: 'center_torso',
      slot: 0,
      componentType: 'engine',
      name: 'Engine',
      destroyedAt: 'm1',
    },
  ],
  heatEnd: 0,
  ammoRemaining: {},
  combatReady: true,
  lastCombatOutcomeId: null,
  lastUpdated: null,
};

const tickets = (limits: IUnitMaxState) =>
  buildTicketsFromUnitState({
    state: damaged,
    maxState: limits,
    matchId: 'm1',
    createdAt: '3025-01-01T00:00:00.000Z',
  });

const lot = (name: string): IPartsInventoryItem => ({
  inventoryId: `lot-${name}`,
  partId: partIdFor(name),
  partName: name,
  quantity: 1,
  source: 'acquisition',
  acquiredAt: '3025-01-01T00:00:00.000Z',
});

describe('rated engines', () => {
  const [rated] = tickets(max(RATED));
  const [plain] = tickets(max());

  it('names a design engine by rating, side, type and tonnage', () => {
    const design = {
      engine: { type: 'FUSION', rating: 200 },
      tonnage: 50,
      techBase: 'INNER_SPHERE',
    };
    expect(ratedEngineName(design)).toBe(RATED);
    const clanXl = ratedEngineName({
      ...design,
      engine: { type: 'XL', rating: 300 },
      techBase: 'CLAN',
    });
    expect(clanXl).toBe('Engine 300 Clan XL (50 Tons)');
    expect(ratedEngine(partIdFor(clanXl!))).toEqual({
      rating: 300,
      type: EngineType.XL_CLAN,
      clan: true,
      tonnage: 50,
    });
    expect(ratedEngineName({ ...design, engine: { type: 'FUSION' } })).toBe(
      undefined,
    );
  });

  it('keeps the engine part with the price of a design', () => {
    const price = unitNewPrice({
      engine: { type: 'FUSION', rating: 200 },
      tonnage: 50,
      techBase: 'INNER_SPHERE',
      unitType: 'BattleMech',
      structure: { type: 'STANDARD' },
      gyro: { type: 'STANDARD' },
      cockpit: 'STANDARD',
      movement: { walk: 4, jump: 0 },
      armor: { type: 'STANDARD', allocation: {} },
      criticalSlots: {},
      equipment: [],
    });
    expect(price?.enginePart).toBe(RATED);
  });

  it('asks for the plain engine when the rating is not known', () => {
    expect(rated!.partsRequired[0]!.partId).toBe(RATED);
    expect(plain!.partsRequired[0]!.partId).toBe('Engine');
  });

  it('takes the right engine and not a wrong one', () => {
    const fits = (name: string) =>
      hasRequiredParts([lot(name)], rated!.partsRequired);
    expect(fits(RATED)).toBe(true);
    expect(fits('Engine 250 Fusion (50 Tons)')).toBe(false);
    expect(fits('Engine 200 XL (50 Tons)')).toBe(false);
    expect(fits('Engine 200 Fusion (55 Tons)')).toBe(false);
    expect(fits('Engine 200 Clan Fusion (50 Tons)')).toBe(false);
    expect(fits('Engine')).toBe(true);
  });

  it('uses a rated engine before one without a rating', () => {
    const left = consumeRequiredParts(
      [lot('Engine'), lot(RATED)],
      rated!.partsRequired,
    );
    expect(left.map((item) => item.partName)).toEqual(['Engine']);
  });

  it('lets a ticket from before find a plain engine', () => {
    expect(hasRequiredParts([lot('Engine')], plain!.partsRequired)).toBe(true);
    const [target] = unitTargets(
      [plain!],
      'u1',
      damaged,
      max(RATED),
      new Set(),
      true,
    );
    expect(target!.blocked).toBeUndefined();
  });

  it('orders the rated engine by name, which arrives and is used', () => {
    const [need] = partsNeeded([rated!], [], undefined);
    expect(need).toMatchObject({ partName: RATED, quantity: 1 });
    const delivered = lot(need!.partName);
    expect(delivered.partId).toBe(need!.partId);
    expect(partsNeeded([rated!], [delivered], undefined)).toEqual([]);
    expect(consumeRequiredParts([delivered], rated!.partsRequired)).toEqual([]);
  });

  it('counts one plain engine for one repair only', () => {
    const needs = partsNeeded([rated!, plain!], [lot('Engine')], undefined);
    expect(needs.map((need) => need.partName)).toEqual([RATED]);
  });

  it('quotes the workshop from a rated engine first, then a plain one', () => {
    const campaign = {
      currentDate: new Date('3025-03-01T00:00:00.000Z'),
      options: createDefaultCampaignOptions(),
      repairQueue: [rated!],
      unitCombatStates: { u1: damaged },
      unitMaxStates: { u1: max(RATED) },
      partsInventory: [lot('Engine')],
    } as unknown as ICampaign;
    const [service] = soloWorkshopOrders(
      campaign,
      [{ unitId: 'u1', unitName: 'Test' } as IRosterUnitProjection],
      new Map([['u1', {}]]),
    );
    expect(service).toMatchObject({
      cost: 0,
      stock: [{ partId: RATED, available: 1, use: 1, buy: 0 }],
    });
    expect(service!.workshop!.partsInventory).toEqual([]);
  });

  it('prices a rated engine by the unit cost engine rule', () => {
    const options = createDefaultCampaignOptions();
    // 5,000 x 200 rating x 50 tons / 75.
    expect(ratedEnginePrice(RATED)).toBeCloseTo(666_666.67, 1);
    expect(orderedPartPrice(options, RATED, 3)).toBe(2_000_000);
    expect(orderedPartPrice(options, 'Engine', 1)).toBe(SUPPLY_RATES.component);
  });
});
