/** What a blast does to the units, woods and building it reaches. */
import { SeededRandom } from '@/simulation/core/SeededRandom';
import { InvariantRunner } from '@/simulation/invariants/InvariantRunner';
import { runAttackPhase } from '@/simulation/runner/phases/weaponAttackRunner';
import {
  Facing,
  GameEventType,
  GamePhase,
  TerrainType,
  type IDamageAppliedPayload,
  type IGameSession,
  type IGameEvent,
  type IHexCoordinate,
  type IInfantryCombatState,
  type IMinefieldChangedPayload,
  type IRepresentedMinefieldState,
  type ITerrainChangedPayload,
} from '@/types/gameplay';
import {
  artilleryBlastEvents,
  unitsInBlast,
} from '@/utils/gameplay/artillery/blastDamage';
import { diceRollerFromD6 } from '@/utils/gameplay/diceTypes';
import { createEventBase } from '@/utils/gameplay/gameEvents/base';
import { appendEvent } from '@/utils/gameplay/gameSessionCore';
import { deriveState } from '@/utils/gameplay/gameState';
import { resolveLandedShells } from '@/utils/gameplay/hexAttackResolution';
import {
  terrainFeaturesFromString,
  terrainStringFromFeatures,
} from '@/utils/gameplay/terrainEncoding';

import { withArtilleryOrder } from '../aiArtillery';
import { createMinimalGrid } from '../GameEngine.helpers';
import { catalogBattle, type ICatalogBattle } from './catalogBattle';

const ARROW_IV = { damage: 20, falloff: 10 };
const ATLAS_C3 = 'battlemechs/3-succession-wars/experimental/Atlas C 3';
const ELEMENTALS = 'battlearmor/Elemental Battle Armor [AP Gauss](Sqd5)';
/** Ice over water of depth 1. */
const FROZEN = terrainStringFromFeatures([
  { type: TerrainType.Ice, level: 1 },
  { type: TerrainType.Water, level: 1 },
]);
const PLATOON = 'infantry/foot-ballistic-rifle-hastati-v';

const positionOf = ({ session }: ICatalogBattle, id: string) =>
  session.getSession().currentState.units[id].position;

function blast(
  battle: ICatalogBattle,
  center: IHexCoordinate,
  grid = createMinimalGrid(20),
) {
  return artilleryBlastEvents(
    battle.session.getSession(),
    { shell: ARROW_IV, center, sourceId: 'attacker' },
    { d6Roller: () => 3, grid },
  );
}

const hits = (events: readonly IGameEvent[], unitId: string) =>
  events
    .filter(({ type }) => type === GameEventType.DamageApplied)
    .map(({ payload }) => payload as IDamageAppliedPayload)
    .filter((payload) => payload.unitId === unitId);

