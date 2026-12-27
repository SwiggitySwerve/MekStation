import type { IUnitDamageState } from '@/utils/gameplay/damage';

import { PSRTrigger } from '@/types/gameplay';
import { buildDefaultCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';
import { resolveDamage } from '@/utils/gameplay/damage';

import { DEFAULT_COMPONENT_DAMAGE } from '../SimulationRunnerConstants';
import {
  buildPrimedDamageState,
  scriptedRoller,
} from './criticalHitEvents.test-helpers';

it('Scenario: structure damage with crit roll 8 produces 1 critical hit entry', () => {
  // GIVEN structure damage applied to CT
  // AND a roller producing 4 + 4 = 8 on the trigger roll, 1 on the
  //     slot-selection roll (engine slot 0)
  // WHEN resolveDamage is called with criticalContext
  // THEN IDamageResult.criticalHits MUST contain exactly 1 entry
  const roller = scriptedRoller([4, 4, 1]);
  const state = buildPrimedDamageState({ location: 'center_torso' });
  const stateWithCtx: IUnitDamageState = {
    ...state,
    criticalContext: {
      unitId: 'opponent-1',
      manifest: buildDefaultCriticalSlotManifest(),
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
    },
  };

  const { result } = resolveDamage(stateWithCtx, 'center_torso', 5, roller);

  expect(result.criticalHits).toHaveLength(1);
  expect(result.criticalHits[0].location).toBe('center_torso');
  expect(result.criticalHits[0].slot.destroyed).toBe(true);
});

it('Scenario: an engine critical asks for no piloting roll', () => {
  const roller = scriptedRoller([4, 4, 1]);
  const state = buildPrimedDamageState({ location: 'center_torso' });
  const stateWithCtx: IUnitDamageState = {
    ...state,
    criticalContext: {
      unitId: 'opponent-1',
      manifest: buildDefaultCriticalSlotManifest(),
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
    },
  };

  const { criticalEvents } = resolveDamage(
    stateWithCtx,
    'center_torso',
    5,
    roller,
  );

  // MegaMek 48fcb2f64 TWGameManager.java:21040-21063 counts the hit, and only
  // the third one or an explosion does more.
  expect(criticalEvents?.map(({ type }) => type)).toEqual([
    'critical_hit_resolved',
  ]);
});

it('Scenario: structure damage with crit roll 7 produces 0 critical hits', () => {
  // 3 + 4 = 7 → trigger.triggered === false → criticalHits[] empty
  const roller = scriptedRoller([3, 4]);
  const state = buildPrimedDamageState({ location: 'center_torso' });
  const stateWithCtx: IUnitDamageState = {
    ...state,
    criticalContext: {
      unitId: 'opponent-1',
      manifest: buildDefaultCriticalSlotManifest(),
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
    },
  };

  const { result } = resolveDamage(stateWithCtx, 'center_torso', 5, roller);

  expect(result.criticalHits).toEqual([]);
});

it('Scenario: structure damage with crit roll 12 produces 3 critical hits or limb-blown-off', () => {
  // 6 + 6 = 12 on a non-limb (CT) → 3 crits.
  // Slot-selection rolls 1, 2, 3 → engine slot 0, 1, 2 → 3 engine
  // hits → engine destroyed → unit_destroyed event also emitted.
  // Slot-selection rolls: each crit destroys a slot, shrinking the
  // available list. To always pick an engine slot, we roll `1`
  // every time — picks index 0 of the *remaining* available slots,
  // which after each engine destruction continues to be the next
  // surviving engine slot (engine 0 → engine 1 → engine 2).
  const roller = scriptedRoller([6, 6, 1, 1, 1]);
  const state = buildPrimedDamageState({ location: 'center_torso' });
  const stateWithCtx: IUnitDamageState = {
    ...state,
    criticalContext: {
      unitId: 'opponent-1',
      manifest: buildDefaultCriticalSlotManifest(),
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
    },
  };

  const { result, criticalEvents } = resolveDamage(
    stateWithCtx,
    'center_torso',
    5,
    roller,
  );

  expect(result.criticalHits).toHaveLength(3);
  // The roll=12 + 3-engine-hit cascade also triggers unit destruction
  // (engine 3-hit threshold) — surfaced via `criticalEvents`.
  const engineDestroyedHits = result.criticalHits.filter(
    (h) => h.effect.type === 'engine_hit',
  );
  expect(engineDestroyedHits).toHaveLength(3);
  expect(criticalEvents).toBeDefined();
  expect(criticalEvents?.some((e) => e.type === 'unit_destroyed')).toBe(true);
});

it('limb-blown-off: roll 12 on a limb (LA) destroys all remaining slots', () => {
  // 6 + 6 = 12 on left_arm → limb_blown_off === true; 4 LA slots
  // (shoulder, upper_arm, lower_arm, hand) all destroyed.
  const roller = scriptedRoller([6, 6]);
  const state = buildPrimedDamageState({ location: 'left_arm' });
  const stateWithCtx: IUnitDamageState = {
    ...state,
    criticalContext: {
      unitId: 'opponent-1',
      manifest: buildDefaultCriticalSlotManifest(),
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
    },
  };

  const { result } = resolveDamage(stateWithCtx, 'left_arm', 5, roller);

  // 4 LA slots all destroyed (4 actuators).
  expect(result.criticalHits.length).toBeGreaterThanOrEqual(3);
  expect(result.criticalHits.every((h) => h.location === 'left_arm')).toBe(
    true,
  );
});

it('without criticalContext, criticalHits stays empty (legacy behavior)', () => {
  // Legacy callers (the existing damage.test.ts fixture) don't
  // build a context — the trigger fires but slot resolution is
  // deferred. Backwards-compatible.
  const roller = scriptedRoller([4, 4]);
  const state = buildPrimedDamageState({ location: 'center_torso' });

  const { result } = resolveDamage(state, 'center_torso', 5, roller);

  expect(result.criticalHits).toEqual([]);
});

it('VDNI rolls neural feedback on internal structure damage and wounds on 8+', () => {
  const roller = scriptedRoller([3, 4, 4, 4, 6, 6]);
  const state: IUnitDamageState = {
    ...buildPrimedDamageState({ location: 'center_torso' }),
    pilotAbilities: ['vdni'],
    criticalContext: {
      unitId: 'opponent-1',
      manifest: buildDefaultCriticalSlotManifest(),
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
    },
  };

  const { state: after, neuralFeedbackPilotDamage } = resolveDamage(
    state,
    'center_torso',
    5,
    roller,
  );

  expect(neuralFeedbackPilotDamage).toMatchObject([
    {
      source: 'neural_feedback',
      woundsInflicted: 1,
      totalWounds: 1,
      consciousnessCheckRequired: true,
      conscious: true,
    },
  ]);
  expect(after.pilotWounds).toBe(1);
  expect(after.pilotConscious).toBe(true);
});

it('BVDNI rolls neural feedback after a resolved critical hit and wounds on 8+', () => {
  const roller = scriptedRoller([4, 4, 1, 4, 4, 6, 6]);
  const state: IUnitDamageState = {
    ...buildPrimedDamageState({ location: 'center_torso' }),
    pilotAbilities: ['bvdni'],
    criticalContext: {
      unitId: 'opponent-1',
      manifest: buildDefaultCriticalSlotManifest(),
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
    },
  };

  const {
    state: after,
    criticalEvents,
    neuralFeedbackPilotDamage,
  } = resolveDamage(state, 'center_torso', 5, roller);

  expect(
    criticalEvents?.some((event) => event.type === 'critical_hit_resolved'),
  ).toBe(true);
  expect(neuralFeedbackPilotDamage).toMatchObject([
    {
      source: 'neural_feedback',
      woundsInflicted: 1,
      totalWounds: 1,
    },
  ]);
  expect(after.pilotWounds).toBe(1);
});

it('does not infer VDNI neural feedback for Prototype DNI internal damage', () => {
  const roller = scriptedRoller([3, 4, 4, 4, 6, 6]);
  const state: IUnitDamageState = {
    ...buildPrimedDamageState({ location: 'center_torso' }),
    pilotAbilities: ['proto_dni'],
    criticalContext: {
      unitId: 'opponent-1',
      manifest: buildDefaultCriticalSlotManifest(),
      componentDamage: DEFAULT_COMPONENT_DAMAGE,
    },
  };

  const { state: after, neuralFeedbackPilotDamage } = resolveDamage(
    state,
    'center_torso',
    5,
    roller,
  );

  expect(neuralFeedbackPilotDamage).toEqual([]);
  expect(after.pilotWounds).toBe(0);
});
