/** Published ProtoMechs move, shoot, lose what a hit takes, and die. */
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  MovementType,
  type IGameEvent,
} from '@/types/gameplay';
import { ProtoLocation } from '@/types/unit/ProtoMechInterfaces';
import { deriveState } from '@/utils/gameplay/gameState';
import { resolveRuntimeMovementCapability } from '@/utils/gameplay/movement/runtimeCapability';
import { appendMovementBoosterChecks } from '@/utils/gameplay/movementBoosterCheck';
import { isSupportedProtoMechDamageState } from '@/utils/gameplay/protomech/structure';
import { volleyFireBlockedReason } from '@/utils/gameplay/volleyFire';
import { torsoTwistRange } from '@/utils/gameplay/weaponMountFiringArc';

import { GameEngine } from '../GameEngine';
import {
  adapted,
  catalogBattle,
  catalogUnitFiles,
  pilot,
  withInfernos,
  type ICatalogBattle,
} from './catalogBattle';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const CATALOG = catalogUnitFiles('protomechs');

const unit = ({ session }: ICatalogBattle, id: 'attacker' | 'target') =>
  session.getSession().currentState.units[id];

const typesOf = (events: readonly IGameEvent[]) =>
  events.map(({ type }) => type);

it('reads every published ProtoMech', () => {
  expect(CATALOG).toHaveLength(86);
  const wrong = CATALOG.flatMap((file) => {
    const {
      weapons = [],
      protoMechInit,
      ...proto
    } = adapted(file, GameSide.Player, 'attacker');
    const problems = [
      !protoMechInit && 'no ProtoMech state',
      !(proto.bv && Number.isFinite(proto.bv)) && 'no battle value',
      !(proto.walkMP > 0 && proto.runMP > proto.walkMP) && 'no movement',
      weapons.some(({ heat }) => heat !== 0) && 'weapons make heat',
      weapons.some(({ mountingArcs }) => !mountingArcs?.length) && 'no arc',
      ...weapons
        .filter(
          ({ damage, longRange, ammoPerTon }) =>
            !(longRange > 0) || (ammoPerTon === undefined && !(damage > 0)),
        )
        .map(({ id }) => `weapon ${id}`),
    ].filter(Boolean);
    return problems.length ? [`${file}: ${problems.join(', ')}`] : [];
  });
  expect(wrong).toEqual([]);
});

it('fires every weapon it may fire together', () => {
  const silent = CATALOG.flatMap((file) => {
    const battle = catalogBattle(file, 1);
    const { combatState } = unit(battle, 'attacker');
    if (combatState?.kind !== 'proto') return [`${file}: no ProtoMech`];
    if (!isSupportedProtoMechDamageState(combatState.state))
      return [`${file}: cannot be damaged`];
    const weapons = battle.attacker.weapons ?? [];
    const declaredWeaponIds = weapons.map(({ id }) => id);
    const allowed = weapons
      .filter(
        (weapon) =>
          !volleyFireBlockedReason(unit(battle, 'attacker'), weapon, {
            declaredWeaponIds,
            roster: weapons,
          }),
      )
      .map(({ id }) => id);
    const { events } = battle.fire(allowed, []);
    const fired = new Set(
      events
        .filter(({ type }) => type === GameEventType.AttackResolved)
        .map(({ payload }) => (payload as { weaponId?: string }).weaponId),
    );
    const refused = events
      .filter(({ type }) => type === GameEventType.AttackInvalid)
      .map(({ payload }) => JSON.stringify(payload));
    return allowed.every((id) => fired.has(id))
      ? []
      : [
          `${file}: ${allowed.filter((id) => !fired.has(id)).join()} ${refused.join()}`,
        ];
  });
  expect(silent).toEqual([]);
});

const SIREN = 'protomechs/Siren 2';
const MINOTAUR = 'protomechs/Minotaur';

