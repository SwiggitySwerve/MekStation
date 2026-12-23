/**
 * Industrial tools and the chain whip as physical attacks between catalog
 * units (ClubAttackAction.java:112-540 and TWGameManager.java:14277-14720,
 * MegaMek 48fcb2f64a1b).
 */
import type { PhysicalAttackType } from '@/utils/gameplay/physicalAttacks';

import { COMBAT_PHYSICAL_BASELINE_SCHEMA_PACK } from '@/lib/events/replay/CombatPhysicalBaselineSchemaPack';
import {
  GameEventType,
  MovementType,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IPhysicalAttackDeclaredPayload,
  type IPhysicalAttackResolvedPayload,
  type IPSRTriggeredPayload,
  type IUnitGameState,
} from '@/types/gameplay';
import { PhysicalIntentSchema } from '@/types/multiplayer/Protocol';
import { createCriticalHitResolvedEvent } from '@/utils/gameplay/gameEvents';
import {
  calculatePhysicalDamage,
  physicalAttackTypeLabel,
  SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES,
  type PhysicalAttackLimb,
} from '@/utils/gameplay/physicalAttacks';
import { getEligiblePhysicalAttacks } from '@/utils/gameplay/physicalAttacks/eligibility';

import {
  closeQuarters,
  computerAttacks,
  declared,
  type MeleeBattle,
} from './meleeBattle';
import { recordEvent } from './recordEvent';
import { hasMoved } from './unitCircumstances';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
/** 60 tons, chainsaw in the right arm. */
const LUMBERJACK = 'battlemechs/1-age-of-war/standard/Lumberjack LM1-A';
/** 100 tons, dual saw left, spot welder right, neither arm with a hand. */
const DIOMEDE =
  'battlemechs/6-dark-age/advanced/Diomede D-M3D-4 DemolitionMech';
/** 30 tons, backhoe in the right arm. */
const CARBINE =
  'battlemechs/2-star-league/advanced/Carbine CON-1 ConstructionMech';
/** 30 tons, combine in the left arm. */
const HARVESTER =
  'battlemechs/3-succession-wars/advanced/Harvester HVR-99 AgroMech';
/** 35 tons, mining drill left, rock cutter right. */
const DIG_KING = 'battlemechs/2-star-league/advanced/Dig King RCL-1 MiningMech';
/** 65 tons, pile driver in a right arm built without a lower arm actuator. */
const POUNDER =
  'battlemechs/6-dark-age/advanced/Ground Pounder DVM-2 MiningMech';
/** 40 tons, lance left, chain whip right, Triple Strength Myomer. */
const NIGHT_STALKER = 'battlemechs/6-dark-age/standard/Night Stalker NSR-K7';
/** 25-ton quad, a combine in each side torso. */
const HARVESTER_ANT =
  'battlemechs/2-star-league/advanced/Harvester Ant KIC-3 AgroMech';
/** 100-ton quad, backhoe in the left torso, dual saw in the right. */
const KISO_SAW =
  'battlemechs/2-star-league/advanced/Kiso K-3N-KR5 ConstructionMech';
/** 100-ton quad, rock cutter and pile driver in the side torsos. */
const KISO_CUTTER =
  'battlemechs/2-star-league/advanced/Kiso K-3N-KR4 ConstructionMech';

/** Adjacent, neither having moved, the target's activation passed. */
function duel(attacker: string, target = ATLAS): MeleeBattle {
  const battle = closeQuarters(attacker, target);
  for (const id of ['target', 'attacker']) {
    hasMoved(battle.session, id, MovementType.Stationary, 0);
  }
  battle.session.completePhysicalAttack('target');
  return battle;
}

function rows(
  { session, attacker }: MeleeBattle,
  change: Partial<IUnitGameState> = {},
) {
  const { units } = session.getSession().currentState;
  return getEligiblePhysicalAttacks(
    { ...units.attacker, ...change },
    units.target,
    {
      attackerTonnage: attacker.tonnage ?? 0,
      attackerPilotingSkill: 5,
      targetTonnage: 100,
    },
  ).filter((option) =>
    (SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES as readonly string[]).includes(
      option.attackType,
    ),
  );
}

