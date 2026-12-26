/**
 * Inferno missiles fired from a launcher at units that do not track heat
 * (MegaMek 48fcb2f64 TWGameManager.deliverInfernoMissiles, :7422-7780).
 */
import type { IAIUnitState } from '@/simulation/ai/types';

import { damageAgainst } from '@/simulation/ai/AIWeaponDamage';
import {
  buildScenario,
  runPhaseWithResult,
  ScriptedAttackAI,
  SequenceRandom,
} from '@/simulation/runner/__tests__/weaponAttackEvents.test-helpers';
import {
  GameEventType,
  type IAttackResolvedPayload,
  type ICriticalHitResolvedPayload,
  type IDamageAppliedPayload,
  type IGameEvent,
  type IUnitGameState,
  type IWeaponStatus,
} from '@/types/gameplay';
import { weaponImpactForStatus } from '@/utils/gameplay/combatProjection.weaponOptions';
import { infernoDamage } from '@/utils/gameplay/damage/targetHeat';
import { SAMPLE_GROUNDED_DROPSHIP } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { resolveNativeAttackHitEvents } from '@/utils/gameplay/nativeAttackHitEvents';

import {
  catalogBattle,
  type CatalogUnitFile,
  readCatalogUnit,
} from './catalogBattle';

const GUILLOTINE = 'battlemechs/1-age-of-war/advanced/Guillotine GLT-3N';
const KOSHI = 'battlemechs/5-civil-war/standard/Koshi Z';
const TANK = 'vehicles/Demolisher II Heavy Tank';
const FIGHTER = 'aerospace/Guardian Fighter B';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const PLATOON = 'infantry/bandit-motorized-point-rifle';

/** The unit with every bin matching `slotName` refilled. */
function loaded(
  file: string,
  slotName: RegExp,
  rounds: string,
): CatalogUnitFile {
  const unit = readCatalogUnit(file);
  return {
    ...unit,
    criticalSlots: Object.fromEntries(
      Object.entries(unit.criticalSlots ?? {}).map(([location, slots]) => [
        location,
        slots.map((slot) => (slotName.test(slot ?? '') ? rounds : slot)),
      ]),
    ),
  };
}

const INFERNO_GUILLOTINE = loaded(
  GUILLOTINE,
  /^IS Ammo SRM-6$/,
  'SRM Inferno Ammo',
);

const of = <T>(events: readonly IGameEvent[], type: GameEventType): T[] =>
  events.filter((e) => e.type === type).map((e) => e.payload as T);

const damageDone = (events: readonly IGameEvent[]): number =>
  of<IDamageAppliedPayload>(events, GameEventType.DamageApplied).reduce(
    (sum, hit) => sum + hit.damage,
    0,
  );

/** Every die of the attack roll and cluster roll at 6, then a front hit whose
 * critical roll is 12 - 2; the other dice are 3s, which score nothing. */
const HIT_AND_FIRST_CRITICAL = [6, 6, 6, 6, 3, 4, 6, 3, 6, 3];

function fire(
  attacker: string | CatalogUnitFile,
  weapon: RegExp,
  target: string,
  dice: readonly number[],
) {
  const battle = catalogBattle(attacker, 1, target);
  const mount = battle.attacker.weapons.find((w) => weapon.test(w.name))!;
  const { events } = battle.fire([mount.id], dice);
  return {
    battle,
    events,
    shot: of<IAttackResolvedPayload>(events, GameEventType.AttackResolved)[0],
  };
}

it('rolls a location and a critical for each missile on a vehicle, without damage', () => {
  const { events, shot } = fire(
    INFERNO_GUILLOTINE,
    /srm 6/i,
    TANK,
    HIT_AND_FIRST_CRITICAL,
  );

  expect(shot).toMatchObject({ hit: true, damage: 0, location: 'Front' });
  expect(shot.hitGroups).toHaveLength(6);
  expect(damageDone(events)).toBe(0);
  expect(
    of<ICriticalHitResolvedPayload>(events, GameEventType.CriticalHitResolved),
  ).not.toHaveLength(0);
});

it('does the same on a vehicle for Improved Inferno iATM rounds', () => {
  const { events, shot } = fire(
    loaded(KOSHI, /Ammo iATM/i, 'Improved Inferno iATM/3 Ammo'),
    /iatm/i,
    TANK,
    [6, 6, 6, 6],
  );

  // A cluster roll of 12 lands all three missiles.
  expect(shot.hitGroups).toHaveLength(3);
  expect(damageDone(events)).toBe(0);
});