/** Fires the only gun whose id contains `name`; the attack rolls 12. */
function shoot(battle: ICatalogBattle, name: string, dice: readonly number[]) {
  const gun = battle.attacker.weapons?.find(({ id }) => id.includes(name));
  if (!gun) throw new Error(`no ${name}`);
  return battle.fire([gun.id], [6, 6, ...dice]).events;
}

/** The target's movement now. */
const targetMoves = (battle: ICatalogBattle) => {
  const { walkMP, runMP, jumpMP } = battle.target;
  const {
    walkMP: walk,
    runMP: run,
    jumpMP: jump,
  } = resolveRuntimeMovementCapability(unit(battle, 'target'), {
    walkMP,
    runMP,
    jumpMP,
  })!;
  return [walk, run, jump];
};

it('counts the rounds its unit file names', () => {
  const [bin] = Object.values(
    adapted('protomechs/Centaur', GameSide.Player, 'a').ammoState ?? {},
  );
  expect(bin).toMatchObject({ remainingRounds: 10, maxRounds: 10 });
});

it('leg criticals slow it, and without legs it neither walks nor jumps', () => {
  const battle = catalogBattle(ATLAS, 3, MINOTAUR);
  expect(targetMoves(battle)).toEqual([3, 5, 3]);
  // The AC/20 takes the legs' armor and structure; the rest hits the torso.
  shoot(battle, 'ac-20', [1, 4]);
  expect(unit(battle, 'target').destroyedLocations).toContain(
    ProtoLocation.LEGS,
  );
  expect(targetMoves(battle)).toEqual([0, 0, 0]);
  expect(unit(battle, 'target').prone).toBe(false);
  expect(torsoTwistRange(unit(battle, 'target'))).toBe(0);
});

it('without legs it may still turn one hexside, and no more', () => {
  const battle = catalogBattle(ATLAS, 3, MINOTAUR);
  shoot(battle, 'ac-20', [1, 4]);
  const { session } = battle;
  const { position, facing } = unit(battle, 'target');
  const turnBy = (hexsides: number) => {
    while (session.getSession().currentState.phase !== GamePhase.Movement)
      session.advancePhase();
    session.applyMovement(
      'target',
      position,
      (facing + hexsides) % 6,
      MovementType.Walk,
    );
    return unit(battle, 'target').facing;
  };
  expect(turnBy(2)).toBe(facing);
  expect(turnBy(1)).toBe((facing + 1) % 6);
});

it('a torso critical slows its jump and can take a weapon with it', () => {
  // A nine-ton target: 15 armor on the torso, then 1 point inside.
  const battle = catalogBattle(ATLAS, 3, MINOTAUR);
  const laser = battle.target.weapons![0].id;
  // Location 7, a critical roll of 8, then the 1 on the torso's mounts.
  const events = shoot(battle, 'ac-20', [3, 4, 4, 4, 1, 6, 6]);
  expect(
    events
      .filter(({ type }) => type === GameEventType.CriticalHitResolved)
      .map(
        ({ payload }) => (payload as { componentName: string }).componentName,
      ),
  ).toEqual(['Torso', laser]);
  const target = unit(battle, 'target');
  expect(target.destroyed).toBe(false);
  expect(target.destroyedEquipment).toContain(laser);
  expect(targetMoves(battle)).toEqual([3, 5, 2]);
});

it('fires its main gun or its arms, never both', () => {
  const battle = catalogBattle('protomechs/Svartalfa', 1);
  const weapons = battle.attacker.weapons ?? [];
  const at = (location: ProtoLocation) =>
    weapons.filter((weapon) => weapon.location === location);
  const [gun] = at(ProtoLocation.MAIN_GUN);
  const [arm] = at(ProtoLocation.LEFT_ARM);
  const [torso] = at(ProtoLocation.TORSO);
  const why = (weapon: typeof gun, declaredWeaponIds: readonly string[]) =>
    volleyFireBlockedReason(unit(battle, 'attacker'), weapon, {
      declaredWeaponIds,
      roster: weapons,
    });
  expect(why(gun, [torso.id])).toBeUndefined();
  expect(why(gun, [arm.id])).toMatch(/main gun or its arm weapons/);
  expect(why(arm, [gun.id])).toMatch(/main gun or its arm weapons/);
  // The declaration itself refuses the pair.
  const { events } = battle.fire([arm.id, gun.id], []);
  expect(
    events.filter(({ type }) => type === GameEventType.AttackResolved),
  ).toHaveLength(1);
});

