/**
 * Phase 2 F3 regression suite: explicit LOS `optionalRules` (`ADVANCED_COMBAT_TAC_OPS_LOS1`
 * vs standard TW `[]` vs omitted legacy default) and occupied blockers for grounded
 * large units (DropShips) across authoritative visibility (`visibility.ts`),
 * engine attack visibility validation (`InteractiveSession.actions.attackValidation.ts`),
 * P2P fog-safe movement/attack translators (`intentTranslationCombatTranslators.ts`),
 * `filterEventForPlayer` / `FogOfWarVisibilityCache` (`fogOfWar.ts`), and
 * `redactEventsForViewer` (`fogEventProjection.ts`).
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/LosEffects.java:878,918,1569,1579,1630,1663,1689,1736,1754,1975`
 *   (`ADVANCED_COMBAT_TAC_OPS_LOS1` diagram LOS vs standard TW non-diagram LOS)
 * - `megamek/src/megamek/common/LosEffects.java:1536-1548,2050-2060`
 *   (grounded DropShips block LOS as 10-level tall buildings; airborne/spaceborne excluded)
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:25882-25885`,
 *   `megamek/src/megamek/server/ServerHelper.java:401-407`
 *   (authoritative double-blind visibility delegates to `LosEffects.calculateLOS`)
 */

import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackInvalidPayload,
  IGameEvent,
  IGameSession,
  IGameState,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IMovementCapability,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';

import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  filterEventForPlayer,
  filterEventForSpectator,
  FogOfWarVisibilityCache,
} from '@/lib/multiplayer/server/fogOfWar';
import {
  buildDeclareAttackIntent,
  buildDeclareMovementIntent,
  translateIntentToEvents,
} from '@/lib/p2p/intentTranslation';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  LockState,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { redactEventsForViewer } from '@/utils/gameplay/fogEventProjection';
import {
  createHeatGeneratedEvent,
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { coordToKey } from '@/utils/gameplay/hexMath';
import {
  buildVisibilityState,
  canPlayerSeeUnit,
  visibleUnitsForPlayer,
} from '@/utils/gameplay/visibility';

const PLAYER_ID = 'pid_player';
const OPPONENT_ID = 'pid_opponent';

const MEDIUM_LASER: IWeapon = {
  id: 'ml-1',
  name: 'Medium Laser',
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 5,
  heat: 3,
  minRange: 0,
  ammoPerTon: -1,
  destroyed: false,
  location: 'RIGHT_TORSO',
};

const MEDIUM_LASER_STATUS: IWeaponStatus = {
  id: MEDIUM_LASER.id,
  name: MEDIUM_LASER.name,
  location: 'RIGHT_TORSO',
  destroyed: false,
  firedThisTurn: false,
  heat: MEDIUM_LASER.heat,
  damage: MEDIUM_LASER.damage,
  ranges: { short: 3, medium: 6, long: 9 },
};

const WALK6_RUN9: IMovementCapability = {
  walkMP: 6,
  runMP: 9,
  jumpMP: 0,
  movementHeatProfile: 'mek',
};

function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
  occupantId: string | null = null,
): IHex {
  return { coord: { q, r }, occupantId, terrain, elevation };
}

function makeGrid(hexes: readonly IHex[], radius = 12): IHexGrid {
  const hexMap = new Map<string, IHex>();
  for (const hex of hexes) {
    hexMap.set(coordToKey(hex.coord), hex);
  }
  return { config: { radius }, hexes: hexMap };
}

/**
 * Elevated mid-path woods sightline where:
 * - Standard TW non-diagram LOS (`optionalRules: []`, `tacOpsLosDiagram: false`) -> HAS LOS (density 1 <= 2).
 * - TacOps LOS1 diagram LOS (`['ADVANCED_COMBAT_TAC_OPS_LOS1']` or omitted default) -> BLOCKED (density 3 > 2).
 */
function makeElevatedMidPathWoodsGrid(): IHexGrid {
  return makeGrid([
    makeHex(0, 0, TerrainType.Clear, 2),
    makeHex(1, 0, TerrainType.Clear, 0),
    makeHex(2, 0, TerrainType.HeavyWoods, 0),
    makeHex(3, 0, TerrainType.LightWoods, 0),
    makeHex(4, 0, TerrainType.Clear, 0),
  ]);
}

function makeFlatLineGrid(
  qMax = 4,
  overrides: Readonly<Record<string, Partial<IHex>>> = {},
): IHexGrid {
  const hexes: IHex[] = [];
  for (let q = 0; q <= qMax; q++) {
    const base = makeHex(q, 0, TerrainType.Clear, 0);
    hexes.push({ ...base, ...(overrides[`${q},0`] ?? {}) });
  }
  return makeGrid(hexes);
}

function makeUnitState(
  id: string,
  side: GameSide,
  position: IHexCoordinate,
  overrides: Partial<IUnitGameState> = {},
): IUnitGameState {
  return {
    id,
    side,
    position,
    facing: Facing.Southeast,
    heat: 0,
    movementThisTurn: MovementType.Stationary,
    hexesMovedThisTurn: 0,
    armor: {},
    structure: {},
    destroyedLocations: [],
    destroyedEquipment: [],
    ammo: {},
    pilotWounds: 0,
    pilotConscious: true,
    destroyed: false,
    lockState: LockState.Pending,
    ...overrides,
  };
}

