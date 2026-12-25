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
  });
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
