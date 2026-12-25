/** A limb a battle blew off whole goes back on; a destroyed one is rebuilt. */
import type { IRepairTicket } from '@/types/campaign/RepairTicket';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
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
import { classifyDamageLevel } from '../../salvage/salvageEngine';
import { withLimbsLeftBehind } from '../blownOffLimb';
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
