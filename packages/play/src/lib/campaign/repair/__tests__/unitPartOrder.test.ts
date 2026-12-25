/**
 * An order for a part priced by the unit costs what the dearest open repair of
 * it costs, and is refused where no repair needs it.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IUnitMaxState } from '@/types/campaign/UnitCombatState';

import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';

import { orderableParts } from '../../acquisition/orderableParts';
import { companyPartPrice } from '../../contracts/employerSupport';
import { unitNewPrice } from '../../maxState/unitNewPrice';
import { forUnitOf, listPrice, unitPartOrder } from '../supplyPrice';

const design = (tonnage: number, type: string) => ({
  unitType: 'BattleMech',
  configuration: 'Biped',
  techBase: 'INNER_SPHERE',
  tonnage,
  engine: { type, rating: tonnage * 4 },
  gyro: { type: 'STANDARD' },
  cockpit: 'STANDARD',
  structure: { type: 'STANDARD' },
  armor: { type: 'STANDARD' },
  movement: { walk: 4, jump: 0 },
  heatSinks: { type: 'SINGLE', count: 10 },
  equipment: [],
  criticalSlots: { LEFT_ARM: ['Shoulder', 'Hatchet'] },
});

const light = design(25, 'FUSION');
const heavy = design(75, 'XL');

const limits = (unitId: string, source: object): IUnitMaxState => ({
  unitId,
  newPrice: unitNewPrice(source),
  maxArmorPerLocation: {},
  maxStructurePerLocation: {},
  maxAmmoPerBin: {},
});

const ticket = (unitId: string, partId: string) => ({
  ticketId: `${unitId}-${partId}`,
  unitId,
  kind: 'component' as const,
  location: 'center_torso',
  componentName: partId,
  expectedHours: 1,
  partsRequired: [{ partId, quantity: 1, matched: false }],
  source: 'combat' as const,
  matchId: 'm',
  createdAt: '3025-01-01T00:00:00.000Z',
  status: 'parts-needed' as const,
});

function campaign(...partIds: readonly (readonly [string, string])[]) {
  return {
    campaignType: 'mercenary',
    currentDate: new Date('3067-01-01T00:00:00.000Z'),
    options: createDefaultCampaignOptions(),
    missions: new Map(),
    repairQueue: partIds.map(([unitId, part]) => ticket(unitId, part)),
    unitMaxStates: {
      light: limits('light', light),
      heavy: limits('heavy', heavy),
    },
  } as unknown as ICampaign;
}

const engine = (source: object) => listPrice('component', 'Engine', source);

it('keeps the price of each part the unit alone prices', () => {
  const prices = unitNewPrice(heavy)?.partPrices;
  expect(prices?.engine).toBe(engine(heavy));
  expect(prices?.['standard-armor']).toBeGreaterThan(0);
  expect(prices?.['internal-structure-left-arm']).toBeGreaterThan(0);
  expect(prices?.hatchet).toBeGreaterThan(0);
  expect(prices).not.toHaveProperty('shoulder');
});

it('orders at the price of the dearest open repair that needs the part', () => {
  const both = campaign(['light', 'Engine'], ['heavy', 'Engine']);
  expect(companyPartPrice(both, 'Engine', 1)).toBe(Math.round(engine(heavy)));
  expect(companyPartPrice(campaign(['light', 'Engine']), 'Engine', 1)).toBe(
    Math.round(engine(light)),
  );
});

it('refuses and leaves off the list a part no open repair needs', () => {
  const idle = campaign();
  expect(unitPartOrder(idle, 'Engine').refusal).toContain('from the repair');
  expect(unitPartOrder(idle, 'standard-armor-pt').refusal).toBeDefined();
  const listed = (of: ICampaign) =>
    orderableParts(of).map(({ partId }) => partId);
  expect(listed(idle)).not.toContain('hatchet');
  expect(listed(campaign(['heavy', 'Hatchet']))).toContain('hatchet');
  expect(listed(idle)).toContain('medium-laser');
});

it('keeps the stand-in where neither an order nor a repair has a price', () => {
  const hip = campaign(['heavy', 'Shoulder']);
  expect(unitPartOrder(hip, 'Shoulder')).toEqual({});
  expect(companyPartPrice(hip, 'Shoulder', 1)).toBe(10_000);
});

it('keeps the stand-in in a save without part prices', () => {
  const old = { ...campaign(), unitMaxStates: {} };
  expect(unitPartOrder(old, 'Engine')).toEqual({});
  expect(companyPartPrice(old, 'Engine', 1)).toBe(10_000);
});

it('records which weight an ordered actuator is for', () => {
  const both = campaign(['light', 'Hand Actuator'], ['heavy', 'Hand Actuator']);
  expect(forUnitOf(both, 'Hand Actuator')).toEqual({ unitTonnage: 75 });
  const free = {
    ...both,
    options: { ...both.options, payForRepairs: false },
  };
  expect(forUnitOf(free, 'Hand Actuator')).toEqual({ unitTonnage: 75 });
  expect(forUnitOf(campaign(['heavy', 'Engine']), 'Engine')).toEqual({});
  expect(forUnitOf(campaign(), 'Hand Actuator')).toEqual({});
});