const offered = (battle: MeleeBattle, change?: Partial<IUnitGameState>) =>
  rows(battle, change).map((option) => ({
    attack: `${option.attackType}:${option.limb}`,
    toHit: option.toHit.finalToHit,
    damage: option.damage.targetDamage,
    refused: option.restrictionsFailed,
  }));

/** Declare, then resolve on `dice` (every die after them is a 3). */
function strike(
  { session, load }: MeleeBattle,
  attackType: PhysicalAttackType,
  dice: readonly number[] = [],
  limb?: PhysicalAttackLimb,
) {
  const from = session.getSession().events.length;
  session.applyPhysicalAttack('attacker', 'target', attackType, limb);
  // The battle takes the first face of each pair of dice.
  load(dice.flatMap((die) => [die, 3]));
  session.advancePhase();
  const events = session.getSession().events.slice(from);
  const payloads = <T>(type: GameEventType) =>
    events
      .filter((event: IGameEvent) => event.type === type)
      .map((event) => event.payload as T);
  return {
    events,
    declared: payloads<IPhysicalAttackDeclaredPayload>(
      GameEventType.PhysicalAttackDeclared,
    )[0],
    resolved: payloads<IPhysicalAttackResolvedPayload>(
      GameEventType.PhysicalAttackResolved,
    )[0],
    damage: payloads<IDamageAppliedPayload>(GameEventType.DamageApplied),
    psrs: payloads<IPSRTriggeredPayload>(GameEventType.PSRTriggered),
  };
}

/** Destroy the first slot of the attacker's named equipment. */
function destroySlot(battle: MeleeBattle, name: string, place?: string): void {
  const { units } = battle.session.getSession().currentState;
  const [location, slot] = Object.entries(
    units.attacker.criticalSlotManifest ?? {},
  )
    .filter(([key]) => place === undefined || key === place)
    .flatMap(([key, slots]) => slots.map((entry) => [key, entry] as const))
    .find(([, entry]) => entry.componentName === name)!;
  recordEvent(battle.session, (game, sequence) =>
    createCriticalHitResolvedEvent({
      gameId: game.id,
      sequence,
      turn: game.currentState.turn,
      phase: game.currentState.phase,
      unitId: 'attacker',
      location,
      slotIndex: slot.slotIndex,
      componentType: slot.componentType,
      componentName: slot.componentName,
      effect: `${name} destroyed`,
      destroyed: true,
    }),
  );
}

