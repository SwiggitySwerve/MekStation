/**
 * A refit that finished while the unit's battle still ran: the battle was
 * fought with the old design, so its hits must find their part in the new one.
 */
import type { IRefitOrder, RefitDesignPart } from '@/types/campaign/Refit';
import type { IUnitCombatDelta } from '@/types/combat/CombatOutcome';
import type { CarriedCriticalHit } from '@/types/gameplay/CampaignCondition';

import { createInitialCombatState } from '@/types/campaign/UnitCombatState';
import {
  PilotFinalStatus,
  UnitFinalStatus,
} from '@/types/combat/CombatOutcome';
import { GameSide } from '@/types/gameplay';

import { refitsToCarryHitsThrough } from '../../refit/refitDamagedParts';
import { planBattleOutcome } from '../planBattleOutcome';
import { applyUnitDelta } from '../postBattleProcessor.helpers';
import {
  campaignFixture,
  NOW_ISO,
  outcomeFixture,
} from './planBattleOutcome.scenarios';

const NOW = '3025-01-05T00:00:00.000Z';
const part = (
  location: string,
  slotIndex: number,
  componentName: string,
  weaponId: string,
  added = false,
): RefitDesignPart => ({
  location,
  slotIndex,
  componentType: 'weapon',
  componentName,
  weaponId,
  ...(added && { added: true }),
});
const hit = (
  location: string,
  slotIndex: number,
  componentName: string,
  weaponId: string,
): CarriedCriticalHit => ({
  location,
  slotIndex,
  componentType: 'weapon',
  componentName,
  weaponId,
  effect: 'destroyed',
  destroyed: true,
});

// The refit took the AC/20 out, put a PPC in its slot and moved the laser.
const parts = [
  part('right_arm', 4, 'PPC', 'ppc-1', true),
  part('left_torso', 2, 'Medium Laser', 'laser-1', true),
  part('left_arm', 6, 'Small Laser', 'small-2'),
];
const points = { center_torso: 20 };
const maxState = {
  unitId: 'roster-1',
  maxArmorPerLocation: points,
  maxStructurePerLocation: points,
  maxAmmoPerBin: { 'new-bin': 5 },
};
const recorded = createInitialCombatState({
  unitId: 'roster-1',
  armorPerLocation: points,
  structurePerLocation: points,
  ammoPerBin: maxState.maxAmmoPerBin,
});
const opening = {
  pilotWounds: 0,
  heat: 0,
  armor: points,
  structure: points,
  ammo: { 'ac20-bin': 5 },
};
const delta = (
  criticalHits: readonly CarriedCriticalHit[],
): IUnitCombatDelta => ({
  unitId: 'roster-1',
  side: GameSide.Player,
  destroyed: false,
  finalStatus: UnitFinalStatus.Damaged,
  armorRemaining: points,
  internalsRemaining: points,
  destroyedLocations: [],
  destroyedComponents: criticalHits.map(({ componentName }) => componentName),
  criticalHits,
  heatEnd: 0,
  ammoRemaining: { 'ac20-bin': 1 },
  openingCondition: opening,
  pilotState: {
    conscious: true,
    wounds: 0,
    killed: false,
    finalStatus: PilotFinalStatus.Active,
  },
});
const apply = (hits: readonly CarriedCriticalHit[], state = recorded) =>
  applyUnitDelta(
    state,
    delta(hits),
    'match-1',
    NOW,
    false,
    undefined,
    maxState,
    [parts],
  );

it('forgets a hit on a part the refit took out, not breaking what took its slot', () => {
  const next = apply([hit('right_arm', 4, 'AC/20', 'ac20-1')]);
  expect(next.destroyedComponents).toEqual([]);
});

it('moves a hit with the part the refit moved, and keeps one left in place', () => {
  const next = apply([
    hit('right_torso', 1, 'Medium Laser', 'laser-1'),
    hit('left_arm', 6, 'Small Laser', 'small-1'),
  ]);
  expect(
    next.destroyedComponents.map(({ location, slot, name, hits }) => [
      location,
      slot,
      name,
      hits?.[0]?.weaponId,
    ]),
  ).toEqual([
    ['left_torso', 2, 'Medium Laser', 'laser-1'],
    ['left_arm', 6, 'Small Laser', 'small-2'],
  ]);
});

it('does not put a second hit on a moved part that was already broken', () => {
  const broken = apply([hit('right_torso', 1, 'Medium Laser', 'laser-1')]);
  const twin = apply([hit('head', 2, 'Medium Laser', 'laser-2')], broken);
  expect(twin.destroyedComponents).toEqual(broken.destroyedComponents);
});

it('leaves no ammunition behind for a bin the refit took out', () => {
  expect(apply([]).ammoRemaining).toEqual({ 'new-bin': 5 });
});

describe('which refits a battle was fought before', () => {
  const order = (id: string, completedOn?: string, unitId = 'roster-1') => ({
    unitId,
    status: 'completed' as const,
    completedOn,
    targetDesign: { parts: [part('head', 0, id, id)] },
  });
  const names = (orders: ReturnType<typeof order>[], launchedOn?: string) =>
    refitsToCarryHitsThrough(orders, 'roster-1', launchedOn).map(
      (design) => design?.[0]?.componentName,
    );

  it('takes every refit finished since the launch, in order', () => {
    expect(
      names(
        [
          order('before', '3025-01-01T00:00:00.000Z'),
          order('other', '3025-01-05T00:00:00.000Z', 'roster-2'),
          order('same-day', '3025-01-03T00:00:00.000Z'),
          order('later', '3025-01-09T00:00:00.000Z'),
        ],
        '3025-01-03T00:00:00.000Z',
      ),
    ).toEqual(['same-day', 'later']);
  });

  it('asks only the last refit when no dates are known', () => {
    expect(names([order('first'), order('last')])).toEqual(['last']);
  });
});

it('reads the finished refit off the campaign when the battle is recorded', () => {
  const { campaign } = planBattleOutcome({
    campaign: campaignFixture({
      unitCombatStates: { 'roster-1': recorded },
      unitMaxStates: { 'roster-1': maxState },
      refitOrders: [
        {
          id: 'refit-1',
          unitId: 'roster-1',
          status: 'completed',
          completedOn: '3025-06-15T00:00:00.000Z',
          targetDesign: { parts },
        } as unknown as IRefitOrder,
      ],
    }),
    outcome: outcomeFixture({
      unitDeltas: [delta([hit('right_arm', 4, 'AC/20', 'ac20-1')])],
    }),
    roster: [],
    pilots: [],
    nowIso: NOW_ISO,
    writesVault: true,
  });
  expect(campaign.unitCombatStates['roster-1']).toMatchObject({
    lastCombatOutcomeId: 'match-1',
    destroyedComponents: [],
  });
});
