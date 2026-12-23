import { filterPlannableWeapons } from '@/simulation/ai/AttackAIWeaponSelection';
import { toAIUnitState } from '@/simulation/runner/SimulationRunnerSupport';
/**
 * MegaMek 48fcb2f64a1b, LosEffects.java:497-520,560-576,624-628,
 * Compute.java:2003-2017,2114-2124 and Dropship.java:581-589.
 */
import {
  Facing,
  FiringArc,
  GameEventType,
  GameSide,
  RangeBracket,
  TerrainType,
  type IHexGrid,
} from '@/types/gameplay';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';
import { resolveTargetDamageableCoverProvider } from '@/utils/gameplay/damageableCover';
import { declareAttack } from '@/utils/gameplay/gameSession';
import { SAMPLE_GROUNDED_DROPSHIP } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import {
  calculateOccupiedLOS,
  resolveOccupiedLineOfSightContext,
} from '@/utils/gameplay/lineOfSight.occupied';
import {
  createGridFromHexTerrain,
  seedHexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';
import { weaponAttackDistance } from '@/utils/gameplay/weaponAttackDistance';

import { declareAuthoritativeAIAttack } from '../aiAttackDeclaration';
import { applyInteractiveSessionAttack } from '../InteractiveSession.actions.attack';
import { deriveCommittedAttackProjection } from '../InteractiveSession.actions.attackProjection';
import {
  buildWeaponAttackSession,
  makeGrid,
  makeMediumLaser,
  newEvents,
  playerC3Network,
} from './attackSessionFixtures';
import {
  declaration,
  forecast,
  inputFor,
  payloads,
  plan,
  resolveBoth,
  simulate,
} from './rangedAttackAgreementFixtures';

const origin = { q: 0, r: 0 };
const ship = SAMPLE_GROUNDED_DROPSHIP;
const laser = makeMediumLaser('laser');
const hill = makeGrid(8, [{ coord: { q: 2, r: 0 }, elevation: 5 }]);
const flat = makeGrid(8);
type ShipRole = 'attacker' | 'target' | 'both' | 'neither';

function battle(role: ShipRole, grid: IHexGrid, separation = 4) {
  const far = { q: separation, r: 0 };
  const reverse = role === 'attacker';
  return buildWeaponAttackSession({
    setup: { hexTerrain: seedHexTerrainFromGrid(grid) },
    units: [
      {
        id: 'p1',
        side: GameSide.Player,
        position: reverse ? far : origin,
        facing: reverse ? Facing.Northwest : Facing.Southeast,
        details: role === 'attacker' || role === 'both' ? ship : undefined,
      },
      {
        id: 'e1',
        side: GameSide.Opponent,
        position: reverse ? origin : far,
        facing: Facing.North,
        details: role === 'target' || role === 'both' ? ship : undefined,
      },
    ],
  });
}

describe('a grounded DropShip firing or targeted from its seven hexes', () => {
  it.each(['attacker', 'target'] as const)(
    'uses the session roster when a legacy %s has no state type',
    (role) => {
      // An original log without a type cannot initialize native armor. A
      // roster supplied later can establish geometry, never the missing hull.
      const base = battle('neither', flat, 4);
      const id = role === 'attacker' ? 'p1' : 'e1';
      const session = {
        ...base,
        units: base.units.map((unit) =>
          unit.id === id ? { ...unit, unitType: ship.unitType } : unit,
        ),
      };
      expect(session.currentState.units[id].unitType).toBeUndefined();
      const input = inputFor(session, [laser], flat);
      const mounts = buildWeaponAttacks(input.weaponIds, [laser]);
      const projected = deriveCommittedAttackProjection({
        input,
        weaponAttacks: mounts,
        targetHex: session.currentState.units.e1.position,
      });
      expect(projected?.distance).toBe(3);
      if (role === 'target')
        expect(projected?.attackInvalidReason).toBe('InvalidTarget');
      else expect(projected?.toHitNumber).toBe(4);
      for (const result of [
        declareAttack(session, 'p1', 'e1', mounts, 4, RangeBracket.Medium),
        applyInteractiveSessionAttack({ ...input, grid: undefined }),
        applyInteractiveSessionAttack(input),
      ]) {
        if (role === 'target') {
          expect(newEvents(session, result)).toMatchObject([
            {
              type: GameEventType.AttackInvalid,
              payload: {
                reason: 'InvalidTarget',
                details: projected?.attackInvalidDetails,
              },
            },
          ]);
        } else {
          expect(declaration(newEvents(session, result)).toHitNumber).toBe(4);
        }
        expect(result.currentState.units[id].unitType).toBeUndefined();
      }
    },
  );

  // MegaMek 48fcb2f64, ComputeArc.java:162-163, UnitPosition.java:92-103,
  // FacingArc.java:153-166. Only the target contributes secondary positions.
  it.each([
    { role: 'target', coord: { q: 3, r: -2 }, permitted: true },
    { role: 'target', coord: { q: 4, r: -1 }, permitted: false },
    { role: 'neither', coord: { q: 3, r: -2 }, permitted: false },
    { role: 'attacker', coord: { q: 3, r: -2 }, permitted: false },
  ])(
    'tests every occupied target hex from the shooter center ($role, $coord)',
    ({ role, coord, permitted }) => {
      const session = buildWeaponAttackSession({
        setup: { hexTerrain: seedHexTerrainFromGrid(flat) },
        units: [
          {
            id: 'p1',
            side: GameSide.Player,
            position: origin,
            facing: Facing.North,
            details: role === 'attacker' ? ship : undefined,
          },
          {
            id: 'e1',
            side: GameSide.Opponent,
            position: coord,
            facing: Facing.North,
            details: role === 'target' ? ship : undefined,
          },
        ],
      });
      const front = makeMediumLaser('front', {
        location: 'center_torso',
        mountingArc: FiringArc.Front,
      });
      const input = inputFor(session, [front], flat);
      const projection = deriveCommittedAttackProjection({
        input,
        weaponAttacks: buildWeaponAttacks(input.weaponIds, [front]),
        targetHex: coord,
      });
      expect(projection).toMatchObject({
        attackable: permitted,
        inArc: permitted,
        weaponRangeOptions: [{ inArc: permitted, available: permitted }],
      });
      const { p1, e1 } = session.currentState.units;
      expect(
        filterPlannableWeapons(
          toAIUnitState(p1, [front]),
          toAIUnitState(e1, []),
        ),
      ).toEqual(permitted ? [front] : []);
      const bot = declareAuthoritativeAIAttack({
        ...input,
        attackEvent: plan(front),
      });
      const runner = simulate(session, front, plan(front), 1, flat);
      const live = applyInteractiveSessionAttack(input);
      if (permitted) {
        expect(projection).toMatchObject({ distance: 2, toHitNumber: 4 });
        for (const events of [
          newEvents(session, live),
          newEvents(session, bot),
          runner.events,
        ]) {
          expect(declaration(events).toHitNumber).toBe(4);
        }
      } else {
        expect(bot).toBe(session);
        expect(runner.d6Roller).not.toHaveBeenCalled();
        for (const events of [newEvents(session, live), runner.events]) {
          expect(events).toMatchObject([
            {
              type: GameEventType.AttackInvalid,
              payload: { reason: 'OutOfArc' },
            },
          ]);
        }
      }
    },
  );

  it.each(['target', 'attacker'] as const)(
    'a hill blocks the center but leaves a clear line for the %s',
    (role) => {
      const session = battle(role, hill);
      const { units } = session.currentState;
      const ctx = resolveOccupiedLineOfSightContext({
        grid: hill,
        units,
        optionalRules: [],
      });
      const result = calculateOccupiedLOS(
        ctx,
        units.p1.position,
        units.e1.position,
        'p1',
        'e1',
        units,
      );
      expect(result.hasLOS).toBe(true);
      expect(result.interveningHexes).not.toContainEqual({ q: 2, r: 0 });
      const input = inputFor(session, [laser], hill);
      const projected = deriveCommittedAttackProjection({
        input,
        weaponAttacks: buildWeaponAttacks(input.weaponIds, [laser]),
        targetHex: units.e1.position,
      });
      expect(projected).toMatchObject({
        attackable: true,
        distance: 3,
        rangeBracket: RangeBracket.Short,
        toHitNumber: 4,
      });
      for (const events of [
        newEvents(session, applyInteractiveSessionAttack(input)),
        newEvents(
          session,
          declareAuthoritativeAIAttack({ ...input, attackEvent: plan(laser) }),
        ),
        simulate(session, laser, plan(laser), 1, hill).events,
      ]) {
        expect(declaration(events).toHitNumber).toBe(4);
      }
      expect(forecast(session, laser, hill)).toBe(4);
    },
  );

  it.each([
    ['target', 4, 3, 4],
    ['attacker', 4, 3, 4],
    ['both', 5, 3, 4],
    ['neither', 4, 4, 6],
  ] as const)(
    'measures the nearest pair independently of the first clear line (%s)',
    (role, separation, distance, toHitNumber) => {
      const session = battle(role, flat, separation);
      const input = inputFor(session, [laser], flat);
      const projected = deriveCommittedAttackProjection({
        input,
        weaponAttacks: buildWeaponAttacks(input.weaponIds, [laser]),
        targetHex: session.currentState.units.e1.position,
      });
      expect(projected?.distance).toBe(distance);
      expect(
        declaration(newEvents(session, applyInteractiveSessionAttack(input)))
          .toHitNumber,
      ).toBe(toHitNumber);
      expect(
        declaration(simulate(session, laser, plan(laser), 1, flat).events)
          .toHitNumber,
      ).toBe(toHitNumber);
      expect(forecast(session, laser, flat)).toBe(toHitNumber);
    },
  );

  it('does not move a ship footprint onto an unrelated aim point or firing origin', () => {
    const { p1, e1 } = battle('both', flat, 6).currentState.units;
    expect(weaponAttackDistance(p1, e1)).toBe(4);
    expect(weaponAttackDistance(p1, e1, { q: 4, r: 0 })).toBe(3);
    expect(weaponAttackDistance(p1, e1, e1.position, { q: 2, r: 0 })).toBe(3);
    expect(weaponAttackDistance(p1, e1, { q: 4, r: 0 }, { q: 2, r: 0 })).toBe(
      2,
    );
  });

  it('keeps the center-only line blocked for ordinary units', () => {
    const session = battle('neither', hill);
    const events = simulate(session, laser, plan(laser), 1, hill).events;
    expect(payloads(events, GameEventType.AttackInvalid)).toEqual([
      expect.objectContaining({ reason: 'NoLineOfSight' }),
    ]);
    expect(payloads(events, GameEventType.AttackDeclared)).toHaveLength(0);
  });

  // Compute.java:1538-1548 checks effective distance, not just equal centers.
  it('rejects an ordinary laser inside the target footprint before declaring or rolling', () => {
    const session = battle('target', flat, 1);
    const input = inputFor(session, [laser], flat);
    const mounts = buildWeaponAttacks(input.weaponIds, [laser]);
    const projected = deriveCommittedAttackProjection({
      input,
      weaponAttacks: mounts,
      targetHex: session.currentState.units.e1.position,
    });
    const runner = simulate(session, laser, plan(laser), 1, flat);
    const details = 'Only infantry weapons shoot at zero range';
    expect(projected).toMatchObject({
      distance: 0,
      attackable: false,
      attackInvalidReason: 'SameHex',
      attackInvalidDetails: details,
      weaponIdsAvailable: [],
      weaponRangeOptions: [{ available: false, blockedReason: details }],
    });
    for (const events of [
      newEvents(session, applyInteractiveSessionAttack(input)),
      newEvents(
        session,
        declareAttack(session, 'p1', 'e1', mounts, 1, RangeBracket.Short),
      ),
      runner.events,
    ]) {
      expect(events).toMatchObject([
        {
          type: GameEventType.AttackInvalid,
          payload: { reason: 'SameHex', details },
        },
      ]);
    }
    expect(
      declareAuthoritativeAIAttack({ ...input, attackEvent: plan(laser) }),
    ).toBe(session);
    expect(runner.d6Roller).not.toHaveBeenCalled();
  });

  // Dropship.java:538-546, LosEffects.java:655-664,736-747,1580-1584.
  it.each([
    [AerospaceMotionType.AERODYNE, 4],
    [AerospaceMotionType.SPHEROID, 9],
  ] as const)(
    'uses the landed %s height of %i at either endpoint',
    (motionType, height) => {
      for (const shipFires of [true, false]) {
        for (const elevation of [height, height + 1]) {
          const far = { q: 5, r: 0 };
          const grid = makeGrid(
            8,
            Array.from({ length: 9 }, (_, index) => ({
              coord: { q: 2, r: index - 4 },
              elevation,
            })),
          );
          const details = { ...ship, motionType };
          const session = buildWeaponAttackSession({
            setup: { hexTerrain: seedHexTerrainFromGrid(grid) },
            units: [
              {
                id: 'p1',
                side: GameSide.Player,
                position: shipFires ? far : origin,
                facing: shipFires ? Facing.Northwest : Facing.Southeast,
                details: shipFires ? details : undefined,
              },
              {
                id: 'e1',
                side: GameSide.Opponent,
                position: shipFires ? origin : far,
                facing: Facing.North,
                details: shipFires ? undefined : details,
              },
            ],
          });
          const input = inputFor(session, [laser], grid);
          const projection = deriveCommittedAttackProjection({
            input,
            weaponAttacks: buildWeaponAttacks(input.weaponIds, [laser]),
            targetHex: session.currentState.units.e1.position,
          });
          const visible = elevation === height;
          expect(projection?.attackable).toBe(visible);
          const live = applyInteractiveSessionAttack(input);
          const runner = simulate(session, laser, plan(laser), 1, grid);
          for (const events of [newEvents(session, live), runner.events]) {
            if (visible) expect(declaration(events).toHitNumber).toBe(6);
            else
              expect(events).toMatchObject([
                {
                  type: GameEventType.AttackInvalid,
                  payload: { reason: 'NoLineOfSight' },
                },
              ]);
          }
        }
      }
    },
  );

  // LosEffects.java:1771-1779 requires the shooter to be no higher than the target.
  it.each([0, 3])(
    'checks cover against the chosen firing hex and ship height at target elevation %i',
    (elevation) => {
      const target = { q: 5, r: -2 };
      const cover = { q: 4, r: -1 };
      const building = {
        type: TerrainType.Building,
        level: 1,
        buildingId: 'factory',
        constructionFactor: 20,
      };
      const grid = createGridFromHexTerrain(8, [
        { coordinate: { q: 4, r: -2 }, elevation: 6, features: [] },
        { coordinate: cover, elevation, features: [building] },
        { coordinate: target, elevation, features: [] },
      ]);
      const session = buildWeaponAttackSession({
        setup: { hexTerrain: seedHexTerrainFromGrid(grid) },
        units: [
          {
            id: 'p1',
            side: GameSide.Player,
            position: origin,
            facing: Facing.Southeast,
            details: ship,
          },
          {
            id: 'e1',
            side: GameSide.Opponent,
            position: target,
            facing: Facing.Northwest,
          },
        ],
      });
      const { units } = session.currentState;
      const ctx = resolveOccupiedLineOfSightContext({
        grid,
        units,
        optionalRules: [],
      });
      const chosen = calculateOccupiedLOS(
        ctx,
        origin,
        target,
        'p1',
        'e1',
        units,
      );
      expect(chosen.lineOrigin).toEqual({ q: 0, r: 1 });
      expect(chosen.targetPartialCover === true).toBe(elevation === 3);
      // A cached trace cannot lend a secondary origin to a different shooter.
      expect(
        resolveTargetDamageableCoverProvider({
          grid,
          attackerPosition: origin,
          targetPosition: target,
          coverOptions: {},
          directLosResult: chosen,
          losOptions: { ...ctx.losOptions, attackerId: 'other' },
        }),
      ).toBeUndefined();
      const { events, runner } = resolveBoth(
        session,
        [5, 5, 2, 3],
        [laser],
        grid,
      );
      for (const log of [events, runner.events]) {
        if (elevation === 0) {
          expect(payloads(log, GameEventType.AttackResolved)).toMatchObject([
            { hit: true },
          ]);
          expect(payloads(log, GameEventType.DamageApplied)).toMatchObject([
            { unitId: 'e1', location: 'right_leg', damage: 5 },
          ]);
          expect(payloads(log, GameEventType.TerrainChanged)).toHaveLength(0);
          continue;
        }
        expect(payloads(log, GameEventType.AttackResolved)).toMatchObject([
          { hit: false },
        ]);
        expect(payloads(log, GameEventType.DamageApplied)).toHaveLength(0);
        expect(payloads(log, GameEventType.TerrainChanged)).toMatchObject([
          {
            hex: cover,
            sourceUnitId: 'p1',
            terrain: terrainStringFromFeatures([
              { ...building, constructionFactor: 15 },
            ]),
          },
        ]);
      }
    },
  );

  // ComputeC3Spotter.java:186-193,221-229; Compute.java:1570-1587.
  it.each([
    { role: 'target', spotterDistance: 4, playtest: false, tn: 4, bonus: true },
    { role: 'target', spotterDistance: 4, playtest: true, tn: 4, bonus: true },
    { role: 'spotter', spotterDistance: 4, playtest: true, tn: 4, bonus: true },
    {
      role: 'attacker',
      spotterDistance: 2,
      playtest: false,
      tn: 6,
      bonus: false,
    },
  ])(
    'uses effective C3 range on the ground ($role, PLAYTEST_3 $playtest)',
    ({ role, spotterDistance, playtest, tn, bonus }) => {
      const session = buildWeaponAttackSession({
        setup: {
          hexTerrain: seedHexTerrainFromGrid(flat),
          c3Network: playerC3Network(),
        },
        optionalRules: playtest ? ['PLAYTEST_3'] : [],
        units: [
          {
            id: 'p1',
            side: GameSide.Player,
            position: origin,
            facing: Facing.Southeast,
            details: role === 'attacker' ? ship : undefined,
          },
          {
            id: 'e1',
            side: GameSide.Opponent,
            position: { q: 7, r: 0 },
            facing: Facing.North,
            details: role === 'target' ? ship : undefined,
          },
          {
            id: 'p2',
            side: GameSide.Player,
            position: { q: 7 - spotterDistance, r: spotterDistance },
            facing: Facing.North,
            details: role === 'spotter' ? ship : undefined,
          },
        ],
      });
      const input = inputFor(session, [laser], flat);
      const projected = deriveCommittedAttackProjection({
        input,
        weaponAttacks: buildWeaponAttacks(input.weaponIds, [laser]),
        targetHex: session.currentState.units.e1.position,
      });
      expect(projected?.toHitNumber).toBe(tn);
      if (bonus) expect(projected?.c3SpotterRange).toBe(3);
      for (const events of [
        newEvents(session, applyInteractiveSessionAttack(input)),
        newEvents(
          session,
          declareAuthoritativeAIAttack({ ...input, attackEvent: plan(laser) }),
        ),
        simulate(session, laser, plan(laser), 1, flat).events,
      ]) {
        const shot = declaration(events);
        expect(shot.toHitNumber).toBe(tn);
        expect(shot.modifiers.some((m) => m.name === 'C3 Network')).toBe(bonus);
      }
      expect(forecast(session, laser, flat)).toBe(tn);
    },
  );
});
