/** A limb a battle blew off whole goes back on; a destroyed one is rebuilt. */
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { createDefaultCampaignOptions } from '@/types/campaign/Campaign';
import {
  createInitialCombatState,
  type IUnitCombatState,
} from '@/types/campaign/UnitCombatState';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';

import hunchback from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Hunchback HBK-4G.json';
import { battleCondition } from '../../battle/battleCondition';
import { unitMaxStateFromAdapted } from '../../maxState/unitMaxStateResolver';
import { applyUnitDelta } from '../../processors/postBattleProcessor.helpers';
import { repairProgressProcessor } from '../../processors/repairProgressProcessor';
import { soloWorkshopOrders } from '../../recovery/soloWorkshop';
import { classifyDamageLevel } from '../../salvage/salvageEngine';
import { withLimbsLeftBehind } from '../blownOffLimb';
import { structurePartOf } from '../locationParts';
import { buildTicketsFromUnitState } from '../repairQueueBuilder';
import { subtractOutstandingRepairWork } from '../repairQueueBuilder.reconcile';
import { applyCompletedRepair } from '../repairTicketLifecycle';
import { correctUnitCondition } from '../unitConditionCorrection';

const BLOWN_OFF_LIMB = 'Blown-Off Limb';
const NOW = '3025-01-05T00:00:00.000Z';
const design = adaptUnitFromData(hunchback as never);
const limits = unitMaxStateFromAdapted('unit-1', design);
const { left_arm: STRUCTURE } = limits.maxStructurePerLocation;
const WHOLE = createInitialCombatState({
  unitId: 'unit-1',
  armorPerLocation: limits.maxArmorPerLocation,
  structurePerLocation: limits.maxStructurePerLocation,
  ammoPerBin: limits.maxAmmoPerBin,
});

/** A battle that took the left arm off with this much structure left. */
const armOff = (structure: number): IUnitCombatDelta => ({
  unitId: 'unit-1',
  side: GameSide.Player,
  destroyed: false,
  finalStatus: UnitFinalStatus.Crippled,
  armorRemaining: { ...WHOLE.currentArmorPerLocation, left_arm: 0 },
  internalsRemaining: {
    ...WHOLE.currentStructurePerLocation,
    left_arm: structure,
  },
  destroyedLocations: ['left_arm'],
  destroyedComponents: [],
  heatEnd: 0,
  ammoRemaining: WHOLE.ammoRemaining,
  pilotState: {
    conscious: true,
    wounds: 0,
    killed: false,
    finalStatus: PilotFinalStatus.Active,
  },
});

const after = (delta: IUnitCombatDelta, before = WHOLE): IUnitCombatState =>
  applyUnitDelta(before, delta, 'match-1', NOW, false, undefined, limits);
const ticketsFor = (state: IUnitCombatState) =>
  buildTicketsFromUnitState({
    state,
    maxState: limits,
    matchId: 'match-1',
    createdAt: NOW,
  });
const repaired = (state: IUnitCombatState, ticket: IRepairTicket) =>
  applyCompletedRepair(state, ticket, limits, NOW);
const named = (tickets: readonly IRepairTicket[], name: string) =>
  tickets.find(({ componentName, kind }) => (componentName ?? kind) === name)!;

it('goes back on in three hours without a part, with all that was in it', () => {
  const tickets = ticketsFor(after(armOff(STRUCTURE)));
  expect(named(tickets, BLOWN_OFF_LIMB)).toMatchObject({
    location: 'left_arm',
    expectedHours: 3,
    partsRequired: [],
  });
  expect(tickets.map((each) => each.componentName ?? each.kind)).toEqual([
    'armor',
    BLOWN_OFF_LIMB,
  ]);
});