it('burns a vehicle the same way in the simulator', () => {
  const { attacker, session } = catalogBattle(INFERNO_GUILLOTINE, 1, TANK);
  const mount = attacker.weapons.find(({ name }) => /srm 6/i.test(name))!;
  const { units } = session.getSession().currentState;
  const { events } = runPhaseWithResult({
    ...buildScenario({
      attackerWeapons: [mount],
      attackerStateOverride: {
        gunnery: 0,
        ammoState: { ...units.attacker.ammoState },
      },
      targetStateOverride: {
        ...units.target,
        id: 'opponent-1',
        position: { q: 0, r: 1 },
      },
    }),
    botPlayer: new ScriptedAttackAI(mount.id),
    random: new SequenceRandom(HIT_AND_FIRST_CRITICAL),
  });

  const [shot] = of<IAttackResolvedPayload>(
    events,
    GameEventType.AttackResolved,
  );
  expect(shot).toMatchObject({ hit: true, damage: 0 });
  expect(shot.hitGroups).toHaveLength(6);
  expect(damageDone(events)).toBe(0);
});

it('kills three troopers of a platoon for every missile of the rack', () => {
  const { battle, events } = fire(
    INFERNO_GUILLOTINE,
    /srm 6/i,
    PLATOON,
    [6, 6],
  );
  const { structure } = battle.session.getSession().currentState.units.target;
  const { structure: before } = catalogBattle(
    INFERNO_GUILLOTINE,
    1,
    PLATOON,
  ).session.getSession().currentState.units.target;
  const troopers = Object.values(before)[0];

  expect(damageDone(events)).toBe(Math.min(18, troopers));
  expect(Object.values(structure)[0]).toBe(Math.max(0, troopers - 18));
});

it('kills a trooper of a squad for every third missile, whatever his armor', () => {
  const { battle, events, shot } = fire(
    INFERNO_GUILLOTINE,
    /srm 6/i,
    SQUAD,
    [6, 6, 6, 6],
  );
  const { structure, pendingExternalHeat } =
    battle.session.getSession().currentState.units.target;

  expect(shot).toMatchObject({ hit: true, damage: 0 });
  expect(of(events, GameEventType.TrooperKilled)).toHaveLength(2);
  expect(Object.values(structure).filter((left) => left === 0)).toHaveLength(2);
  expect(pendingExternalHeat).toBe(6);
});

it('counts the missiles of earlier salvos of the turn on a squad', () => {
  const { target } = catalogBattle(GUILLOTINE, 1, SQUAD).session.getSession()
    .currentState.units;
  const killed = (waiting: number) =>
    of(
      oneMissile({ ...target, pendingExternalHeat: waiting }, 'front'),
      GameEventType.TrooperKilled,
    ).length;

  expect([0, 1, 2, 3].map(killed)).toEqual([0, 0, 1, 0]);
});

it('does nothing to a squad in fire-resistant armor', () => {
  const { target } = catalogBattle(GUILLOTINE, 1, SQUAD).session.getSession()
    .currentState.units;
  if (target.combatState?.kind !== 'squad') throw new Error('not a squad');
  const events = oneMissile(
    {
      ...target,
      pendingExternalHeat: 2,
      combatState: {
        kind: 'squad',
        state: { ...target.combatState.state, fireResistant: true },
      },
    },
    'front',
  );

  expect(events).toHaveLength(1);
  expect(events[0].payload).toMatchObject({ damage: 0 });
});

it.each([
  ['three troopers a missile on a platoon', PLATOON, 18],
  ['no damage on a vehicle', TANK, 0],
  ["no damage on a 'Mech", GUILLOTINE, 0],
])('forecasts %s', (_name, file, most) => {
  const { attacker, session } = catalogBattle(INFERNO_GUILLOTINE, 1, file);
  const { damage, id, name } = attacker.weapons.find((w) =>
    /srm 6/i.test(w.name),
  )!;
  const { units } = session.getSession().currentState;
  const status = {
    id,
    name,
    damage,
    ranges: { short: 3, medium: 6, long: 9 },
  } as unknown as IWeaponStatus;

  expect(
    weaponImpactForStatus(status, 1, units.target, units.attacker).damage,
  ).toBe(Math.min(most, Object.values(units.target.structure)[0]));
});

it('forecasts two dead troopers of a squad for six missiles', () => {
  const { attacker, session } = catalogBattle(INFERNO_GUILLOTINE, 1, SQUAD);
  const { units } = session.getSession().currentState;
  const rack = attacker.weapons.find((w) => /srm 6/i.test(w.name))!;
  const [plate] = Object.values(units.target.armor);

  expect(infernoDamage(rack, units.target, units.attacker.ammoState)).toBe(
    2 * (plate + 1),
  );
});

it('has the computer count the troopers infernos kill', () => {
  const { attacker, session } = catalogBattle(INFERNO_GUILLOTINE, 1, PLATOON);
  const { units } = session.getSession().currentState;
  const target = {
    unitId: 'target',
    estimatedShotContext: { terrainUnit: units.target },
  } as unknown as IAIUnitState;
  const rack = attacker.weapons.find((w) => /srm 6/i.test(w.name))!;

  expect(damageAgainst(rack, target, units.attacker)).toBe(
    Math.min(18, Object.values(units.target.structure)[0]),
  );
});

