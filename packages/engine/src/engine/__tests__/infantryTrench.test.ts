/**
 * The infantry trench, MegaMek's fortified hex: 48fcb2f64a1b,
 * common/actions/compute/ComputeTerrainMods.java:211-237,421-428 and
 * server/ServerHelper.java:97-118.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IGameCreatedPayload,
  IGameSession,
  IGameUnit,
} from '@/types/gameplay';

import { gameUnit } from '@/__tests__/helpers/roster';
import { loadReplayLibraryNdjson } from '@/lib/events/replay/ReplayLibraryLoadPipeline';
import { createMinimalUnitState } from '@/simulation/runner/SimulationRunnerSupport';
import { Facing, GameEventType, GameSide } from '@/types/gameplay';
import { RECORDED_BATTLE_RELEASE } from '@/types/gameplay/ReplayFidelityVersion';
import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { INFANTRY_PROTECTED } from '@/utils/gameplay/attackRefusal';
import { projectCommittedAttack } from '@/utils/gameplay/combatProjection.committedAttack';
import { roll2d6 } from '@/utils/gameplay/diceTypes';
import { resolveAttack } from '@/utils/gameplay/gameSession';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSessionCore';
import { replayToSequence } from '@/utils/gameplay/gameSessionReplay';
import {
  makeInfantryUnit,
  SAMPLE_BA_INIT,
  SAMPLE_PROTO_INIT,
  SAMPLE_VEHICLE_INIT,
} from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import {
  seedHexTerrainFromGrid,
  terrainFeaturesAt,
} from '@/utils/gameplay/sessionTerrain';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { buildWeaponAttackTargetToHitState } from '@/utils/gameplay/toHit/stateHydration';
import { trenchCoverModifier } from '@/utils/gameplay/toHit/targetCoverDefense';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import type { IAdaptedUnit } from '../types';

import { GameEngine } from '../GameEngine';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import {
  buildWeaponAttackSession,
  makeGrid,
  makeMediumLaser,
  newEvents,
} from './attackSessionFixtures';
import {
  declaration,
  expectRebuild,
  forecast,
  inputFor,
  payloads,
  queue,
  resolveBoth,
  simulate,
} from './rangedAttackAgreementFixtures';

const laser = makeMediumLaser('laser');
const flamer = makeMediumLaser('flamer', { name: 'Flamer' });

const platoon: Partial<IGameUnit> = {
  unitType: UnitType.INFANTRY,
  infantryInit: makeInfantryUnit(),
  armorByLocation: {},
  structureByLocation: { platoon: 28 },
};
const squad: Partial<IGameUnit> = {
  unitType: UnitType.BATTLE_ARMOR,
  battleArmorInit: SAMPLE_BA_INIT,
};
const vehicle: Partial<IGameUnit> = {
  unitType: UnitType.VEHICLE,
  vehicleInit: { ...SAMPLE_VEHICLE_INIT, motionType: GroundMotionType.TRACKED },
};
const proto: Partial<IGameUnit> = {
  unitType: UnitType.PROTOMECH,
  protoMechInit: SAMPLE_PROTO_INIT,
};

const clear = makeGrid(8);
const trench = makeGrid(8, [
  { coord: { q: 0, r: -2 }, terrain: TerrainType.Trench },
]);

/** A 'Mech two hexes from a target that stands in the middle hex's north. */
function battle(target: Partial<IGameUnit>, board = trench): IGameSession {
  return buildWeaponAttackSession({
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: { q: 0, r: 0 },
        facing: Facing.North,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: { q: 0, r: -2 },
        facing: Facing.South,
        details: target,
      },
    ],
    setup: { hexTerrain: seedHexTerrainFromGrid(board) },
  });
}

/** The shot as the player declares it, previews it and a bot forecasts it. */
function playersShot(
  target: Partial<IGameUnit>,
  weapon: IWeapon = laser,
  board = trench,
) {
  const session = battle(target, board);
  const input = inputFor(session, [weapon], board);
  const declared = declaration(
    newEvents(session, applyInteractiveSessionAttack(input)),
  );
  const preview = projectCommittedAttack({
    input,
    weaponAttacks: buildWeaponAttacks(input.weaponIds, [weapon]),
    targetHex: session.currentState.units.e1.position,
  });
  expect({
    preview: preview?.toHitNumber,
    bot: forecast(session, weapon, board),
  }).toEqual({ preview: declared.toHitNumber, bot: declared.toHitNumber });
  return {
    toHit: declared.toHitNumber,
    lines: declared.modifiers.filter(({ name }) => name === 'Trench'),
  };
}