function makeAeroState(overrides: {
  readonly altitude: number;
  readonly airborneState: 'grounded' | 'airborne';
  readonly offMap?: boolean;
  readonly destroyed?: boolean;
}) {
  const state = createAerospaceCombatState({
    maxSI: 10,
    armorByArc: { nose: 20, leftSide: 20, rightSide: 20, aft: 20 },
    heatSinks: 20,
    fuelPoints: 100,
    safeThrust: 3,
    maxThrust: 5,
  });
  state.altitude = overrides.altitude;
  state.airborneState = overrides.airborneState;
  state.offMap = overrides.offMap ?? false;
  state.destroyed = overrides.destroyed ?? false;
  return { kind: 'aero' as const, state };
}

function makeVisibilityState(
  units: readonly IUnitGameState[],
  options: {
    readonly grid?: IHexGrid;
    readonly optionalRules?: readonly string[];
  } = {},
) {
  const unitMap: Record<string, IUnitGameState> = {};
  for (const unit of units) {
    unitMap[unit.id] = unit;
  }
  const baseState: IGameState = {
    gameId: 'game-vis-f3',
    status: GameStatus.Active,
    turn: 1,
    phase: GamePhase.WeaponAttack,
    activationIndex: 0,
    units: unitMap,
    turnEvents: [],
  };
  return buildVisibilityState(baseState, {
    sideOwners: {
      [GameSide.Player]: PLAYER_ID,
      [GameSide.Opponent]: OPPONENT_ID,
    },
    ...(options.grid !== undefined ? { grid: options.grid } : {}),
    ...(options.optionalRules !== undefined
      ? { optionalRules: options.optionalRules }
      : {}),
  });
}

function buildWeaponAttackSession(options: {
  readonly fogOfWar: boolean;
  readonly optionalRules: readonly string[];
  readonly units: readonly (IGameUnit & {
    readonly position: IHexCoordinate;
    readonly facing?: Facing;
  })[];
  readonly stopAtMovementPhase?: boolean;
}): IGameSession {
  const baseUnits: IGameUnit[] = options.units.map(
    ({ position: _pos, facing: _facing, ...unit }) => unit,
  );
  let session = createGameSession(
    {
      mapRadius: 12,
      turnLimit: 10,
      victoryConditions: [],
      fogOfWar: options.fogOfWar,
      optionalRules: options.optionalRules,
    },
    baseUnits,
    { id: 'session-vis-f3' },
  );
  session = {
    ...session,
    sideOwners: {
      [GameSide.Player]: PLAYER_ID,
      [GameSide.Opponent]: OPPONENT_ID,
    },
  };
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 4);
  session = advancePhase(session);
  expect(session.currentState.phase).toBe(GamePhase.Movement);

  for (const unit of options.units) {
    const current = session.currentState.units[unit.id];
    session = appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        unitId: unit.id,
        from: current.position,
        to: unit.position,
        facing: unit.facing ?? Facing.Southeast,
        movementType: MovementType.Stationary,
        mpUsed: 0,
        heatGenerated: 0,
      }),
    );
    if (!options.stopAtMovementPhase) {
      session = appendEvent(
        session,
        createMovementLockedEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          unit.id,
        ),
      );
    }
  }

  if (!options.stopAtMovementPhase) {
    session = advancePhase(session);
    expect(session.currentState.phase).toBe(GamePhase.WeaponAttack);
  }
  return session;
}

