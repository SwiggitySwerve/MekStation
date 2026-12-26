/**
 * The damage a 'Mech brings into a battle. The recorded opening holds it
 * (`campaignCondition`); the full values beside it are the construction's.
 */
import type { CampaignCondition } from '@/types/gameplay/CampaignCondition';

import {
  GameEventType,
  GameSide,
  type IGameEvent,
  type IGameUnit,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createGameSession } from '@/utils/gameplay/gameSessionCore';
import { logger } from '@/utils/logger';

import { deriveHexMapStateFromEvents } from '../useHexMapStateFromEvents';
import {
  makeEvent,
  requireMechToken,
} from './useHexMapStateFromEvents.test-helpers';

const ARMOR = {
  head: 9,
  center_torso: 30,
  center_torso_rear: 10,
  left_torso: 20,
  left_torso_rear: 8,
  right_torso: 20,
  right_torso_rear: 8,
  left_arm: 16,
  right_arm: 16,
  left_leg: 20,
  right_leg: 20,
};
const STRUCTURE = {
  head: 3,
  center_torso: 21,
  left_torso: 14,
  right_torso: 14,
  left_arm: 10,
  right_arm: 10,
  left_leg: 14,
  right_leg: 14,
};
const FULL = {
  head: 'full',
  centerTorso: 'full',
  leftTorso: 'full',
  rightTorso: 'full',
  leftArm: 'full',
  rightArm: 'full',
  leftLeg: 'full',
  rightLeg: 'full',
};

const hitOnLeftLeg = makeEvent({
  sequence: 1000,
  type: GameEventType.DamageApplied,
  payload: {
    unitId: 'player-1',
    location: 'left_leg',
    damage: 5,
    armorRemaining: 15,
    structureRemaining: 14,
    locationDestroyed: false,
  },
});

/** The dots at the opening and after a hit on the left leg. */
function dots(
  condition?: Partial<CampaignCondition>,
  unit: Partial<IGameUnit> = {},
) {
  const { events } = createGameSession(
    {
      mapRadius: 8,
      turnLimit: 20,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
      seed: 5,
      houseRules: {
        baseId: 'mekstation',
        baseVersion: 1,
        sourceRevision: 3,
        values: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
      },
    },
    [
      {
        id: 'player-1',
        side: GameSide.Player,
        name: 'Hunchback HBK-4G',
        unitRef: 'hunchback-hbk-4g',
        pilotRef: 'pilot',
        gunnery: 4,
        piloting: 5,
        unitType: UnitType.BATTLEMECH,
        armorByLocation: ARMOR,
        structureByLocation: STRUCTURE,
        ...(condition && {
          campaignCondition: {
            pilotWounds: 0,
            heat: 0,
            ammo: {},
            armor: ARMOR,
            structure: STRUCTURE,
            ...condition,
          },
        }),
        ...unit,
      },
    ],
  );
  const recorded = JSON.parse(JSON.stringify(events)) as IGameEvent[];
  const at = (log: readonly IGameEvent[]) =>
    requireMechToken(
      deriveHexMapStateFromEvents(log, 1000).tokens[0],
      'player-1',
    ).armorPipState?.locations;
  return { opening: at(recorded), hit: at([...recorded, hitOnLeftLeg]) };
}

it('keeps the damage a unit entered with when it is hit somewhere else', () => {
  const { opening, hit } = dots({
    armor: {
      ...ARMOR,
      center_torso: 12,
      left_torso_rear: 0,
      right_leg: 0,
      right_arm: 0,
    },
    structure: { ...STRUCTURE, right_leg: 6, right_arm: 0 },
    destroyedLocations: ['right_arm'],
  });
  const entered = {
    ...FULL,
    centerTorso: 'partial',
    leftTorso: 'structure',
    rightLeg: 'structure',
    rightArm: 'destroyed',
  };
  expect(opening).toEqual(entered);
  expect(hit).toEqual({ ...entered, leftLeg: 'partial' });
});

it('marks a part that was broken before the battle', () => {
  const { hit } = dots({
    criticalHits: [
      {
        location: 'right_torso',
        slotIndex: 0,
        componentType: 'weapon',
        componentName: 'AC/20',
        effect: 'weapon_destroyed',
        destroyed: true,
      },
    ],
  });
  expect(hit).toEqual({ ...FULL, rightTorso: 'structure', leftLeg: 'partial' });
});

it('reads the legs a quad entered with', () => {
  const { opening } = dots(
    {
      armor: { ...ARMOR, left_arm: 3, right_leg: 0 },
      structure: { ...STRUCTURE, right_leg: 0 },
      destroyedLocations: ['right_leg'],
    },
    { isQuad: true },
  );
  expect(opening).toEqual({
    head: 'full',
    centerTorso: 'full',
    frontLeftLeg: 'partial',
    frontRightLeg: 'full',
    rearLeftLeg: 'full',
    rearRightLeg: 'destroyed',
  });
});

it.each([
  ['records no carried damage', undefined],
  ['records a whole unit', {}],
])('shows a unit as whole when its opening %s', (_name, condition) => {
  // No ring before the first damage, and the other places started whole.
  const { opening, hit } = dots(condition);
  expect(opening).toBeUndefined();
  expect(hit).toEqual({ ...FULL, leftLeg: 'partial' });
});

it('draws no dot for a place a log without an opening says nothing about', () => {
  const warn = jest.spyOn(logger, 'warn').mockImplementation(() => {});
  try {
    const [token] = deriveHexMapStateFromEvents([hitOnLeftLeg], 1000).tokens;
    expect(
      requireMechToken(token, 'player-1').armorPipState?.locations,
    ).toEqual({
      ...Object.fromEntries(Object.keys(FULL).map((at) => [at, 'missing'])),
      leftLeg: 'partial',
    });
  } finally {
    warn.mockRestore();
  }
});