/** The same, and as the simulator declares it. */
function shot(
  target: Partial<IGameUnit>,
  weapon: IWeapon = laser,
  board = trench,
) {
  const played = playersShot(target, weapon, board);
  const { events } = simulate(
    battle(target, board),
    weapon,
    undefined,
    1,
    board,
  );
  expect(declaration(events).toHitNumber).toBe(played.toHit);
  return played;
}

describe('infantry in a trench', () => {
  it.each([
    ['a platoon', platoon],
    ['battle armor', squad],
  ])('makes %s 2 harder to hit and says so', (_label, target) => {
    const open = shot(target, laser, clear);
    const dug = shot(target);
    expect(dug.toHit).toBe(open.toHit + 2);
    expect(open.lines).toEqual([]);
    expect(dug.lines).toEqual([
      expect.objectContaining({ value: 2, source: 'terrain' }),
    ]);
  });

  it('does nothing against a flamer', () => {
    expect(shot(platoon, flamer)).toEqual(shot(platoon, flamer, clear));
    expect(shot(squad, flamer)).toEqual(shot(squad, flamer, clear));
  });

  it('does nothing against an area-effect weapon, and waits for a weapon', () => {
    const { e1 } = battle(platoon).currentState.units;
    const target = buildWeaponAttackTargetToHitState(
      e1,
      false,
      terrainFeaturesAt(trench, e1.position),
    );
    const line = (id?: string, name?: string) =>
      trenchCoverModifier(target, id, name)?.value ?? 0;
    expect(line('laser', 'Medium Laser')).toBe(2);
    expect(line('p1-3', 'Sniper Cannon')).toBe(0);
    expect(line('p1-3', 'Arrow IV')).toBe(0);
    expect(line()).toBe(0);
  });

  it.each([
    ["a 'Mech", {}],
    ['a vehicle', vehicle],
    ['a ProtoMech', proto],
  ])('does nothing for %s', (_label, target) => {
    expect(shot(target)).toEqual(shot(target, laser, clear));
  });

  it('gives each weapon of one volley its own number', () => {
    const numbers = (board: typeof trench) => {
      const session = battle(platoon, board);
      const volley = applyInteractiveSessionAttack(
        inputFor(session, [laser, flamer], board),
      );
      const { weaponAttacks, toHitNumber } = declaration(
        newEvents(session, volley),
      );
      return weaponAttacks?.map((w) => w.toHitNumber ?? toHitNumber);
    };
    const [openLaser = 0, openFlamer = 0] = numbers(clear) ?? [];
    expect(numbers(trench)).toEqual([openLaser + 2, openFlamer]);
  });

  it('halves what a hit does to a platoon, in both engines and on replay', () => {
    const losses = (board: typeof trench) => {
      const session = battle(platoon, board);
      const { live, events, runner } = resolveBoth(
        session,
        [6, 5, 3, 3, 3, 3],
        [laser],
        board,
      );
      const left = live.currentState.units.e1.combatState;
      expect(runner.state.units.e1.combatState).toEqual(left);
      expect(payloads(events, GameEventType.DamageApplied)).toEqual(
        payloads(runner.events, GameEventType.DamageApplied),
      );
      expectRebuild(live.events, live, 'e1');
      return 28 - (live.currentState.units.e1.structure.platoon ?? 0);
    };
    const open = losses(clear);
    expect(open).toBeGreaterThan(0);
    expect(open).toBe(2 * losses(trench));
  });
});

/**
 * A fortified hex may hold a building too. LosEffects.java:1047-1049,1200-1204
 * bars every shot from outside, and ComputeTerrainMods.java:211-237 then adds
 * its +2 to the shots left, those from inside. ServerHelper.java:97-118 counts
 * both hexes as not in the open, so the trench changes no damage there.
 */