describe('the player is offered the tool the Mek carries', () => {
  // Piloting 5: chainsaw and dual saw 0, spot welder and drill -1, backhoe and
  // rock cutter +1, pile driver +2 (and +2 for the missing lower arm), combine
  // and chain whip -2, lance +1.
  it.each([
    ['a chainsaw', LUMBERJACK, [['chainsaw:rightArm', 5, 5]]],
    [
      'a spot welder and a dual saw, with no hands',
      DIOMEDE,
      [
        ['spot-welder:rightArm', 4, 5],
        ['dual-saw:leftArm', 5, 7],
      ],
    ],
    ['a backhoe', CARBINE, [['backhoe:rightArm', 6, 6]]],
    ['a combine', HARVESTER, [['combine:leftArm', 3, 3]]],
    [
      'a rock cutter and a mining drill',
      DIG_KING,
      [
        ['rock-cutter:rightArm', 6, 5],
        ['mining-drill:leftArm', 4, 4],
      ],
    ],
    [
      'a pile driver and a mining drill',
      POUNDER,
      [
        ['pile-driver:rightArm', 9, 10],
        ['mining-drill:leftArm', 4, 4],
      ],
    ],
    [
      'a chain whip and a lance',
      NIGHT_STALKER,
      [
        ['chain-whip:rightArm', 3, 3],
        ['lance:leftArm', 6, 8],
      ],
    ],
    [
      'two combines in a quad torso',
      HARVESTER_ANT,
      [
        ['combine:leftTorso', 3, 3],
        ['combine:rightTorso', 3, 3],
      ],
    ],
    [
      'a backhoe and a dual saw in a quad torso',
      KISO_SAW,
      [
        ['backhoe:leftTorso', 6, 6],
        ['dual-saw:rightTorso', 5, 7],
      ],
    ],
  ])('%s', (_name, unit, expected) => {
    expect(offered(duel(unit))).toEqual(
      expected.map(([attack, toHit, damage]) => ({
        attack,
        toHit,
        damage,
        refused: [],
      })),
    );
  });

  it('refuses a quad its rock cutter and pile driver', () => {
    const battle = duel(KISO_CUTTER);
    expect(rows(battle).map((row) => row.restrictionsFailed)).toEqual([
      ['AttackerQuad'],
      ['AttackerQuad'],
    ]);
    expect(strike(battle, 'rock-cutter').declared).toBeUndefined();
  });

  it('refuses a chain whip in an arm built without a hand', () => {
    const battle = duel(NIGHT_STALKER);
    const { units } = battle.session.getSession().currentState;
    const { right_arm: rightArm, ...slots } =
      units.attacker.criticalSlotManifest!;
    const [whip] = rows(battle, {
      criticalSlotManifest: {
        ...slots,
        right_arm: rightArm.filter(
          (slot) => !slot.componentName.startsWith('Hand'),
        ),
      },
    });
    expect(whip.restrictionsFailed).toEqual(['MissingActuator']);
  });

  it('doubles a backhoe and a lance with active myomer, and no other tool', () => {
    const hot = { hasTSM: true, heat: 9 };
    const damage = (unit: string) =>
      rows(duel(unit), hot).map((row) => row.damage.targetDamage);
    expect(damage(CARBINE)).toEqual([12]);
    expect(damage(NIGHT_STALKER)).toEqual([3, 16]);
    expect(damage(LUMBERJACK)).toEqual([5]);
    expect(damage(DIG_KING)).toEqual([5, 4]);
    expect(damage(POUNDER)).toEqual([10, 4]);
    expect(damage(DIOMEDE)).toEqual([5, 7]);
    expect(damage(HARVESTER)).toEqual([3]);
  });

  it('adds a tenth of the weight to a two-handed chainsaw', () => {
    const { units } = duel(LUMBERJACK).session.getSession().currentState;
    const { targetDamage } = calculatePhysicalDamage({
      attackType: 'chainsaw',
      attackerTonnage: 60,
      pilotingSkill: 5,
      componentDamage: units.attacker.componentDamage!,
      pilotAbilities: ['zweihander'],
      twoHandedZweihander: true,
    });
    expect(targetDamage).toBe(11);
  });

  it('does a tenth of the damage, at least 1, to conventional infantry', () => {
    const against = (unit: string) => {
      const battle = duel(unit);
      const { units } = battle.session.getSession().currentState;
      return getEligiblePhysicalAttacks(
        units.attacker,
        { ...units.target, unitType: 'Infantry' as never },
        {
          attackerTonnage: battle.attacker.tonnage ?? 0,
          attackerPilotingSkill: 5,
        },
      )
        .filter((row) =>
          (
            SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES as readonly string[]
          ).includes(row.attackType),
        )
        .map((row) => row.damage.targetDamage);
    };
    expect(against(DIOMEDE)).toEqual([1, 1]);
    expect(against(POUNDER)).toEqual([1, 1]);
  });
});