describe('an Arrow IV blast', () => {
  it('reaches the next hex for 10, own side or not, once each', () => {
    const battle = catalogBattle(ATLAS_C3, 1);
    const events = blast(battle, positionOf(battle, 'target'));
    expect(hits(events, 'target').map(({ damage }) => damage)).toEqual([
      5, 5, 5, 5,
    ]);
    expect(hits(events, 'attacker').map(({ damage }) => damage)).toEqual([
      5, 5,
    ]);
    const { units } = battle.session.getSession().currentState;
    expect(
      unitsInBlast(
        units,
        ARROW_IV,
        positionOf(battle, 'target'),
        createMinimalGrid(20),
      ),
    ).toEqual(
      expect.arrayContaining([
        { unitId: 'target', damage: 20 },
        { unitId: 'attacker', damage: 10 },
      ]),
    );
  });

  it('strikes the side that faces the impact', () => {
    const battle = catalogBattle(ATLAS_C3, 8);
    const at = positionOf(battle, 'target');
    expect(battle.session.getSession().currentState.units.target.facing).toBe(
      Facing.South,
    );
    const [behind] = hits(blast(battle, { q: at.q, r: at.r - 1 }), 'target');
    expect(behind.location).toMatch(/rear/);
  });

  it('hits every trooper of a squad for all of it', () => {
    // An Elemental has 10 armor and is the eleventh point.
    const near = catalogBattle(ATLAS_C3, 8, ELEMENTALS);
    const at = positionOf(near, 'target');
    const beside = blast(near, { q: at.q + 1, r: at.r });
    expect(hits(beside, 'target').map(({ damage }) => damage)).toEqual([
      10, 10, 10, 10, 10,
    ]);
    expect(beside.map(({ type }) => type)).not.toContain(
      GameEventType.TrooperKilled,
    );

    const battle = catalogBattle(ATLAS_C3, 8, ELEMENTALS);
    const direct = blast(battle, positionOf(battle, 'target')).map(
      ({ type }) => type,
    );
    expect(
      direct.filter((type) => type === GameEventType.TrooperKilled),
    ).toHaveLength(5);
    expect(
      direct.filter((type) => type === GameEventType.UnitDestroyed),
    ).toHaveLength(1);
  });

  it('takes four times its damage in troopers from a platoon in the open', () => {
    const battle = catalogBattle(ATLAS_C3, 8, PLATOON);
    const before = battle.session.getSession().currentState.units.target
      .combatState as { state?: IInfantryCombatState } | undefined;
    expect(before).toBeDefined();
    const events = blast(battle, positionOf(battle, 'target'));
    expect(events.map(({ type }) => type)).toContain(
      GameEventType.UnitDestroyed,
    );
  });

  // TWGameManager.java:32114-32131, :12153-12163: 40 points of ice, doubled damage.
  it('breaks the ice of its hex, cracks it next door, and drops who stood there', () => {
    const battle = catalogBattle(ATLAS_C3, 8);
    const at = positionOf(battle, 'target');
    const beside = { q: at.q + 1, r: at.r };
    const grid = createMinimalGrid(20);
    const hexes = new Map(grid.hexes);
    for (const hex of [at, beside]) {
      const key = `${hex.q},${hex.r}`;
      hexes.set(key, { ...hexes.get(key)!, terrain: FROZEN });
    }
    const events = blast(battle, at, { ...grid, hexes });
    const left = events
      .filter(({ type }) => type === GameEventType.TerrainChanged)
      .map(({ payload }) => payload as ITerrainChangedPayload)
      .map(({ hex, terrain }) => [hex, terrainFeaturesFromString(terrain)]);
    expect(left).toEqual([
      [at, [expect.objectContaining({ type: TerrainType.Water })]],
      [
        beside,
        expect.arrayContaining([
          expect.objectContaining({ type: TerrainType.Ice, terrainFactor: 20 }),
        ]),
      ],
    ]);
    const types = events.map(({ type }) => type);
    expect(types).toContain(GameEventType.UnitFell);
    expect(types.indexOf(GameEventType.UnitFell)).toBeGreaterThan(
      types.indexOf(GameEventType.TerrainChanged),
    );
  });

  it('strikes the woods and the ice of one hex', () => {
    const at = { q: 3, r: 3 };
    const battle = catalogBattle(ATLAS_C3, 8);
    const grid = createMinimalGrid(20);
    const terrain = terrainStringFromFeatures([
      { type: TerrainType.HeavyWoods, level: 2 },
      ...terrainFeaturesFromString(FROZEN),
    ]);
    const hexes = new Map(grid.hexes);
    hexes.set('3,3', { ...hexes.get('3,3')!, terrain });
    const changes = blast(battle, at, { ...grid, hexes })
      .filter(({ type }) => type === GameEventType.TerrainChanged)
      .map(({ payload }) => payload as ITerrainChangedPayload);
    expect(changes).toHaveLength(2);
    // The ice goes from what the woods had become, not from the first board.
    expect(changes[1].previousTerrain).toBe(changes[0].terrain);
    expect(changes[1].terrain).not.toContain(TerrainType.Ice);
  });

  it('ruins woods with double damage', () => {
    const at = { q: 3, r: 3 };
    const battle = catalogBattle(ATLAS_C3, 8, undefined, [], { woods: [at] });
    const grid = createMinimalGrid(20);
    const hexes = new Map(grid.hexes);
    hexes.set('3,3', { ...hexes.get('3,3')!, terrain: 'heavy_woods' });
    const change = blast(battle, at, { ...grid, hexes }).find(
      ({ type }) => type === GameEventType.TerrainChanged,
    )?.payload as ITerrainChangedPayload;
    // 90 less 40 is 50: heavy woods become light.
    expect(change).toMatchObject({ hex: at, sourceUnitId: 'attacker' });
    expect(change.terrain).toContain('light_woods');
  });
});

