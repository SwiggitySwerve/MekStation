/**
 * The simulator's side of `catalogBlownOffLimb.scenario.test.ts`: what is
 * mounted in a limb goes with it unexploded (MegaMek 48fcb2f64
 * Entity.java:13861-13940).
 */
import {
  FiringArc,
  GameEventType,
  type IGameEvent,
  type IPilotHitPayload,
} from '@/types/gameplay';
import { usableAmmo } from '@/utils/gameplay/ammoTracking/usableBins';
import { buildCriticalSlotManifest } from '@/utils/gameplay/criticalHitResolution';

import { resolveWeaponHit } from '../phases/weaponAttackHitResolution';
import {
  buildPrimedRunnerScenario,
  createCritProbeWeapon,
  scriptedRoller,
} from './criticalHitEvents.test-helpers';

const LEFT_ARM = [4, 6];
const BLOWN_OFF = [6, 6];
const BIN = {
  binId: 'arm-srm',
  weaponType: 'srm-2',
  location: 'left_arm',
  remainingRounds: 50,
  maxRounds: 50,
  damagePerRound: 4,
  isExplosive: true,
};

/** One hit in the structure of an arm with ammunition and a Gauss rifle. */
function hitArm(dice: readonly number[], abilities: readonly string[] = []) {
  const { state } = buildPrimedRunnerScenario();
  const before = state.units['opponent-1'];
  const events: IGameEvent[] = [];
  const weapon = createCritProbeWeapon('arm-probe');
  const manifest = buildCriticalSlotManifest({
    left_arm: [
      {
        slotIndex: 0,
        componentType: 'ammo',
        componentName: 'IS Ammo SRM-2',
        ammoBinId: BIN.binId,
        destroyed: false,
      },
      {
        slotIndex: 1,
        componentType: 'weapon',
        componentName: 'Gauss Rifle',
        weaponId: 'gauss-rifle',
        explosionDamage: 20,
        destroyed: false,
      },
    ],
  });
  const after = resolveWeaponHit({
    currentState: {
      ...state,
      units: {
        ...state.units,
        'opponent-1': {
          ...before,
          abilities,
          armor: { ...before.armor, left_arm: 0 },
          structure: { ...before.structure, left_arm: 17 },
          ammoState: { [BIN.binId]: BIN },
        },
      },
    },
    events,
    gameId: state.gameId,
    unitId: 'player-1',
    targetId: 'opponent-1',
    weaponId: weapon.id,
    weapon,
    attackRoll: 12,
    toHitNumber: 2,
    firingArc: FiringArc.Front,
    partialCover: false,
    d6Roller: scriptedRoller(dice),
    getOrSeedManifest: () => manifest,
  });
  const payloads = (type: GameEventType) =>
    events.filter((event) => event.type === type).map(({ payload }) => payload);
  return {
    explosions: payloads(GameEventType.AmmoExplosion).length,
    slots: payloads(GameEventType.CriticalHitResolved),
    feedback: payloads(GameEventType.PilotHit).filter(
      (payload) => (payload as IPilotHitPayload).source === 'neural_feedback',
    ).length,
    unit: after.units['opponent-1'],
  };
}

describe('a limb blown off in the simulator', () => {
  it('takes ammunition and a Gauss rifle along unexploded', () => {
    // The same bin explodes when a critical hit finds it.
    expect(hitArm([...LEFT_ARM, 4, 4, 1, 1]).explosions).toBe(1);

    const { explosions, slots, unit } = hitArm([...LEFT_ARM, ...BLOWN_OFF]);
    expect(explosions).toBe(0);
    expect(slots).toMatchObject([
      { componentType: 'ammo', missing: true },
      { componentType: 'weapon', missing: true },
    ]);
    expect(unit).toMatchObject({
      destroyed: false,
      pilotWounds: 0,
      destroyedLocations: ['left_arm'],
    });
    expect(usableAmmo(unit)?.[BIN.binId]?.remainingRounds).toBe(0);
  });

  it('gives a buffered implant no feedback for slots nobody hit', () => {
    const wound = [6, 6, 6, 6, 6, 6];
    expect(
      hitArm([...LEFT_ARM, 4, 4, 1, ...wound], ['bvdni']).feedback,
    ).toBeGreaterThan(0);
    expect(
      hitArm([...LEFT_ARM, ...BLOWN_OFF, ...wound], ['bvdni']).feedback,
    ).toBe(0);
  });
});