describe('a tool that lands', () => {
  it('strikes with a torso tool, and the record accepts it', () => {
    const {
      declared: order,
      resolved,
      events,
    } = strike(duel(HARVESTER_ANT), 'combine', [6, 6, 6, 1]);
    expect(order).toMatchObject({ limb: 'leftTorso', toHitNumber: 3 });
    expect(resolved).toMatchObject({
      hit: true,
      damage: 3,
      location: 'center_torso',
    });
    for (const event of events) {
      const registration = COMBAT_PHYSICAL_BASELINE_SCHEMA_PACK.find(
        ({ eventType }) => eventType === event.type,
      );
      if (registration) {
        expect(() =>
          registration.schemas[0].parse(event.payload),
        ).not.toThrow();
      }
    }
    expect(
      PhysicalIntentSchema.safeParse({
        kind: 'Physical',
        attackerId: 'attacker',
        targetId: 'target',
        attackType: 'combine',
        limb: 'leftTorso',
      }).success,
    ).toBe(true);
  });

  it('refuses a torso tool once its slot is destroyed', () => {
    const battle = duel(HARVESTER_ANT);
    destroySlot(battle, 'Combine', 'left_torso');
    expect(offered(battle).map(({ refused }) => refused)).toEqual([
      ['WeaponDamaged'],
      [],
    ]);
  });

  it('swings a torso tool only into the front arc', () => {
    const battle = duel(HARVESTER_ANT);
    const { units } = battle.session.getSession().currentState;
    const facing = (units.attacker.facing + 2) % 6;
    expect(
      offered(battle, { facing, secondaryFacing: facing }).map(
        ({ refused }) => refused,
      ),
    ).toEqual([['TargetNotInArc'], ['TargetNotInArc']]);
  });

  // Attack 6 + 6, location 4 + 5 = 9 (the left leg), then the snare roll.
  it.each([
    ['meets the attack number', [2, 1], 1],
    ['falls short of it', [1, 1], 0],
  ])(
    'makes a Mek whipped in the leg roll to stand when the snare roll %s',
    (_name, snare, rolls) => {
      const { resolved, psrs } = strike(duel(NIGHT_STALKER), 'chain-whip', [
        6,
        6,
        4,
        5,
        ...snare,
      ]);
      expect(resolved).toMatchObject({ hit: true, location: 'left_leg' });
      expect(psrs).toMatchObject(
        Array.from({ length: rolls }, () => ({
          unitId: 'target',
          reason: 'Snared by chain whip',
          additionalModifier: 3,
        })),
      );
    },
  );

  it('snares nothing with a hit to the torso', () => {
    const { psrs } = strike(
      duel(NIGHT_STALKER),
      'chain-whip',
      [6, 6, 6, 1, 6, 6],
    );
    expect(psrs).toEqual([]);
  });
});

describe('the computer player', () => {
  it('swings a torso tool when its hips are gone and it cannot kick', () => {
    const battle = duel(KISO_SAW);
    const { units } = battle.session.getSession().currentState;
    for (const [location, slots] of Object.entries(
      units.attacker.criticalSlotManifest ?? {},
    )) {
      if (slots.some((slot) => slot.componentName === 'Hip')) {
        destroySlot(battle, 'Hip', location);
      }
    }
    const { choice } = computerAttacks(battle);
    expect(choice).toMatchObject({
      attackType: 'dual-saw',
      limb: 'rightTorso',
    });
  });

  it('swings a backhoe, as hard as a kick, in the simulator', () => {
    const { simulated } = computerAttacks(duel(CARBINE));
    expect(simulated).toMatchObject([
      { attackType: 'backhoe', limb: 'rightArm' },
    ]);
  });
});

describe('the name of a hand weapon', () => {
  it('is in Title Case', () => {
    expect(
      SUPPORTED_PHYSICAL_WEAPON_ATTACK_TYPES.map(physicalAttackTypeLabel),
    ).toEqual([
      'Hatchet',
      'Sword',
      'Mace',
      'Lance',
      'Retractable Blade',
      'Flail',
      'Wrecking Ball',
      'Backhoe',
      'Chainsaw',
      'Dual Saw',
      'Combine',
      'Mining Drill',
      'Pile Driver',
      'Rock Cutter',
      'Spot Welder',
      'Chain Whip',
      'Vibroblade',
    ]);
    expect(
      rows(duel(DIG_KING))[0].toHit.modifiers.map(({ name }) => name),
    ).toContain('Rock Cutter modifier');
  });
});