describe('the computer', () => {
  const order = (battle: ICatalogBattle) => {
    const session = battle.session.getSession();
    const ordered = withArtilleryOrder({
      session,
      unitId: 'attacker',
      weapons: battle.attacker.weapons,
      weaponsByUnit: new Map(),
      grid: createMinimalGrid(20),
      known: session.currentState.units,
    });
    return ordered.events.slice(session.events.length);
  };

  it('shells an enemy in range', () => {
    const battle = catalogBattle(ATLAS_C3, 8);
    expect(order(battle)).toEqual([
      expect.objectContaining({
        type: GameEventType.HexAttackDeclared,
        payload: expect.objectContaining({
          hex: positionOf(battle, 'target'),
          targetKind: 'artillery',
        }),
      }),
    ]);
  });

  it('shells the same in the simulator, after all other fire', () => {
    const battle = catalogBattle(ATLAS_C3, 8);
    const { sequencedTurns: _, ...state } =
      battle.session.getSession().currentState;
    const events: IGameEvent[] = [];
    runAttackPhase({
      state,
      botPlayer: {
        evaluateRetreat: () => null,
        playMovementPhase: () => null,
        playAttackPhase: () => null,
        playPhysicalAttackPhase: () => null,
      },
      grid: createMinimalGrid(20),
      invariantRunner: new InvariantRunner(),
      violations: [],
      events,
      gameId: 'simulated',
      random: new SeededRandom(3),
      weaponsByUnit: new Map([['attacker', battle.attacker.weapons]]),
      manifestsByUnit: new Map(),
    });
    const types = events.map(({ type }) => type);
    expect(types[0]).toBe(GameEventType.HexAttackDeclared);
    expect(types).toContain(GameEventType.HexAttackResolved);
    expect(types).toContain(GameEventType.AmmoConsumed);
  });

  it('holds its fire when no shell can reach', () => {
    expect(order(catalogBattle(ATLAS_C3, 4))).toEqual([]);
  });
});

// ArtilleryWeaponDistantFireHandler.java:534-540, Minefield.java:62.
describe('a shell that lands on a minefield', () => {
  const FIELD: IRepresentedMinefieldState = {
    damagePerLeg: 6,
    density: 5,
    source: 'scenario',
  };
  /** A shell on `at` with a field there; the target stands elsewhere. */
  function land(
    dice: readonly number[],
    { field = FIELD, homing = false, aside = 0 } = {},
  ) {
    const scout = catalogBattle(ATLAS_C3, 10);
    const { q, r } = positionOf(scout, 'target');
    const at = { q: q - 6, r };
    const battle = catalogBattle(ATLAS_C3, 10, undefined, [], {
      minefields: { [`${at.q + aside},${at.r}`]: field },
    });
    const before = battle.session.getSession();
    const shot: IGameSession = appendEvent(before, {
      ...createEventBase(
        before.id,
        before.events.length,
        GameEventType.HexAttackResolved,
        before.currentState.turn,
        GamePhase.WeaponAttack,
        'attacker',
      ),
      payload: {
        attackerId: 'attacker',
        hex: at,
        targetKind: 'artillery',
        weaponId: 'arrow-iv',
        weaponName: 'Arrow IV',
        roll: 9,
        toHitNumber: 4,
        hit: !homing,
        damage: 20,
        heat: 10,
        shotsFired: 1,
        landed: at,
        ...(homing && { homing: {} }),
      },
    });
    let drawn = 0;
    const after = resolveLandedShells(
      shot,
      before.events.length,
      diceRollerFromD6(() => dice[drawn++] ?? 1),
      createMinimalGrid(20),
    );
    return {
      changes: after.events
        .filter(({ type }) => type === GameEventType.MinefieldChanged)
        .map(({ payload }) => payload as IMinefieldChangedPayload),
      left: Object.keys(after.currentState.minefields ?? {}).length,
      drawn,
      at,
      after,
    };
  }

  it('clears it on a 10', () => {
    const { changes, left, at, after } = land([5, 5]);
    expect(changes).toEqual([
      {
        operation: 'remove',
        hex: at,
        minefield: FIELD,
        reason: 'clearing',
        sourceUnitId: 'attacker',
      },
    ]);
    expect(left).toBe(0);
    expect(deriveState(after.id, after.events).minefields).toEqual(
      after.currentState.minefields,
    );
  });

  it('leaves it on a 9', () => {
    expect(land([5, 4])).toMatchObject({ changes: [], left: 1, drawn: 2 });
  });

  it.each([
    ['the next hex', { aside: 1 }],
    ['the hex a homing round splashes', { homing: true }],
    ['a hex whose mines are spent', { field: { ...FIELD, detonated: true } }],
  ])('rolls nothing for %s', (_, setting) => {
    expect(land([6, 6], setting)).toMatchObject({
      changes: [],
      left: 1,
      drawn: 0,
    });
  });
});