describe('Phase 2 F3 authoritative visibility rules parity', () => {
  describe('explicit LOS optionalRules and omitted-vs-[] preservation', () => {
    it('distinguishes omitted optionalRules (legacy diagram LOS), [] (TW non-diagram LOS), and TAC_OPS_LOS1', () => {
      const grid = makeElevatedMidPathWoodsGrid();
      const units = [
        makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
        makeUnitState('e1', GameSide.Opponent, { q: 4, r: 0 }),
      ];

      expect(
        canPlayerSeeUnit(PLAYER_ID, 'e1', makeVisibilityState(units, { grid })),
      ).toBe(false);
      expect(
        canPlayerSeeUnit(
          PLAYER_ID,
          'e1',
          makeVisibilityState(units, { grid, optionalRules: [] }),
        ),
      ).toBe(true);
      expect(
        canPlayerSeeUnit(
          PLAYER_ID,
          'e1',
          makeVisibilityState(units, {
            grid,
            optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
          }),
        ),
      ).toBe(false);
      expect(
        canPlayerSeeUnit(
          PLAYER_ID,
          'e1',
          makeVisibilityState(units, {
            grid,
            optionalRules: ['tac_ops_los1'],
          }),
        ),
      ).toBe(false);
    });

    it('keeps InteractiveSession fog attack validation, P2P translateDeclareAttack, and live attack projection in decision parity', () => {
      const grid = makeElevatedMidPathWoodsGrid();
      const weaponsByUnit = new Map<string, readonly IWeapon[]>([
        ['p1', [MEDIUM_LASER]],
      ]);
      const baseUnits = [
        {
          id: 'p1',
          name: 'Wolverine',
          side: GameSide.Player,
          unitRef: 'wvr-6r',
          pilotRef: 'pilot-p1',
          gunnery: 4,
          piloting: 5,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 'e1',
          name: 'Shadow Hawk',
          side: GameSide.Opponent,
          unitRef: 'shd-2h',
          pilotRef: 'pilot-e1',
          gunnery: 4,
          piloting: 5,
          position: { q: 4, r: 0 },
          facing: Facing.Northwest,
        },
      ];

      const twSession = buildWeaponAttackSession({
        fogOfWar: true,
        optionalRules: [],
        units: baseUnits,
      });
      const twTokens = Object.values(twSession.currentState.units).map((u) =>
        unitStateToToken(u.id, u, { name: u.id, side: u.side }),
      );
      const twProjection = deriveCombatRangeHexes({
        attacker: twTokens.find((t) => t.unitId === 'p1')!,
        targetUnitId: 'e1',
        hexes: [{ q: 4, r: 0 }],
        grid,
        tokens: twTokens,
        weapons: [MEDIUM_LASER_STATUS],
        combatState: twSession.currentState,
        optionalRules: twSession.config.optionalRules,
      })[0];
      expect(twProjection.losState).not.toBe('blocked');
      expect(twProjection.attackable).toBe(true);

      const twAttacked = declareInteractiveSessionAttackGroup({
        session: twSession,
        weaponsByUnit,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: [MEDIUM_LASER.id],
        grid,
      });
      expect(
        twAttacked.events.slice(twSession.events.length).map((e) => e.type),
      ).toContain(GameEventType.AttackDeclared);

      const p2pTwResult = translateIntentToEvents(
        buildDeclareAttackIntent(PLAYER_ID, {
          attackerId: 'p1',
          targetId: 'e1',
          weapons: [MEDIUM_LASER.id],
          toHitNumber: 7,
        }),
        twSession,
        { grid, weaponsByUnit },
      );
      expect(p2pTwResult.ok).toBe(true);

      const tacOpsSession = buildWeaponAttackSession({
        fogOfWar: true,
        optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
        units: baseUnits,
      });
      const tacOpsTokens = Object.values(tacOpsSession.currentState.units).map(
        (u) => unitStateToToken(u.id, u, { name: u.id, side: u.side }),
      );
      const tacOpsProjection = deriveCombatRangeHexes({
        attacker: tacOpsTokens.find((t) => t.unitId === 'p1')!,
        targetUnitId: 'e1',
        hexes: [{ q: 4, r: 0 }],
        grid,
        tokens: tacOpsTokens,
        weapons: [MEDIUM_LASER_STATUS],
        combatState: tacOpsSession.currentState,
        optionalRules: tacOpsSession.config.optionalRules,
      })[0];
      expect(tacOpsProjection.losState).toBe('blocked');
      expect(tacOpsProjection.attackable).toBe(false);

      const tacOpsRejected = declareInteractiveSessionAttackGroup({
        session: tacOpsSession,
        weaponsByUnit,
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: [MEDIUM_LASER.id],
        grid,
      });
      const invalidEvent = tacOpsRejected.events
        .slice(tacOpsSession.events.length)
        .find((e) => e.type === GameEventType.AttackInvalid);
      expect(
        (invalidEvent?.payload as IAttackInvalidPayload | undefined)?.reason,
      ).toBe('TargetNotVisible');

      const p2pTacOpsResult = translateIntentToEvents(
        buildDeclareAttackIntent(PLAYER_ID, {
          attackerId: 'p1',
          targetId: 'e1',
          weapons: [MEDIUM_LASER.id],
          toHitNumber: 7,
        }),
        tacOpsSession,
        { grid, weaponsByUnit },
      );
      expect(p2pTacOpsResult).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Target is not currently visible',
      });

      // Movement fog rejection parity on optionalRules:
      // under TAC_OPS_LOS1, e1 is hidden behind elevated woods -> generic rejection (no occupied leak);
      // under TW [], e1 is visible -> occupied detail preserved.
      const movementByUnit = new Map<string, IMovementCapability>([
        [
          'p1',
          { walkMP: 12, runMP: 18, jumpMP: 0, movementHeatProfile: 'mek' },
        ],
      ]);
      const movePath = [
        { q: 0, r: 0 },
        { q: 1, r: 0 },
        { q: 2, r: 0 },
        { q: 3, r: 0 },
        { q: 4, r: 0 },
      ];
      const tacOpsMoveSession = buildWeaponAttackSession({
        fogOfWar: true,
        optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
        units: baseUnits,
        stopAtMovementPhase: true,
      });
      const tacOpsMove = translateIntentToEvents(
        buildDeclareMovementIntent(PLAYER_ID, {
          unitId: 'p1',
          from: { q: 0, r: 0 },
          to: { q: 4, r: 0 },
          facing: Facing.Southeast,
          movementType: MovementType.Walk,
          mpUsed: 8,
          heatGenerated: 1,
          path: movePath,
        }),
        tacOpsMoveSession,
        { grid, movementByUnit },
      );
      expect(tacOpsMove).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Movement is not legal',
      });

      const twMoveSession = buildWeaponAttackSession({
        fogOfWar: true,
        optionalRules: [],
        units: baseUnits,
        stopAtMovementPhase: true,
      });
      const twMove = translateIntentToEvents(
        buildDeclareMovementIntent(PLAYER_ID, {
          unitId: 'p1',
          from: { q: 0, r: 0 },
          to: { q: 4, r: 0 },
          facing: Facing.Southeast,
          movementType: MovementType.Walk,
          mpUsed: 8,
          heatGenerated: 1,
          path: movePath,
        }),
        twMoveSession,
        { grid, movementByUnit },
      );
      expect(twMove.ok).toBe(false);
      if (!twMove.ok) {
        expect(twMove.reason).toBe('unsupported-intent');
        expect(twMove.detail?.toLowerCase()).toContain('occupied');
      }
    });
  });

  describe('grounded DropShip occupied blockers in authoritative visibility', () => {
    it('blocks visibility behind a live grounded DropShip even when grid hexes have occupantId: null, while keeping the DropShip itself visible', () => {
      const grid = makeFlatLineGrid(3);
      const state = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState(
            'ds-1',
            GameSide.Opponent,
            { q: 1, r: 0 },
            {
              unitType: UnitType.DROPSHIP,
            },
          ),
          makeUnitState(
            'e-behind',
            GameSide.Opponent,
            { q: 2, r: 0 },
            {
              unitType: UnitType.BATTLEMECH,
            },
          ),
        ],
        { grid, optionalRules: [] },
      );

      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-1', state)).toBe(true);
      expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', state)).toBe(false);
      expect(visibleUnitsForPlayer(PLAYER_ID, state)).toEqual(['ds-1', 'p1']);
    });

    it('still blocks visibility when a grounded DropShip shares its intervening hex with a non-DropShip unit', () => {
      const grid = makeFlatLineGrid(3);
      const state = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState(
            'ds-1',
            GameSide.Player,
            { q: 1, r: 0 },
            {
              unitType: UnitType.DROPSHIP,
            },
          ),
          makeUnitState(
            'ally-mech',
            GameSide.Player,
            { q: 1, r: 0 },
            {
              unitType: UnitType.BATTLEMECH,
            },
          ),
          makeUnitState('e-behind', GameSide.Opponent, { q: 2, r: 0 }),
        ],
        { grid, optionalRules: [] },
      );

      // Move ally-mech to a non-seeing position? No, ally-mech at (1,0) is adjacent to (2,0)!
      // Use an enemy mech sharing (1,0) with the grounded DropShip so only p1 is observing.
      const sharedEnemyState = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState(
            'ds-1',
            GameSide.Opponent,
            { q: 1, r: 0 },
            {
              unitType: UnitType.DROPSHIP,
            },
          ),
          makeUnitState(
            'e-escort',
            GameSide.Opponent,
            { q: 1, r: 0 },
            {
              unitType: UnitType.BATTLEMECH,
            },
          ),
          makeUnitState('e-behind', GameSide.Opponent, { q: 2, r: 0 }),
        ],
        { grid, optionalRules: [] },
      );

      expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', sharedEnemyState)).toBe(
        false,
      );
      expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', state)).toBe(true);
    });

    it('ignores stale grid occupantId after a DropShip moves and blocks along its live position', () => {
      // Live ship at (-1,1): its seven-hex footprint (Dropship.java:581-589)
      // fills (0,1) on (0,0) -> (0,2) but not the stale (1,0) on (0,0) -> (2,0).
      // Before the footprint the ship sat at (0,1), whose footprint now also
      // fills (1,0).
      const grid = makeGrid([
        makeHex(0, 0),
        makeHex(1, 0, TerrainType.Clear, 0, 'ds-1'),
        makeHex(2, 0),
        makeHex(-1, 1),
        makeHex(0, 1),
        makeHex(0, 2),
      ]);
      const state = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState(
            'ds-1',
            GameSide.Opponent,
            { q: -1, r: 1 },
            {
              unitType: UnitType.DROPSHIP,
            },
          ),
          makeUnitState('e-east', GameSide.Opponent, { q: 2, r: 0 }),
          makeUnitState('e-south', GameSide.Opponent, { q: 0, r: 2 }),
        ],
        { grid, optionalRules: [] },
      );

      expect(canPlayerSeeUnit(PLAYER_ID, 'e-east', state)).toBe(true);
      expect(canPlayerSeeUnit(PLAYER_ID, 'e-south', state)).toBe(false);
    });

    it('does not block for destroyed, airborne, off-map, retreated, or non-DropShip units, and allows high-elevation sightlines over grounded DropShips', () => {
      const flatGrid = makeFlatLineGrid(3);
      const nonBlockingCases: readonly [string, Partial<IUnitGameState>][] = [
        [
          'destroyed DropShip',
          { unitType: UnitType.DROPSHIP, destroyed: true },
        ],
        [
          'isAirborne DropShip',
          { unitType: UnitType.DROPSHIP, isAirborne: true },
        ],
        [
          'altitude>0 aero DropShip',
          {
            unitType: UnitType.DROPSHIP,
            combatState: makeAeroState({
              altitude: 2,
              airborneState: 'airborne',
            }),
          },
        ],
        [
          'offMap aero DropShip',
          {
            unitType: UnitType.DROPSHIP,
            combatState: makeAeroState({
              altitude: 0,
              airborneState: 'grounded',
              offMap: true,
            }),
          },
        ],
        [
          'retreated DropShip',
          { unitType: UnitType.DROPSHIP, hasRetreated: true },
        ],
        ['grounded BattleMech', { unitType: UnitType.BATTLEMECH }],
      ];

      for (const [_label, overrides] of nonBlockingCases) {
        const state = makeVisibilityState(
          [
            makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
            makeUnitState(
              'blocker',
              GameSide.Opponent,
              { q: 1, r: 0 },
              overrides,
            ),
            makeUnitState('e-behind', GameSide.Opponent, { q: 2, r: 0 }),
          ],
          { grid: flatGrid, optionalRules: [] },
        );
        expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', state)).toBe(true);
      }

      const groundedAeroState = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState(
            'ds-landed',
            GameSide.Opponent,
            { q: 1, r: 0 },
            {
              unitType: UnitType.DROPSHIP,
              combatState: makeAeroState({
                altitude: 0,
                airborneState: 'grounded',
              }),
            },
          ),
          makeUnitState('e-behind', GameSide.Opponent, { q: 2, r: 0 }),
        ],
        { grid: flatGrid, optionalRules: [] },
      );
      expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', groundedAeroState)).toBe(
        false,
      );

      const highOverlookGrid = makeGrid([
        makeHex(0, 0, TerrainType.Clear, 11),
        makeHex(1, 0, TerrainType.Clear, 0),
        makeHex(2, 0, TerrainType.Clear, 11),
      ]);
      const highState = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState(
            'ds-low',
            GameSide.Opponent,
            { q: 1, r: 0 },
            {
              unitType: UnitType.DROPSHIP,
            },
          ),
          makeUnitState('e-high', GameSide.Opponent, { q: 2, r: 0 }),
        ],
        { grid: highOverlookGrid, optionalRules: [] },
      );
      expect(canPlayerSeeUnit(PLAYER_ID, 'e-high', highState)).toBe(true);
    });

    it('rejects attacks and withholds P2P fogged occupancy details behind a grounded DropShip without leaking hidden enemy position', () => {
      const grid = makeGrid([
        makeHex(0, 0),
        makeHex(1, 0),
        makeHex(2, 0),
        makeHex(0, 1),
        makeHex(1, 1),
        makeHex(2, 1),
      ]);
      const weaponsByUnit = new Map<string, readonly IWeapon[]>([
        ['p1', [MEDIUM_LASER]],
      ]);
      const movementByUnit = new Map<string, IMovementCapability>([
        ['p1', WALK6_RUN9],
      ]);
      const sessionUnits = [
        {
          id: 'p1',
          name: 'Wolverine',
          side: GameSide.Player,
          unitRef: 'wvr-6r',
          pilotRef: 'pilot-p1',
          gunnery: 4,
          piloting: 5,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 'ds-1',
          name: 'Union',
          side: GameSide.Opponent,
          unitRef: 'union-dropship',
          pilotRef: 'pilot-ds',
          unitType: UnitType.DROPSHIP,
          gunnery: 4,
          piloting: 5,
          position: { q: 1, r: 0 },
          facing: Facing.North,
        },
        {
          id: 'e-behind',
          name: 'Locust',
          side: GameSide.Opponent,
          unitRef: 'lct-1v',
          pilotRef: 'pilot-e',
          unitType: UnitType.BATTLEMECH,
          gunnery: 4,
          piloting: 5,
          position: { q: 2, r: 0 },
          facing: Facing.Northwest,
        },
      ];

      const attackSession = buildWeaponAttackSession({
        fogOfWar: true,
        optionalRules: [],
        units: sessionUnits,
      });
      const attackResult = declareInteractiveSessionAttackGroup({
        session: attackSession,
        weaponsByUnit,
        attackerId: 'p1',
        targetId: 'e-behind',
        weaponIds: [MEDIUM_LASER.id],
        grid,
      });
      const invalidEvent = attackResult.events
        .slice(attackSession.events.length)
        .find((e) => e.type === GameEventType.AttackInvalid);
      expect(
        (invalidEvent?.payload as IAttackInvalidPayload | undefined)?.reason,
      ).toBe('TargetNotVisible');

      const p2pAttack = translateIntentToEvents(
        buildDeclareAttackIntent(PLAYER_ID, {
          attackerId: 'p1',
          targetId: 'e-behind',
          weapons: [MEDIUM_LASER.id],
          toHitNumber: 7,
        }),
        attackSession,
        { grid, weaponsByUnit },
      );
      expect(p2pAttack).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Target is not currently visible',
      });

      // The visible ship occupies the destination even with no enemy behind
      // it (MegaMek 48fcb2f64, Dropship.java:581-589, Compute.java:593-597).
      const movementSession = (units: typeof sessionUnits) =>
        buildWeaponAttackSession({
          fogOfWar: true,
          optionalRules: [],
          units,
          stopAtMovementPhase: true,
        });
      const footprintMove = buildDeclareMovementIntent(PLAYER_ID, {
        unitId: 'p1',
        from: { q: 0, r: 0 },
        to: { q: 2, r: 0 },
        facing: Facing.Northeast,
        movementType: MovementType.Walk,
        mpUsed: 3,
        heatGenerated: 1,
        path: [
          { q: 0, r: 0 },
          { q: 0, r: 1 },
          { q: 1, r: 1 },
          { q: 2, r: 0 },
        ],
      });
      const withoutHiddenUnit = sessionUnits.filter(
        (unit) => unit.id !== 'e-behind',
      );
      const shipOnly = translateIntentToEvents(
        footprintMove,
        movementSession(withoutHiddenUnit),
        { grid, movementByUnit },
      );
      expect(shipOnly).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Destination hex is occupied',
      });
      expect(
        translateIntentToEvents(footprintMove, movementSession(sessionUnits), {
          grid,
          movementByUnit,
        }),
      ).toEqual(shipOnly);

      // Both endpoints are now outside the footprint. A jump can land on
      // the far side unless the unseen enemy actually occupies that hex.
      const spacedUnits = sessionUnits.map((unit) => ({
        ...unit,
        position: { q: unit.position.q * 2, r: 0 },
      }));
      const jump = buildDeclareMovementIntent(PLAYER_ID, {
        unitId: 'p1',
        from: { q: 0, r: 0 },
        to: { q: 4, r: 0 },
        facing: Facing.Southeast,
        movementType: MovementType.Jump,
        mpUsed: 4,
        heatGenerated: 4,
      });
      const jumpAuthority = {
        grid: makeFlatLineGrid(),
        movementByUnit: new Map([['p1', { ...WALK6_RUN9, jumpMP: 4 }]]),
      };
      expect(
        translateIntentToEvents(
          jump,
          movementSession(spacedUnits.filter((unit) => unit.id !== 'e-behind')),
          jumpAuthority,
        ).ok,
      ).toBe(true);
      expect(
        translateIntentToEvents(
          jump,
          movementSession(spacedUnits),
          jumpAuthority,
        ),
      ).toEqual({
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Movement is not legal',
      });
    });
  });

  // Pinned MegaMek 48fcb2f64: visibility calls
  // LosEffects.calculateLOS(game, spotter, entity) (TWGameManager.java:25882-25885),
  // which sets ai.attackerId/ai.targetId (LosEffects.java:714-719) and skips
  // only those ids in every hex (LosEffects.java:1536-1541). A grounded
  // DropShip occupies its centre and six neighbours (Dropship.java:581-589).
  describe('grounded DropShip seven-hex footprint and endpoint identity in visibility', () => {
    function makeFlatRectGrid(qMax: number, rMin = -2, rMax = 3): IHexGrid {
      const hexes: IHex[] = [];
      for (let q = -2; q <= qMax; q++) {
        for (let r = rMin; r <= rMax; r++) {
          hexes.push(makeHex(q, r));
        }
      }
      return makeGrid(hexes);
    }
    const dropShip = { unitType: UnitType.DROPSHIP };

    it('never lets the observed DropShip hide behind its own footprint, but hides units behind that footprint', () => {
      // (0,0) -> (3,0) crosses (1,0) and (2,0); (2,0) is a ds-t footprint hex.
      const state = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState('ds-t', GameSide.Opponent, { q: 3, r: 0 }, dropShip),
          makeUnitState('e-behind', GameSide.Opponent, { q: 5, r: 0 }),
        ],
        { grid: makeFlatRectGrid(6), optionalRules: [] },
      );

      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-t', state)).toBe(true);
      expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', state)).toBe(false);
      expect(visibleUnitsForPlayer(PLAYER_ID, state)).toEqual(['ds-t', 'p1']);
    });

    it('never lets an observing DropShip blind itself with its own footprint', () => {
      // (0,0) -> (3,0) crosses ds-p footprint hex (1,0).
      const state = makeVisibilityState(
        [
          makeUnitState('ds-p', GameSide.Player, { q: 0, r: 0 }, dropShip),
          makeUnitState('e1', GameSide.Opponent, { q: 3, r: 0 }),
        ],
        { grid: makeFlatRectGrid(6), optionalRules: [] },
      );

      expect(canPlayerSeeUnit(PLAYER_ID, 'e1', state)).toBe(true);
      expect(visibleUnitsForPlayer(PLAYER_ID, state)).toEqual(['ds-p', 'e1']);
      // The enemy observing the ship is likewise not blocked by the ship.
      expect(canPlayerSeeUnit(OPPONENT_ID, 'ds-p', state)).toBe(true);
    });

    it('excludes both endpoint ships at once yet keeps an unrelated ship sharing an endpoint ship footprint hex as a blocker', () => {
      // Observer ship (0,0) covers (1,0); target ship (3,0) covers (2,0).
      const endpointsOnly = makeVisibilityState(
        [
          makeUnitState('ds-p', GameSide.Player, { q: 0, r: 0 }, dropShip),
          makeUnitState('ds-t', GameSide.Opponent, { q: 3, r: 0 }, dropShip),
        ],
        { grid: makeFlatRectGrid(6), optionalRules: [] },
      );
      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-t', endpointsOnly)).toBe(true);
      expect(canPlayerSeeUnit(OPPONENT_ID, 'ds-p', endpointsOnly)).toBe(true);

      // LosEffects.java:497-520,560-576 checks every pair. The original
      // center line is blocked, but (1,0) and (2,0) are adjacent endpoints.
      const adjacent = makeVisibilityState(
        [
          makeUnitState('ds-p', GameSide.Player, { q: 0, r: 0 }, dropShip),
          makeUnitState('ds-t', GameSide.Opponent, { q: 3, r: 0 }, dropShip),
          makeUnitState('ds-u', GameSide.Opponent, { q: 2, r: 1 }, dropShip),
        ],
        { grid: makeFlatRectGrid(6), optionalRules: [] },
      );
      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-t', adjacent)).toBe(true);
      expect(visibleUnitsForPlayer(PLAYER_ID, adjacent)).toContain('ds-t');

      // The third ship now shares (4,0) with the target and intersects
      // every candidate line. Excluding the target must not exclude it.
      const withUnrelated = makeVisibilityState(
        [
          makeUnitState('ds-p', GameSide.Player, { q: 0, r: 0 }, dropShip),
          makeUnitState('ds-t', GameSide.Opponent, { q: 5, r: 0 }, dropShip),
          makeUnitState('ds-u', GameSide.Opponent, { q: 3, r: 0 }, dropShip),
        ],
        { grid: makeFlatRectGrid(6), optionalRules: [] },
      );
      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-t', withUnrelated)).toBe(false);
      expect(visibleUnitsForPlayer(PLAYER_ID, withUnrelated)).not.toContain(
        'ds-t',
      );
    });

    it('keeps the sensor-range fog boundary for a target DropShip', () => {
      const atRange = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState('ds-t', GameSide.Opponent, { q: 10, r: 0 }, dropShip),
        ],
        { grid: makeFlatRectGrid(12), optionalRules: [] },
      );
      const pastRange = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState('ds-t', GameSide.Opponent, { q: 11, r: 0 }, dropShip),
        ],
        { grid: makeFlatRectGrid(12), optionalRules: [] },
      );

      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-t', atRange)).toBe(true);
      expect(visibleUnitsForPlayer(PLAYER_ID, atRange)).toEqual(['ds-t', 'p1']);
      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-t', pastRange)).toBe(false);
      expect(visibleUnitsForPlayer(PLAYER_ID, pastRange)).toEqual(['p1']);
    });

    it('delivers a fogged event about a DropShip across its own footprint and withholds one behind it', () => {
      const state = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState('ds-t', GameSide.Opponent, { q: 3, r: 0 }, dropShip),
          makeUnitState('e-behind', GameSide.Opponent, { q: 5, r: 0 }),
        ],
        { grid: makeFlatRectGrid(6) },
      );
      const heatFor = (unitId: string): IGameEvent =>
        createHeatGeneratedEvent({
          gameId: state.gameId,
          sequence: 5,
          turn: 1,
          phase: GamePhase.Heat,
          unitId,
          amount: 3,
          source: 'weapons',
          newTotal: 3,
        });
      const options = {
        config: { fogOfWar: true, optionalRules: [] as const },
        cache: new FogOfWarVisibilityCache(),
      };

      const dsEvent = heatFor('ds-t');
      expect(filterEventForPlayer(dsEvent, PLAYER_ID, state, options)).toBe(
        dsEvent,
      );
      expect(
        filterEventForPlayer(heatFor('e-behind'), PLAYER_ID, state, options),
      ).toBeNull();
    });
  });

  describe('no-grid conservative behavior', () => {
    it('keeps canPlayerSeeUnit no-grid sensor-range fallback and InteractiveSession attack validation fail-closed', () => {
      const noGridState = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState(
            'ds-1',
            GameSide.Opponent,
            { q: 1, r: 0 },
            {
              unitType: UnitType.DROPSHIP,
            },
          ),
          makeUnitState('e-near', GameSide.Opponent, { q: 4, r: 0 }),
          makeUnitState('e-far', GameSide.Opponent, { q: 11, r: 0 }),
        ],
        { optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'] },
      );
      expect(canPlayerSeeUnit(PLAYER_ID, 'e-near', noGridState)).toBe(true);
      expect(canPlayerSeeUnit(PLAYER_ID, 'e-far', noGridState)).toBe(false);

      const session = buildWeaponAttackSession({
        fogOfWar: true,
        optionalRules: [],
        units: [
          {
            id: 'p1',
            name: 'Wolverine',
            side: GameSide.Player,
            unitRef: 'wvr-6r',
            pilotRef: 'pilot-p1',
            gunnery: 4,
            piloting: 5,
            position: { q: 0, r: 0 },
          },
          {
            id: 'e1',
            name: 'Locust',
            side: GameSide.Opponent,
            unitRef: 'lct-1v',
            pilotRef: 'pilot-e1',
            gunnery: 4,
            piloting: 5,
            position: { q: 2, r: 0 },
          },
        ],
      });
      const rejected = declareInteractiveSessionAttackGroup({
        session,
        weaponsByUnit: new Map([['p1', [MEDIUM_LASER]]]),
        attackerId: 'p1',
        targetId: 'e1',
        weaponIds: [MEDIUM_LASER.id],
      });
      const invalidPayload = rejected.events
        .slice(session.events.length)
        .find((e) => e.type === GameEventType.AttackInvalid)?.payload as
        | IAttackInvalidPayload
        | undefined;
      expect(invalidPayload?.reason).toBe('TargetNotVisible');
      expect(invalidPayload?.details).toContain('without the battle map grid');
    });
  });

  describe('fogOfWar filterEventForPlayer and fogEventProjection redactEventsForViewer', () => {
    it('applies config.optionalRules without poisoning FogOfWarVisibilityCache and blocks behind grounded DropShips', () => {
      const grid = makeElevatedMidPathWoodsGrid();
      const baseState = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState('e1', GameSide.Opponent, { q: 4, r: 0 }),
        ],
        { grid },
      );
      const heatEvent: IGameEvent = createHeatGeneratedEvent({
        gameId: baseState.gameId,
        sequence: 5,
        turn: 1,
        phase: GamePhase.Heat,
        unitId: 'e1',
        amount: 3,
        source: 'weapons',
        newTotal: 3,
      });
      const cache = new FogOfWarVisibilityCache();

      // Omitted optionalRules -> legacy diagram LOS -> hidden
      expect(
        filterEventForPlayer(heatEvent, PLAYER_ID, baseState, {
          config: { fogOfWar: true },
          cache,
        }),
      ).toBeNull();
      // Explicit [] on same state + same cache -> standard TW -> visible (cache must not return stale false)
      expect(
        filterEventForPlayer(heatEvent, PLAYER_ID, baseState, {
          config: { fogOfWar: true, optionalRules: [] },
          cache,
        }),
      ).toBe(heatEvent);
      // Explicit TAC_OPS_LOS1 on same state + same cache -> diagram LOS -> hidden
      expect(
        filterEventForPlayer(heatEvent, PLAYER_ID, baseState, {
          config: {
            fogOfWar: true,
            optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
          },
          cache,
        }),
      ).toBeNull();
      // Spectator stays redacted regardless of optionalRules
      expect(
        filterEventForSpectator(heatEvent, baseState, {
          config: { fogOfWar: true, optionalRules: [] },
          cache,
        }),
      ).toBeNull();

      // Preserves exact state reference to custom canSeeUnit when config.optionalRules is omitted
      const spyCanSee = jest.fn(() => true);
      filterEventForPlayer(heatEvent, PLAYER_ID, baseState, {
        fogOfWar: true,
        canSeeUnit: spyCanSee,
      });
      expect(spyCanSee).toHaveBeenCalledWith(PLAYER_ID, 'e1', baseState);

      // Grounded DropShip withholds observer-visible event
      const dsState = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState(
            'ds-1',
            GameSide.Opponent,
            { q: 1, r: 0 },
            {
              unitType: UnitType.DROPSHIP,
            },
          ),
          makeUnitState('e-behind', GameSide.Opponent, { q: 2, r: 0 }),
        ],
        { grid: makeFlatLineGrid(3), optionalRules: [] },
      );
      const dsLockedEvent = createMovementLockedEvent(
        dsState.gameId,
        6,
        1,
        'e-behind',
      );
      expect(
        filterEventForPlayer(dsLockedEvent, PLAYER_ID, dsState, {
          config: { fogOfWar: true, optionalRules: [] },
        }),
      ).toBeNull();
    });

    it('threads optionalRules (explicit or GameCreated fallback) and grounded DropShip blockers through redactEventsForViewer and invalidates checkpoints on optionalRules change', () => {
      const woodsGrid = makeElevatedMidPathWoodsGrid();
      const twSession = buildWeaponAttackSession({
        fogOfWar: true,
        optionalRules: [],
        units: [
          {
            id: 'p1',
            name: 'Wolverine',
            side: GameSide.Player,
            unitRef: 'wvr-6r',
            pilotRef: 'pilot-p1',
            gunnery: 4,
            piloting: 5,
            position: { q: 0, r: 0 },
          },
          {
            id: 'e1',
            name: 'Shadow Hawk',
            side: GameSide.Opponent,
            unitRef: 'shd-2h',
            pilotRef: 'pilot-e1',
            gunnery: 4,
            piloting: 5,
            position: { q: 4, r: 0 },
          },
        ],
      });

      // Viewer omits optionalRules -> inherits GameCreated's optionalRules: [] -> e1's MovementLocked is visible!
      const inheritedTw = redactEventsForViewer(
        twSession.events,
        {
          gameId: twSession.id,
          viewerPlayerId: PLAYER_ID,
          sideOwners: twSession.sideOwners ?? null,
          grid: woodsGrid,
        },
        null,
      );
      expect(
        inheritedTw.delivered.some(
          (e) => e.type === GameEventType.MovementLocked && e.actorId === 'e1',
        ),
      ).toBe(true);

      // Re-run with explicit TAC_OPS_LOS1 reusing prior checkpoint -> checkpoint MUST invalidate and hide e1!
      const overriddenTacOps = redactEventsForViewer(
        twSession.events,
        {
          gameId: twSession.id,
          viewerPlayerId: PLAYER_ID,
          sideOwners: twSession.sideOwners ?? null,
          grid: woodsGrid,
          optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
        },
        inheritedTw,
      );
      expect(
        overriddenTacOps.delivered.some(
          (e) => e.type === GameEventType.MovementLocked && e.actorId === 'e1',
        ),
      ).toBe(false);

      // Grounded DropShip on flat grid hides e-behind's MovementLocked event
      const dsSession = buildWeaponAttackSession({
        fogOfWar: true,
        optionalRules: [],
        units: [
          {
            id: 'p1',
            name: 'Wolverine',
            side: GameSide.Player,
            unitRef: 'wvr-6r',
            pilotRef: 'pilot-p1',
            gunnery: 4,
            piloting: 5,
            position: { q: 0, r: 0 },
          },
          {
            id: 'ds-1',
            name: 'Union',
            side: GameSide.Opponent,
            unitRef: 'union-dropship',
            pilotRef: 'pilot-ds',
            unitType: UnitType.DROPSHIP,
            gunnery: 4,
            piloting: 5,
            position: { q: 1, r: 0 },
          },
          {
            id: 'e-behind',
            name: 'Locust',
            side: GameSide.Opponent,
            unitRef: 'lct-1v',
            pilotRef: 'pilot-e',
            unitType: UnitType.BATTLEMECH,
            gunnery: 4,
            piloting: 5,
            position: { q: 2, r: 0 },
          },
        ],
      });
      const dsRedacted = redactEventsForViewer(
        dsSession.events,
        {
          gameId: dsSession.id,
          viewerPlayerId: PLAYER_ID,
          sideOwners: dsSession.sideOwners ?? null,
          grid: makeFlatLineGrid(3),
        },
        null,
      );
      expect(
        dsRedacted.delivered.some(
          (e) =>
            e.type === GameEventType.MovementLocked && e.actorId === 'e-behind',
        ),
      ).toBe(false);
    });
  });
});