it('is rebuilt with a new laser and actuators when the field was lost', () => {
  const tickets = ticketsFor(after(withLimbsLeftBehind(armOff(STRUCTURE))));
  expect(tickets.map((each) => each.componentName ?? each.kind)).toEqual([
    'armor',
    'structure',
    'Upper Arm Actuator',
    'Lower Arm Actuator',
    'Hand Actuator',
    'Medium Laser',
  ]);
});

it('takes 200 minutes when it is the head', () => {
  const { left_arm: _arm, ...others } = WHOLE.currentStructurePerLocation;
  const state = after({
    ...armOff(0),
    internalsRemaining: { ...others, left_arm: STRUCTURE },
    destroyedLocations: ['head'],
  });
  const ticket = named(ticketsFor(state), 'Blown-Off Head');
  expect(ticket).toMatchObject({ location: 'head', partsRequired: [] });
  expect(ticket.expectedHours * 60).toBeCloseTo(200);
  expect(repaired(state, ticket).destroyedLocations).toEqual([]);
});

it('is rebuilt when the result says nothing is left of it', () => {
  const tickets = ticketsFor(after(armOff(0)));
  expect(named(tickets, BLOWN_OFF_LIMB)).toBeUndefined();
  expect(named(tickets, 'structure').pointsToRestore).toBe(STRUCTURE);
});

it('stays off until that work is done, whatever else is repaired', () => {
  const state = after(armOff(STRUCTURE - 2));
  const tickets = ticketsFor(state);
  const mended = repaired(state, named(tickets, 'structure'));
  expect(mended.currentStructurePerLocation.left_arm).toBe(STRUCTURE);
  expect(mended.destroyedLocations).toEqual(['left_arm']);
  const back = repaired(mended, named(tickets, BLOWN_OFF_LIMB));
  expect(back.destroyedLocations).toEqual([]);
  expect(back.currentStructurePerLocation.left_arm).toBe(STRUCTURE);
});

it('is not in the next battle, which leaves its repair as it was', () => {
  const state = after(armOff(STRUCTURE - 2));
  const opening = battleCondition(design, {
    name: 'Hunchback',
    state,
    pilotWounds: 0,
  });
  expect(opening.destroyedLocations).toEqual(['left_arm']);
  expect(opening.structure.left_arm).toBe(0);
  const next = after({ ...armOff(0), openingCondition: opening }, state);
  expect(next.currentStructurePerLocation.left_arm).toBe(STRUCTURE - 2);
  expect(
    ticketsFor(subtractOutstandingRepairWork(next, limits, ticketsFor(state))),
  ).toEqual([]);
});

it('is not on the list for an arm shot to nothing whose repair is still open', () => {
  const state = after(armOff(0));
  const open = ticketsFor(state).filter(({ kind }) => kind === 'structure');
  const rest = ticketsFor(subtractOutstandingRepairWork(state, limits, open));
  expect(named(rest, BLOWN_OFF_LIMB)).toBeUndefined();
  expect(named(rest, 'Medium Laser')).toBeDefined();
});

/** The left torso is destroyed, and the arm that went with it is as given. */
const torsoGone = (arm: number): IUnitCombatState => {
  const delta = armOff(arm);
  return after({
    ...delta,
    internalsRemaining: { ...delta.internalsRemaining, left_torso: 0 },
    destroyedLocations: ['left_torso', 'left_arm'],
  });
};
const structureParts = ['left_arm', 'left_torso'].map(
  (place): IPartsInventoryItem => ({
    inventoryId: place,
    partId: structurePartOf(place),
    partName: 'Structure',
    quantity: 100,
    source: 'acquisition',
    acquiredAt: NOW,
  }),
);
const shop = (state: IUnitCombatState, repairQueue: readonly IRepairTicket[]) =>
  ({
    id: 'campaign',
    currentDate: new Date(NOW),
    options: createDefaultCampaignOptions(),
    unitCombatStates: { 'unit-1': state },
    unitMaxStates: { 'unit-1': limits },
    repairQueue,
    partsInventory: structureParts,
  }) as never;

