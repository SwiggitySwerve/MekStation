/**
 * A gyro, cockpit or frame that a refit took off does the whole job on a unit
 * of the same kind.
 */
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRosterUnitProjection } from '@/types/campaign/RosterUnitProjection';
import type { IUnitCombatState } from '@/types/campaign/UnitCombatState';

import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';

import { storedParts } from '../../markets/partSale';
import { unitNewPrice } from '../../maxState/unitNewPrice';
import { partIdFor } from '../../partIdentity';
import { consumeRequiredParts, hasRequiredParts } from '../../partsInventory';
import { soloWorkshopOrders } from '../../recovery/soloWorkshop';
import { partsNeeded } from '../partsNeeded';
import { buildTicketsFromUnitState } from '../repairQueueBuilder';

const design = {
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
};
const maxState = {
  unitId: 'u1',
  maxArmorPerLocation: {},
  maxStructurePerLocation: { center_torso: 16, left_arm: 8 },
  maxAmmoPerBin: {},
  newPrice: unitNewPrice(design)!,
};
const GYRO = 'Standard Gyro (2 Tons)';
const ARM = 'Left Arm Frame (50 Tons, Standard)';

const lot = (partName: string, quantity = 1): IPartsInventoryItem => ({
  inventoryId: `lot-${partName}`,
  partId: partIdFor(partName),
  partName,
  quantity,
  source: 'refit',
  acquiredAt: '3025-01-01T00:00:00.000Z',
});

const damaged = (left_arm: number, gyro = false): IUnitCombatState => ({
  unitId: 'u1',
  currentArmorPerLocation: {},
  currentStructurePerLocation: { center_torso: 16, left_arm },
  destroyedLocations: left_arm ? [] : ['left_arm'],
  destroyedComponents: gyro
    ? [
        {
          location: 'center_torso',
          slot: 3,
          componentType: 'gyro',
          name: 'Gyro',
          destroyedAt: 'm1',
        },
      ]
    : [],
  heatEnd: 0,
  ammoRemaining: {},
  combatReady: true,
  lastCombatOutcomeId: null,
  lastUpdated: null,
});
const tickets = (state: IUnitCombatState, limits: object = maxState) =>
  buildTicketsFromUnitState({
    state,
    maxState: limits as typeof maxState,
    matchId: 'm1',
    createdAt: '3025-01-01T00:00:00.000Z',
  });

it('names a unit file’s own gyro, cockpit and frame', () => {
  expect(maxState.newPrice.spares).toEqual({
    gyro: GYRO,
    cockpit: 'Standard Cockpit',
    frame: 'Frame (50 Tons, Standard)',
    armor: 'standard-armor-pt',
  });
});

const STEALTH = 'Stealth Armor Points';

it('uses armor points of the unit’s own type first, if there are enough', () => {
  const stealthy = unitNewPrice({
    ...design,
    armor: { type: 'STEALTH', allocation: {} },
  })!;
  const hit = { ...damaged(8), currentArmorPerLocation: { left_arm: 4 } };
  const limits = { ...maxState, maxArmorPerLocation: { left_arm: 10 } };
  const [plain] = tickets(hit, limits);
  expect(plain!.partsRequired[0]).not.toHaveProperty('spare');
  const [repair] = tickets(hit, { ...limits, newPrice: stealthy });
  const left = (...lots: IPartsInventoryItem[]) =>
    consumeRequiredParts(lots, repair!.partsRequired).map(
      ({ partName, quantity }) => [partName, quantity],
    );
  const ordinary = lot('standard-armor-pt', 10);
  expect(left(ordinary, lot(STEALTH, 7))).toEqual([
    ['standard-armor-pt', 10],
    [STEALTH, 1],
  ]);
  expect(left(ordinary, lot(STEALTH, 5))).toEqual([
    ['standard-armor-pt', 4],
    [STEALTH, 5],
  ]);
  expect(hasRequiredParts([lot(STEALTH, 7)], plain!.partsRequired)).toBe(false);
});