describe('infantry in a building that also has a trench', () => {
  const NORTH = [0, -1, -2].map((r) => ({ q: 0, r }));
  const building = (hexes: typeof NORTH, dug: boolean) =>
    makeGrid(
      8,
      hexes.map((coord) => ({
        coord,
        terrain: terrainStringFromFeatures([
          {
            type: TerrainType.Building,
            level: 3,
            constructionFactor: 40,
            buildingId: 'block',
          },
          ...(dug && coord.r === -2
            ? [{ type: TerrainType.Trench, level: 1 }]
            : []),
        ]),
      })),
    );

  // The simulator's computer fires at the building instead, the easier target.
  it.each([
    ['a platoon', platoon, 4, 6],
    ['battle armor', squad, 5, 7],
  ])('makes %s 2 harder to hit from inside', (_label, target, open, inside) => {
    const plain = playersShot(target, laser, building(NORTH, false));
    const dug = playersShot(target, laser, building(NORTH, true));
    expect([plain.toHit, dug.toHit]).toEqual([open, inside]);
    expect(dug.lines).toHaveLength(1);
  });

  it('does not change what a hit from inside does', () => {
    const losses = (board: typeof trench) => {
      const session = battle(platoon, board);
      const declared = applyInteractiveSessionAttack(
        inputFor(session, [laser], board),
      );
      const die = queue([6, 5, 3, 3, 3, 3]);
      const fired = resolveAttack(
        declared,
        declared.events.find(
          ({ type }) => type === GameEventType.AttackDeclared,
        )!,
        () => roll2d6(die),
        die,
        undefined,
        board,
      );
      expectRebuild(fired.events, fired, 'e1');
      return 28 - (fired.currentState.units.e1.structure.platoon ?? 0);
    };
    expect({
      open: losses(clear),
      trench: losses(trench),
      building: losses(building(NORTH, false)),
      both: losses(building(NORTH, true)),
    }).toEqual({ open: 2, trench: 1, building: 1, both: 1 });
  });

  it.each([false, true])(
    'bars every shot from outside, as without a trench (dug %s)',
    (dug) => {
      const board = building(NORTH.slice(2), dug);
      const session = battle(platoon, board);
      const input = inputFor(session, [laser], board);
      const events = newEvents(session, applyInteractiveSessionAttack(input));
      expect(payloads(events, GameEventType.AttackDeclared)).toEqual([]);
      expect(payloads(events, GameEventType.AttackInvalid)).toEqual([
        expect.objectContaining({ details: INFANTRY_PROTECTED }),
      ]);
    },
  );
});

describe('the recording of a battle with a trench', () => {
  const opening = (session: IGameSession) =>
    session.events[0]!.payload as IGameCreatedPayload;

  it('is version 5 only when the map has a trench', () => {
    expect(opening(battle(platoon)).replayFidelityVersion).toBe(5);
    expect(opening(battle(platoon, clear)).replayFidelityVersion).toBe(
      RECORDED_BATTLE_RELEASE.writer,
    );
    const woods = makeGrid(8, [
      { coord: { q: 0, r: -2 }, terrain: TerrainType.HeavyWoods },
    ]);
    expect(opening(battle(platoon, woods)).replayFidelityVersion).toBe(
      RECORDED_BATTLE_RELEASE.writer,
    );
  });

  // Two 'Mechs that close in and shoot until one side is gone or time is up.
  const wholeBattle = (sequencedTurns: boolean) => {
    const fighter = (id: string, side: GameSide, r: number) =>
      ({
        ...createMinimalUnitState(id, side, { q: 0, r }),
        walkMP: 4,
        runMP: 6,
        jumpMP: 0,
        weapons: [makeMediumLaser(`${id}-laser`)],
      }) as unknown as IAdaptedUnit;
    return new GameEngine({
      seed: 42,
      turnLimit: 5,
      mapRadius: 8,
      grid: trench,
      sequencedTurns,
    }).runToCompletion(
      [fighter('player-1', GameSide.Player, 4)],
      [fighter('opponent-1', GameSide.Opponent, -4)],
      [
        gameUnit('player-1', GameSide.Player),
        gameUnit('opponent-1', GameSide.Opponent),
      ],
    );
  };

  it.each([
    [true, 'alternating'],
    [false, 'six-phase'],
  ])(
    'reopens a whole battle in its own order of play (alternating %s)',
    (sequencedTurns, turnSequence) => {
      const played = wholeBattle(sequencedTurns);
      expect(opening(played)).toMatchObject({
        replayFidelityVersion: 5,
        turnSequence,
      });
      expect(played.currentState.sequencedTurns ?? false).toBe(sequencedTurns);
      expect(played.currentState.turn).toBeGreaterThan(1);
      expect(
        payloads(played.events, GameEventType.AttackDeclared).length,
      ).toBeGreaterThan(0);

      // Saved as text, opened by the replay library and folded again.
      const saved = played.events.map((e) => JSON.stringify(e)).join('\n');
      const loaded = loadReplayLibraryNdjson(saved, 'trench-battle');
      if (loaded.kind !== 'loaded') throw new Error(JSON.stringify(loaded));
      expect(loaded.events).toEqual(
        saved.split('\n').map((line) => JSON.parse(line)),
      );
      const reopened = hydrateGameSessionFromEvents(played.id, loaded.events);
      expect(reopened.currentState).toEqual(played.currentState);
      for (const { sequence } of played.events)
        expect(
          replayToSequence(reopened, sequence).sequencedTurns ?? false,
        ).toBe(sequencedTurns);
    },
  );
});