it('a 2 on a boosted run wounds its pilot, and it still moves', () => {
  const battle = catalogBattle('protomechs/Gorgon 6', 5);
  const { walkMP, runMP, jumpMP } = battle.attacker;
  const run = (mpUsed: number, die: number) => {
    const { session, mayMove } = appendMovementBoosterChecks(
      battle.session.getSession(),
      {
        unit: unit(battle, 'attacker'),
        capability: { walkMP, runMP, jumpMP },
        movementType: MovementType.Run,
        mpUsed,
        heatPenalty: 0,
      },
      () => () => die,
    );
    expect(mayMove).toBe(true);
    return session.currentState.units.attacker.pilotWounds;
  };
  expect(run(runMP, 1)).toBe(1);
  expect(run(runMP, 2)).toBe(0);
  // Without the booster it runs one and a half times its walk.
  expect(run(Math.ceil(walkMP * 1.5), 1)).toBe(0);
});

describe('played to a result', () => {
  it.each([
    [ATLAS, MINOTAUR],
    [MINOTAUR, SIREN],
    ['protomechs/Hippogriff', 'protomechs/Procyon (Quad)'],
    ['protomechs/Svartalfa', ATLAS],
    ['protomechs/Orc 2', 'infantry/foot-platoon-rifle'],
  ])('%s against %s', (player, opponent) => {
    const session = new GameEngine({
      seed: 11,
      mapRadius: 6,
      turnLimit: 40,
    }).runToCompletion(
      [adapted(player, GameSide.Player, 'player')],
      [adapted(opponent, GameSide.Opponent, 'opponent')],
      [pilot('player', GameSide.Player), pilot('opponent', GameSide.Opponent)],
    );
    expect(session.currentState.status).toBe(GameStatus.Completed);
    expect(typesOf(session.events)).toContain(GameEventType.DamageApplied);
    expect(typesOf(session.events)).not.toContain(GameEventType.UnitFell);
    // The log alone rebuilds the end of the battle.
    expect(
      deriveState(
        session.id,
        JSON.parse(JSON.stringify(session.events)) as IGameEvent[],
      ),
    ).toEqual(session.currentState);
  });
});

describe('inferno missiles', () => {
  /** An SRM 6 hits with 4 missiles on a 7 of the cluster table. */
  const volley = (after: readonly number[], shots = 1) => {
    const battle = catalogBattle(
      withInfernos('battlemechs/2-star-league/standard/Atlas AS7-D'),
      1,
      MINOTAUR,
    );
    const { events } = battle.fire(
      battle.attacker.weapons
        .filter(({ name }) => /SRM.?6/i.test(name))
        .slice(0, shots)
        .map(({ id }) => id),
      [6, 6, 3, 4, ...after],
    );
    return { battle, events };
  };

  it('burn away a location with every third to hit', () => {
    // 7 on the hit table is the torso, which takes the ProtoMech with it.
    const torso = volley([3, 4]);
    expect(torso.events.map(({ payload }) => payload)).toContainEqual(
      expect.objectContaining({ cause: 'damage', unitId: 'target' }),
    );
    const legs = volley([2, 3]);
    const target = unit(legs.battle, 'target');
    expect(target.destroyed).toBe(false);
    expect(target.destroyedLocations).toEqual([ProtoLocation.LEGS]);
    expect(target.structure[ProtoLocation.LEGS]).toBe(0);
    expect(target.pilotWounds).toBe(1);
    expect(targetMoves(legs.battle)[2]).toBe(0);
    // Nothing else on it was touched.
    expect(target.armor[ProtoLocation.TORSO]).toBe(
      legs.battle.target.armor[ProtoLocation.TORSO],
    );
  });
});