/** One inferno missile handed to the owner of native hits. */
function oneMissile(
  target: IUnitGameState,
  attackDirection: 'front' | 'right',
  attackerPosition = { q: 0, r: 0 },
) {
  return resolveNativeAttackHitEvents({
    gameId: 'game',
    phase: 'weapon_attack' as never,
    turn: 1,
    history: [],
    attackerId: 'attacker',
    attackerPosition,
    targetId: 'target',
    targetState: target,
    weaponId: 'srm-6',
    weaponData: {
      weaponId: 'srm-6',
      weaponName: 'SRM 6',
      damage: 2,
      heat: 4,
      mode: 'Heat',
    },
    attackRollTotal: 8,
    toHitNumber: 4,
    attackDirection,
    diceRoller: () => ({
      dice: [3, 4],
      total: 7,
      isSnakeEyes: false,
      isBoxcars: false,
    }),
    d6Roller: () => 3,
  })!;
}

it('strikes a vehicle on the side that faces the launcher', () => {
  const { units } = catalogBattle(GUILLOTINE, 1, TANK).session.getSession()
    .currentState;

  expect(
    of<IAttackResolvedPayload>(
      oneMissile(units.target, 'right'),
      GameEventType.AttackResolved,
    )[0].location,
  ).toMatch(/right/i);
});

it('does nothing to a DropShip', () => {
  const { units } = catalogBattle(GUILLOTINE, 1).session.getSession()
    .currentState;
  const dropShip = {
    ...units.target,
    id: 'target',
    position: { q: 2, r: 1 },
    unitType: SAMPLE_GROUNDED_DROPSHIP.unitType,
    combatState: {
      kind: 'aero',
      state: SAMPLE_GROUNDED_DROPSHIP.aerospaceInit,
    },
  } as unknown as IUnitGameState;

  const events = oneMissile(dropShip, 'front', { q: 0, r: 0 });

  expect(events).toHaveLength(1);
  expect(
    of<IAttackResolvedPayload>(events, GameEventType.AttackResolved)[0],
  ).toMatchObject({ damage: 0 });
});

describe('infernos on a conventional fighter', () => {
  const fighter = () =>
    catalogBattle(GUILLOTINE, 1, FIGHTER).session.getSession().currentState
      .units.target;
  const aero = (unit: IUnitGameState) => {
    if (unit.combatState?.kind !== 'aero') throw new Error('not an aircraft');
    return unit.combatState.state;
  };

  it('take a point of structure for every third missile, past the armor', () => {
    const { battle, events, shot } = fire(
      INFERNO_GUILLOTINE,
      /srm 6/i,
      FIGHTER,
      [6, 6, 6, 6],
    );
    const before = aero(fighter());
    const { target } = battle.session.getSession().currentState.units;

    expect(shot).toMatchObject({ hit: true, damage: 0 });
    expect(aero(target)).toMatchObject({
      currentSI: before.currentSI - 2,
      armorByArc: before.armorByArc,
    });
    expect(damageDone(events)).toBe(2);
    expect(of(events, GameEventType.CriticalHitResolved)).toHaveLength(0);
  });

  it('count the missiles of earlier salvos of the turn', () => {
    const hits = (waiting: number) =>
      of(
        oneMissile({ ...fighter(), pendingExternalHeat: waiting }, 'front'),
        GameEventType.DamageApplied,
      ).length;

    expect([0, 1, 2, 3].map(hits)).toEqual([0, 0, 1, 0]);
  });

  // TWGameManager.java:7670-7683.
  it.each([
    ['its pilot ejects first', {}, 1],
    ['a seat that is switched off keeps the pilot in', { autoEject: false }, 0],
  ])('destroy it with the last point of structure: %s', (_name, seat, left) => {
    const unit = fighter();
    const events = oneMissile(
      {
        ...unit,
        ...seat,
        pendingExternalHeat: 2,
        combatState: { kind: 'aero', state: { ...aero(unit), currentSI: 1 } },
      },
      'front',
    );
    const order = events
      .map(({ type }) => type)
      .filter(
        (type) =>
          type === GameEventType.UnitEjected ||
          type === GameEventType.UnitDestroyed,
      );

    expect(order).toEqual([
      ...Array(left).fill(GameEventType.UnitEjected),
      GameEventType.UnitDestroyed,
    ]);
    expect(of(events, GameEventType.UnitDestroyed)).toEqual([
      expect.objectContaining({ unitId: 'target', cause: 'damage' }),
    ]);
  });

  it('are forecast as the structure a full salvo takes', () => {
    const { attacker, session } = catalogBattle(INFERNO_GUILLOTINE, 1, FIGHTER);
    const { units } = session.getSession().currentState;
    const rack = attacker.weapons.find((w) => /srm 6/i.test(w.name))!;

    expect(infernoDamage(rack, units.target, units.attacker.ammoState)).toBe(2);
  });
});