it.each([
  ['blown-off arm goes back on', STRUCTURE, BLOWN_OFF_LIMB],
  ['destroyed arm is rebuilt', 0, 'structure'],
])('a %s only after its side torso', (_what, arm, work) => {
  const state = torsoGone(arm);
  const at = (place: string, name: string) =>
    ticketsFor(state).find(
      ({ componentName, kind, location }) =>
        location === place && (componentName ?? kind) === name,
    )!;
  const armWork = { ...at('left_arm', work), expectedHours: 1 };
  const torsoWork = { ...at('left_torso', 'structure'), expectedHours: 1 };
  const day = (queue: readonly IRepairTicket[]) =>
    repairProgressProcessor.process(shop(state, queue), new Date(NOW)).campaign;

  const alone = day([armWork]);
  expect(alone.repairQueue).toEqual([armWork]);
  expect(alone.unitCombatStates['unit-1'].destroyedLocations).toEqual(
    state.destroyedLocations,
  );
  expect(alone.partsInventory).toEqual(structureParts);

  // One shift does both, whichever comes first on the list.
  const both = day([armWork, torsoWork]);
  expect(both.repairQueue?.map(({ status }) => status)).toEqual([
    'completed',
    'completed',
  ]);
  expect(both.unitCombatStates['unit-1'].destroyedLocations).toEqual([]);
});

const orders = (state: IUnitCombatState) =>
  soloWorkshopOrders(
    shop(state, ticketsFor(state)),
    [
      {
        unitId: 'unit-1',
        unitName: 'Hunchback',
        chassisVariant: 'HBK-4G',
        readiness: 'Damaged',
      },
    ],
    new Map([['unit-1', { techBase: 'INNER_SPHERE' }]]),
  );

it('goes back on at the Solo desk, too', () => {
  const [service, ...single] = orders(after(armOff(STRUCTURE)));
  expect(service.blocked).toBeUndefined();
  expect(
    service.workshop?.unitCombatStates['unit-1'].destroyedLocations,
  ).toEqual([]);
  expect(
    single.find(({ title }) => title.startsWith(BLOWN_OFF_LIMB))?.blocked,
  ).toBeUndefined();
});

it('is not sold alone at the Solo desk while its side torso is gone', () => {
  const [service, ...single] = orders(torsoGone(STRUCTURE));
  expect(service.blocked).toBeUndefined();
  expect(
    service.workshop?.unitCombatStates['unit-1'].destroyedLocations,
  ).toEqual([]);
  const alone = single.find(({ title }) => title.startsWith(BLOWN_OFF_LIMB));
  expect(alone).toMatchObject({
    blocked: 'Left Torso has to be rebuilt first.',
    cost: 0,
  });
});

it('needs no work once the game master has given it back', () => {
  const state = after(armOff(STRUCTURE));
  const result = correctUnitCondition(
    {
      currentDate: new Date(NOW),
      unitCombatStates: { 'unit-1': state },
      unitMaxStates: { 'unit-1': limits },
      repairQueue: ticketsFor(state),
    },
    {
      family: 'unit-condition',
      unitId: 'unit-1',
      structure: { left_arm: STRUCTURE - 1 },
    },
  );
  if ('refusal' in result) throw new Error(result.refusal);
  expect(result.state.destroyedLocations).toEqual([]);
  expect(
    result.repairs.map(({ after: { componentName, kind, status } }) => [
      componentName ?? kind,
      status,
    ]),
  ).toEqual([
    ['structure', 'queued'],
    [BLOWN_OFF_LIMB, 'cancelled'],
  ]);
});

it('counts as lost when salvage grades the wreck', () => {
  expect(
    classifyDamageLevel(armOff(STRUCTURE), limits.maxStructurePerLocation),
  ).toBe(classifyDamageLevel(armOff(0), limits.maxStructurePerLocation));
});
