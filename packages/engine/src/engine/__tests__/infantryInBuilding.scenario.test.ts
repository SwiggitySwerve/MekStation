/** Nobody outside a building can shoot at the infantry inside it: not in the
 * forecast, the order, the resolution or the computer's choice. */
import type { IAttackEvent } from '@/simulation/ai/AIPlayerEvents';
import type { IAIPlayer } from '@/simulation/ai/IAIPlayer';
import type {
  IAttackInvalidPayload,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { withAttackSight } from '@/simulation/ai/AIAttackSight';
import { GameEventType, GameSide, GameStatus } from '@/types/gameplay';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { INFANTRY_PROTECTED } from '@/utils/gameplay/attackRefusal';
import { getDeclaredAttackLifecycle } from '@/utils/gameplay/attackResolutionLifecycle';
import { averageCollapseHarm } from '@/utils/gameplay/buildingCollapse';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { createTerrainChangedEvent } from '@/utils/gameplay/gameEvents';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { coordToKey, hexLine } from '@/utils/gameplay/hexMath';
import { resolveIndirectFireWithSemiGuided } from '@/utils/gameplay/indirectFire';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import { spotRefusal } from '@/utils/gameplay/spotRefusal';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { chooseShelterFire } from '../aiShelterFire';
import { createMinimalGrid, toAIUnitState } from '../GameEngine.helpers';
import {
  catalogBattle,
  changeUnit,
  type ICatalogBattle,
  type ICatalogBattleSetting,
  place,
} from './catalogBattle';
import { expectReplay } from './catalogSupport.test-helpers';

const ATLAS = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const PLATOON = 'infantry/foot-platoon-rifle';
const SQUAD = 'battlearmor/Elemental Battle Armor [Laser](Sqd5)';
const TANK = 'vehicles/Manticore Heavy Tank';

const at = ({ session }: ICatalogBattle, id: string) =>
  session.getSession().currentState.units[id];

/** Put one building, `block`, on the hexes; without a CF when it is left out. */
function build(
  battle: ICatalogBattle,
  hexes: readonly IHexCoordinate[],
  level = 1,
  constructionFactor: number | undefined = 120,
): void {
  const board = battle.session.getGrid().hexes as Map<
    string,
    IHexGrid['hexes'] extends ReadonlyMap<string, infer Hex> ? Hex : never
  >;
  for (const hex of hexes)
    board.set(coordToKey(hex), {
      ...board.get(coordToKey(hex))!,
      terrain: terrainStringFromFeatures([
        {
          type: TerrainType.Building,
          level,
          buildingId: 'block',
          ...(constructionFactor === undefined ? {} : { constructionFactor }),
        },
      ]),
    });
}

const open = (
  target: string,
  distance = 3,
  setting: ICatalogBattleSetting = {},
) => catalogBattle(ATLAS, distance, target, [], setting);

const gun = (battle: ICatalogBattle, name: string) =>
  battle.attacker.weapons!.find(({ id }) => id.includes(name))!.id;

/** What the battle records of one gun fired at the target. */
function shoot(
  battle: ICatalogBattle,
  name = 'ac-20',
  mode?: 'Indirect',
): readonly GameEventType[] {
  const id = gun(battle, name);
  const { events } = battle.fire(
    [id],
    [6, 6, 3, 4],
    mode ? { [id]: mode } : undefined,
  );
  return events
    .map(({ type }) => type)
    .filter((type) =>
      [
        GameEventType.AttackDeclared,
        GameEventType.AttackInvalid,
        GameEventType.AttackResolved,
      ].includes(type),
    );
}

const FIRED = [GameEventType.AttackDeclared, GameEventType.AttackResolved];

const refusalsOf = (battle: ICatalogBattle) =>
  battle.session
    .getSession()
    .events.filter(({ type }) => type === GameEventType.AttackInvalid)
    .map(({ payload }) => payload as IAttackInvalidPayload);

/** The target's hex as the map and the list of weapons show it. */
function forecast(battle: ICatalogBattle, name = 'ac-20') {
  const { currentState } = battle.session.getSession();
  const token = (id: 'attacker' | 'target', side: GameSide) =>
    unitStateToToken(id, at(battle, id), {
      name: id,
      side,
      unitType: at(battle, id).unitType,
    });
  const attacker = token('attacker', GameSide.Player);
  const weapon = battle.attacker.weapons.find(
    ({ id }) => id === gun(battle, name),
  )!;
  const [hex] = deriveCombatRangeHexes({
    attacker,
    targetUnitId: 'target',
    hexes: [at(battle, 'target').position],
    grid: battle.session.getGrid(),
    tokens: [attacker, token('target', GameSide.Opponent)],
    weapons: [
      {
        id: weapon.id,
        name: weapon.name,
        location: weapon.location ?? '',
        destroyed: false,
        firedThisTurn: false,
        heat: weapon.heat,
        damage: weapon.damage,
        ranges: weaponRangeProfile(weapon),
      },
    ],
    combatState: currentState,
  });
  return hex;
}

/** Whether the computer has a line for a direct shot at the target. */
function computerHasShot(battle: ICatalogBattle): boolean {
  const { currentState, events, config } = battle.session.getSession();
  const target = toAIUnitState(at(battle, 'target'), battle.target.weapons, 4);
  const shooter = withAttackSight(
    toAIUnitState(at(battle, 'attacker'), battle.attacker.weapons, 4),
    [target],
    battle.session.getGrid(),
    { currentState, events, optionalRules: config.optionalRules },
  );
  return shooter.sightByTarget!.get('target')!.direct.hasLOS;
}

describe('infantry in a building, shot at from outside', () => {
  it.each([
    ['a platoon', PLATOON],
    ['battle armor', SQUAD],
  ])('is refused as a target, with the reason: %s', (_name, target) => {
    const battle = open(target);
    build(battle, [at(battle, 'target').position]);
    expect(shoot(battle)).toEqual([GameEventType.AttackInvalid]);
    expect(refusalsOf(battle)).toEqual([
      expect.objectContaining({
        reason: 'NoLineOfSight',
        details: INFANTRY_PROTECTED,
      }),
    ]);
    expectReplay(battle);
  });

  it('is refused in the forecast and by the computer as well', () => {
    const battle = open(PLATOON);
    expect(forecast(battle).attackable).toBe(true);
    expect(computerHasShot(battle)).toBe(true);
    build(battle, [at(battle, 'target').position]);
    expect(forecast(battle)).toMatchObject({
      attackable: false,
      attackInvalidReason: 'NoLineOfSight',
      attackInvalidDetails: INFANTRY_PROTECTED,
    });
    expect(computerHasShot(battle)).toBe(false);
  });

  it('is refused to a shooter in the building next door', () => {
    const battle = open(PLATOON, 1);
    build(battle, [at(battle, 'target').position], 3);
    const hexes = battle.session.getGrid().hexes as Map<
      string,
      { terrain: string }
    >;
    hexes.set(coordToKey(at(battle, 'attacker').position), {
      ...hexes.get(coordToKey(at(battle, 'attacker').position))!,
      terrain: terrainStringFromFeatures([
        {
          type: TerrainType.Building,
          level: 3,
          buildingId: 'other',
          constructionFactor: 120,
        },
      ]),
    });
    expect(shoot(battle)).toEqual([GameEventType.AttackInvalid]);
  });

  it('cannot be spotted for from outside, and says why', () => {
    const battle = open(PLATOON);
    const refusal = () =>
      spotRefusal(
        battle.session.getSession(),
        'attacker',
        'target',
        battle.session.getGrid(),
      );
    expect(refusal()).toBeNull();
    build(battle, [at(battle, 'target').position]);
    expect(refusal()).toBe(`${INFANTRY_PROTECTED}.`);
  });

  it('is refused when an order from an older save is resolved', () => {
    const battle = open(PLATOON);
    battle.session.applyAttack('attacker', 'target', [gun(battle, 'ac-20')]);
    build(battle, [at(battle, 'target').position]);
    battle.load([6, 6, 3, 4]);
    battle.session.advancePhase();
    const types = battle.session.getSession().events.map(({ type }) => type);
    expect(types).toContain(GameEventType.AttackDeclared);
    expect(types).not.toContain(GameEventType.AttackResolved);
    expect(refusalsOf(battle)).toEqual([
      expect.objectContaining({ details: INFANTRY_PROTECTED }),
    ]);
    // The order is done with: nothing of it waits to be fired or refused again.
    const { events } = battle.session.getSession();
    const order = events.find(
      ({ type }) => type === GameEventType.AttackDeclared,
    )!;
    expect(
      getDeclaredAttackLifecycle(events, order)!.slots.map(
        ({ status }) => status,
      ),
    ).toEqual(['rejected']);
    expectReplay(battle);
  });
});

describe('a line between two hexes', () => {
  /** Both units in the block, but for the hexes beside the line in `without`. */
  function across(without: readonly number[]) {
    const battle = open(PLATOON);
    const from = at(battle, 'attacker').position;
    const to = { q: from.q + 1, r: from.r - 2 };
    place(battle.session, { target: to });
    const sides = [
      { q: from.q, r: from.r - 1 },
      { q: from.q + 1, r: from.r - 1 },
    ];
    build(
      battle,
      [from, ...sides.filter((_, side) => !without.includes(side)), to],
      3,
    );
    return battle;
  }

  it('may stay inside the building on both sides', () => {
    const battle = across([]);
    expect(forecast(battle).attackable).toBe(true);
    expect(shoot(battle)).toEqual(FIRED);
  });

  it.each([0, 1])('may not leave it on side %d', (side) => {
    const battle = across([side]);
    expect(forecast(battle).attackInvalidDetails).toBe(INFANTRY_PROTECTED);
    expect(shoot(battle)).toEqual([GameEventType.AttackInvalid]);
  });
});

it('blames the hill, not the building, when the shooter sees nothing', () => {
  const battle = open(PLATOON);
  const { position } = at(battle, 'target');
  const hexes = battle.session.getGrid().hexes as Map<
    string,
    { elevation: number }
  >;
  const key = coordToKey({ q: position.q, r: position.r + 1 });
  hexes.set(key, { ...hexes.get(key)!, elevation: 9 });
  const refusal = () =>
    spotRefusal(
      battle.session.getSession(),
      'attacker',
      'target',
      battle.session.getGrid(),
    );
  const unbuilt = refusal();
  expect(unbuilt).not.toBeNull();
  build(battle, [position]);
  expect(refusal()).toBe(unbuilt);
});

describe('a shot the building does not stop', () => {
  it('comes from inside the same building', () => {
    const battle = open(PLATOON);
    build(
      battle,
      hexLine(at(battle, 'attacker').position, at(battle, 'target').position),
      3,
    );
    expect(forecast(battle).attackable).toBe(true);
    expect(computerHasShot(battle)).toBe(true);
    expect(shoot(battle)).toEqual(FIRED);
  });

  it.each([
    ['a BattleMech', ATLAS],
    ['a vehicle', TANK],
  ])('is at %s inside', (_name, target) => {
    const battle = open(target);
    build(battle, [at(battle, 'target').position], 3);
    expect(forecast(battle).attackable).toBe(true);
    expect(computerHasShot(battle)).toBe(true);
    expect(shoot(battle)).toEqual(FIRED);
  });

  it('is at battle armor in the air above the building', () => {
    const battle = open(SQUAD);
    changeUnit(battle.session, 'target', () => ({ isAirborne: true }));
    build(battle, [at(battle, 'target').position]);
    expect(forecast(battle).attackable).toBe(true);
    expect(computerHasShot(battle)).toBe(true);
    expect(shoot(battle)).toEqual(FIRED);
  });

  it('is at infantry in a building without a construction factor', () => {
    const battle = open(PLATOON);
    const { position } = at(battle, 'target');
    const hexes = battle.session.getGrid().hexes as Map<
      string,
      { terrain: string }
    >;
    hexes.set(coordToKey(position), {
      ...hexes.get(coordToKey(position))!,
      terrain: terrainStringFromFeatures([
        { type: TerrainType.Building, level: 1 },
      ]),
    });
    expect(forecast(battle).attackable).toBe(true);
    expect(shoot(battle)).toEqual(FIRED);
  });
});

describe('indirect fire at infantry in a building', () => {
  /** A friend beside the target spots; `inside` puts it in the building. */
  function spotted(inside: boolean) {
    const battle = open(PLATOON, 9, { friend: SQUAD });
    const { position } = at(battle, 'target');
    const beside = { q: position.q + 1, r: position.r };
    place(battle.session, { friend: beside });
    build(battle, inside ? [position, beside] : [position]);
    return battle;
  }

  const indirect = (battle: ICatalogBattle) =>
    shoot(battle, 'lrm-20', 'Indirect');
  const beacon = (battle: ICatalogBattle) =>
    changeUnit(battle.session, 'target', () => ({
      narcedBy: [GameSide.Player],
    }));

  const makeOblique = (battle: ICatalogBattle) =>
    changeUnit(battle.session, 'attacker', () => ({
      abilities: ['oblique_attacker'],
    }));

  it('serves a beacon on the target', () => {
    for (const mode of ['Indirect', undefined] as const) {
      const battle = spotted(false);
      beacon(battle);
      expect(shoot(battle, 'lrm-20', mode)).toEqual(FIRED);
    }
  });

  it('takes a spotter inside when no way to fire is named', () => {
    expect(shoot(spotted(true), 'lrm-20')).toEqual(FIRED);
  });

  it('is no use to an Oblique Attacker, whatever spots for it', () => {
    const battle = spotted(true);
    beacon(battle);
    makeOblique(battle);
    expect(indirect(battle)).toEqual([GameEventType.AttackInvalid]);
    expect(refusalsOf(battle)).toEqual([
      expect.objectContaining({ details: INFANTRY_PROTECTED }),
    ]);
  });

  it('takes no TAG mark from outside', () => {
    const { position } = at(open(PLATOON), 'target');
    const marked = (targetProtected: boolean) =>
      resolveIndirectFireWithSemiGuided(
        {
          attackerEntityId: 'attacker',
          attackerTeamId: GameSide.Player,
          targetPosition: position,
          weaponId: 'lrm-20',
          attackerHasLOS: false,
          targetProtected,
          spotterCandidates: [],
          grid: createMinimalGrid(5),
          targetTagDesignated: true,
        },
        {
          weaponId: 'lrm-20',
          equipment: { isSemiGuided: true },
          targetStatus: { tagDesignated: true },
        },
      );
    expect(marked(false)).toMatchObject({
      permitted: true,
      basis: 'semi-guided-tag',
    });
    expect(marked(true)).toMatchObject({
      permitted: false,
      reason: INFANTRY_PROTECTED,
    });
  });

  it('takes no mortar without a spotter', () => {
    const fired = (built: boolean) => {
      const battle = catalogBattle(
        'battlemechs/5-civil-war/standard/Osteon A',
        8,
        PLATOON,
      );
      if (built) build(battle, [at(battle, 'target').position]);
      return shoot(battle, 'mortar', 'Indirect');
    };
    expect(fired(false)).toEqual(FIRED);
    expect(fired(true)).toEqual([GameEventType.AttackInvalid]);
  });

  /** Ordered over woods before the building counted, resolved after. */
  function olderSave(inside: boolean, beaconed = false, oblique = false) {
    const battle = open(PLATOON, 9, { friend: SQUAD });
    const { position } = at(battle, 'target');
    const beside = { q: position.q + 1, r: position.r };
    place(battle.session, { friend: beside });
    const hexes = battle.session.getGrid().hexes as Map<
      string,
      { terrain: string }
    >;
    for (const r of [3, 4]) {
      const key = coordToKey({ q: position.q, r: position.r + r });
      hexes.set(key, { ...hexes.get(key)!, terrain: TerrainType.HeavyWoods });
    }
    if (beaconed) beacon(battle);
    if (oblique) makeOblique(battle);
    const id = gun(battle, 'lrm-20');
    battle.session.applyAttack('attacker', 'target', [id], {
      [id]: 'Indirect',
    });
    expect(refusalsOf(battle)).toEqual([]);
    build(battle, inside ? [position, beside] : [position]);
    const before = at(battle, 'attacker').ammoState;
    battle.load([6, 6, 3, 4]);
    battle.session.advancePhase();
    return { battle, before };
  }

  const resolved = ({ session }: ICatalogBattle) =>
    session
      .getSession()
      .events.filter(({ type }) => type === GameEventType.AttackResolved);

  it('is refused when an order from an older save is resolved', () => {
    const { battle, before } = olderSave(false);
    const { events } = battle.session.getSession();
    expect(events.map(({ type }) => type)).toContain(
      GameEventType.IndirectFireSpotterSelected,
    );
    expect(resolved(battle)).toEqual([]);
    expect(refusalsOf(battle)).toEqual([
      expect.objectContaining({
        reason: 'NoLineOfSight',
        details: INFANTRY_PROTECTED,
      }),
    ]);
    expect(at(battle, 'attacker').ammoState).toEqual(before);
    battle.nextWeaponPhase();
    expect(
      battle.session
        .getSession()
        .events.filter(
          ({ type, payload, actorId }) =>
            type === GameEventType.HeatGenerated &&
            actorId === 'attacker' &&
            (payload as { source: string }).source === 'firing',
        ),
    ).toEqual([]);
    expect(refusalsOf(battle)).toHaveLength(1);
  });

  it('refuses the older order of an Oblique Attacker', () => {
    const { battle } = olderSave(true, true, true);
    expect(resolved(battle)).toEqual([]);
    expect(refusalsOf(battle)).toHaveLength(1);
  });

  it.each([
    ['a spotter inside', true, false],
    ['a beacon', false, true],
  ])('resolves an older order with %s', (_name, inside, beaconed) => {
    const { battle } = olderSave(inside, beaconed);
    expect(refusalsOf(battle)).toEqual([]);
    expect(resolved(battle)).toHaveLength(1);
  });

  it('needs a spotter inside the same building', () => {
    const outside = spotted(false);
    expect(forecast(outside, 'lrm-20').attackable).toBe(false);
    expect(shoot(outside, 'lrm-20', 'Indirect')).toEqual([
      GameEventType.AttackInvalid,
    ]);
    const inside = spotted(true);
    expect(forecast(inside, 'lrm-20').attackable).toBe(true);
    expect(shoot(inside, 'lrm-20', 'Indirect')).toEqual(FIRED);
  });
});

describe('artillery on the hex of infantry in a building', () => {
  it('reaches it, as an area effect does', () => {
    const battle = catalogBattle(
      'battlemechs/6-dark-age/standard/Orca OC-1X',
      8,
      SQUAD,
    );
    const hex = at(battle, 'target').position;
    build(battle, [hex], 1, 40);
    const shot = previewHexAttack({
      session: battle.session.getSession(),
      grid: battle.session.getGrid(),
      attackerId: 'attacker',
      hex,
      targetKind: 'artillery',
      unitWeapons: battle.attacker.weapons,
    }).weapons.find((weapon) => weapon.shot);
    battle.session.applyHexAttack({
      attackerId: 'attacker',
      hex,
      targetKind: 'artillery',
      weaponIds: [shot!.weaponId],
    });
    battle.load([6, 6]);
    battle.session.advancePhase();
    expect(
      battle.session
        .getSession()
        .events.filter(
          ({ type, payload }) =>
            type === GameEventType.DamageApplied &&
            (payload as { unitId: string }).unitId === 'target',
        ).length,
    ).toBeGreaterThan(0);
    expectReplay(battle);
  });
});

describe('infantry in a building that nobody has seen', () => {
  it('gives itself away neither in the refusal nor in the building', () => {
    const answer = (built: boolean) => {
      const ridge = [-20, -10, -5, -4, -3, -2, -1, 0, 1, 2].map((q) => ({
        q,
        r: 0,
      }));
      const battle = open(PLATOON, 3, { fogOfWar: true });
      const { position } = at(battle, 'target');
      const hexes = battle.session.getGrid().hexes as Map<
        string,
        { elevation: number }
      >;
      // A ridge right in front of the platoon hides it.
      for (const { q } of ridge) {
        const key = coordToKey({ q, r: position.r + 1 });
        const hex = hexes.get(key);
        if (hex) hexes.set(key, { ...hex, elevation: 5 });
      }
      if (built) build(battle, [position]);
      battle.session.applyAttack('attacker', 'target', [gun(battle, 'ac-20')]);
      return refusalsOf(battle);
    };
    expect(answer(true)).toEqual(answer(false));
    expect(answer(true)).toEqual([
      expect.objectContaining({ reason: 'TargetNotVisible' }),
    ]);
  });
});

describe('the computer against infantry in a hardened bunker', () => {
  it('fires at the bunker, for the collapse', () => {
    const battle = open(PLATOON);
    build(battle, [at(battle, 'target').position]);
    battle.session.runAITurn(GameSide.Player);
    const { events } = battle.session.getSession();
    expect(
      events.filter(
        ({ type, actorId }) =>
          type === GameEventType.HexAttackDeclared && actorId === 'attacker',
      ),
    ).toHaveLength(1);
  });

  it('brings the battle to an end, the platoon holding out inside', () => {
    const battle = open(PLATOON);
    const bunker = at(battle, 'target').position;
    build(battle, [bunker]);
    const state = () => battle.session.getSession().currentState;
    const stands = () =>
      battle.session
        .getGrid()
        .hexes.get(coordToKey(bunker))!
        .terrain.includes(TerrainType.Building);
    for (let step = 0; step < 200; step++) {
      if (state().status !== GameStatus.Active) break;
      battle.session.runAITurn(GameSide.Player);
      // Played by the computer too, the platoon would leave the bunker.
      if (!stands()) battle.session.runAITurn(GameSide.Opponent);
      battle.session.advancePhase();
    }
    expect(stands()).toBe(false);
    expect(state().status).toBe(GameStatus.Completed);
    expectReplay(battle);
  });

  it('counts what it shoots beyond the strength of the building for nothing', () => {
    const battle = open(PLATOON);
    const { position } = at(battle, 'target');
    const session = battle.session.getSession();
    build(battle, [position]);
    const built = battle.session.getGrid().hexes.get(coordToKey(position))!;
    build(battle, [position], 1, 5);
    const now = battle.session.getGrid().hexes.get(coordToKey(position))!;
    const { turn, phase } = session.currentState;
    // Built hardened, so nothing but the collapse reaches the platoon.
    const worn = createTerrainChangedEvent(
      session.id,
      session.events.length,
      turn - 1,
      phase,
      {
        hex: position,
        previousTerrain: built.terrain,
        terrain: now.terrain,
        reason: 'weapons_fire',
      },
    );
    const collapse = averageCollapseHarm(at(battle, 'target'), {
      constructionFactor: 5,
      floors: 1,
    });
    expect(collapse).toBeGreaterThan(0);
    const choice = (volley: number) =>
      chooseShelterFire({
        session: { ...session, events: [...session.events, worn] },
        grid: battle.session.getGrid(),
        unit: at(battle, 'attacker'),
        weapons: battle.attacker.weapons,
        shooter: toAIUnitState(
          at(battle, 'attacker'),
          battle.attacker.weapons,
          4,
        ),
        enemies: [
          toAIUnitState(at(battle, 'target'), battle.target.weapons, 4),
        ],
        botPlayer: {
          volleyWorth: () => volley,
          withinHeat: (_unit: unknown, weapons: readonly unknown[]) => weapons,
        } as unknown as IAIPlayer,
        attack: {} as IAttackEvent,
      });
    expect(choice(collapse * 0.9)).toBeDefined();
    expect(choice(collapse * 1.1)).toBeUndefined();
  });
});
