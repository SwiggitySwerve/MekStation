/** Nobody outside a building can shoot at the infantry inside it: not in the
 * forecast, the order, the resolution or the computer's choice. */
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
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { previewHexAttack } from '@/utils/gameplay/hexAttack';
import { coordToKey, hexLine } from '@/utils/gameplay/hexMath';
import { weaponRangeProfile } from '@/utils/gameplay/range';
import { spotRefusal } from '@/utils/gameplay/spotRefusal';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';

import { toAIUnitState } from '../GameEngine.helpers';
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
    expectReplay(battle);
  });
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
});