it('replaces an actuator with one of the unit’s weight or of unknown weight', () => {
  const noHand = {
    ...damaged(8),
    destroyedComponents: [
      {
        location: 'left_arm',
        slot: 3,
        componentType: 'actuator' as const,
        name: 'Hand Actuator',
        destroyedAt: 'm1',
      },
    ],
  };
  const hand = (unitTonnage?: number): IPartsInventoryItem => ({
    ...lot('Hand Actuator'),
    inventoryId: `hand-${unitTonnage}`,
    ...(unitTonnage && { unitTonnage }),
  });
  const [repair] = tickets(noHand);
  const fits = (...lots: IPartsInventoryItem[]) =>
    hasRequiredParts(lots, repair!.partsRequired);
  expect(fits(hand(50))).toBe(true);
  expect(fits(hand(75))).toBe(false);
  // Salvage of older saves records no weight; it is used last.
  expect(fits(hand())).toBe(true);
  expect(
    consumeRequiredParts([hand(), hand(50)], repair!.partsRequired),
  ).toEqual([hand()]);
  expect(partsNeeded([repair!], [hand(75)], undefined)).toMatchObject([
    { partName: 'Hand Actuator (50 Tons)', quantity: 1 },
  ]);
  // A ticket of an older save asks for no weight and takes any.
  const { upkeep: _, ...unweighed } = maxState.newPrice;
  const [older] = tickets(noHand, { ...maxState, newPrice: unweighed });
  expect(hasRequiredParts([hand(75)], older!.partsRequired)).toBe(true);
});

it('replaces a gyro with one of its own kind and leaves others alone', () => {
  const [repair] = tickets(damaged(8, true));
  const fits = (name: string) =>
    hasRequiredParts([lot(name)], repair!.partsRequired);
  expect(fits(GYRO)).toBe(true);
  expect(fits('Standard Gyro (3 Tons)')).toBe(false);
  expect(fits('XL Gyro (1 Tons)')).toBe(false);
  // One bought without a kind still fits, and is used last.
  expect(fits('Gyro')).toBe(true);
  expect(
    consumeRequiredParts([lot('Gyro'), lot(GYRO)], repair!.partsRequired).map(
      ({ partName }) => partName,
    ),
  ).toEqual(['Gyro']);
});

it('replaces only a lost arm with a frame, once', () => {
  const [lost] = tickets(damaged(0));
  const [hurt] = tickets(damaged(3));
  expect(hasRequiredParts([lot(ARM)], lost!.partsRequired)).toBe(true);
  expect(hasRequiredParts([lot(ARM)], hurt!.partsRequired)).toBe(false);
  expect(consumeRequiredParts([lot(ARM)], lost!.partsRequired)).toEqual([]);
  const other = { ...lost!, ticketId: 'other', unitId: 'u2' };
  expect(partsNeeded([lost!, other], [lot(ARM)], undefined)).toMatchObject([
    { partId: 'internal-structure-left-arm', quantity: 8 },
  ]);
});

it('asks as before for a unit whose kinds are not recorded', () => {
  const { spares: _, ...newPrice } = maxState.newPrice;
  const old = tickets(damaged(0, true), { ...maxState, newPrice });
  expect(old).toHaveLength(2);
  for (const ticket of old)
    expect(ticket.partsRequired[0]).not.toHaveProperty('spare');
});

it('keeps a needed spare off the sale list and fits it in the workshop', () => {
  const state = damaged(0, true);
  const campaign = {
    currentDate: new Date('3025-03-01T00:00:00.000Z'),
    options: createDefaultCampaignOptions(),
    repairQueue: tickets(state),
    unitCombatStates: { u1: state },
    unitMaxStates: { u1: maxState },
    partsInventory: [lot(ARM), lot(GYRO, 2)],
  } as unknown as ICampaign;
  expect(
    storedParts(campaign).map(({ partName, forSale }) => [partName, forSale]),
  ).toEqual([
    [ARM, 0],
    [GYRO, 1],
  ]);
  const [service] = soloWorkshopOrders(
    campaign,
    [{ unitId: 'u1', unitName: 'Test' } as IRosterUnitProjection],
    new Map([['u1', design]]),
  );
  expect(service).toMatchObject({
    cost: 0,
    stock: [
      { partId: partIdFor(ARM), use: 1, buy: 0 },
      { partId: partIdFor(GYRO), use: 1, buy: 0 },
    ],
  });
  expect(service!.workshop!.partsInventory).toEqual([lot(GYRO)]);
});
