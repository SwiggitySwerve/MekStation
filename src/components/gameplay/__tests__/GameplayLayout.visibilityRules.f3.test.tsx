/**
 * Phase 2 F3 live UI visibility parity regression suite (items 3 & 4):
 * - `GameplayLayout.tokens.ts` (`buildGameplayVisibilityState`,
 *   `buildGameplayTokenProjection`)
 * - `GameplayLayout.fogEvents.ts` (`useFogRedactedEvents`)
 * - `GameplayLayout.tsx` immediate UI wiring
 *
 * Verifies omitted `optionalRules` (legacy diagram LOS) vs explicit `[]`
 * (standard TW non-diagram LOS) vs `['ADVANCED_COMBAT_TAC_OPS_LOS1']`
 * (TacOps diagram LOS), grounded DropShip 10-level LOS blockers (with live
 * unit occupants and roster `unitType` hydration), and zero visibility leak
 * through tokens, target flags, per-type fields, fog contact memory, or the
 * fog-redacted event log.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/LosEffects.java:878,918,1569,1579,1630,1663,1689,1736,1754,1975`
 * - `megamek/src/megamek/common/LosEffects.java:1536-1548,2050-2060`
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:25882-25885`
 * - `megamek/src/megamek/server/ServerHelper.java:401-407`
 */
import '@testing-library/jest-dom';
import {
  fireEvent,
  render,
  renderHook,
  screen,
  within,
} from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type {
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IWeaponStatus,
} from '@/types/gameplay';

import { FOGGED_CONTACT_LABEL } from '@/components/gameplay/FoggedContactPanel';
import { GameplayLayout } from '@/components/gameplay/GameplayLayout';
import { useFogRedactedEvents } from '@/components/gameplay/GameplayLayout.fogEvents';
import {
  buildGameplayTokenProjection,
  buildGameplayVisibilityState,
} from '@/components/gameplay/GameplayLayout.tokens';
import { type IFogContactObservation } from '@/lib/battle-session/gameplayTokens';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
  TokenUnitType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { historicalBattleOpening } from '@/utils/gameplay/__tests__/historicalBattle';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import {
  createHeatGeneratedEvent,
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  hydrateGameSessionFromEvents,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { coordToKey } from '@/utils/gameplay/hexMath';
import { buildUnitInfoLookup } from '@/utils/gameplay/viewerVisibility';

const PLAYER_ID = 'pid_player';
const OPPONENT_ID = 'pid_opponent';

const MEDIUM_LASER_STATUS: IWeaponStatus = {
  id: 'ml-1',
  name: 'Medium Laser',
  location: 'RIGHT_TORSO',
  destroyed: false,
  firedThisTurn: false,
  heat: 3,
  damage: 5,
  ranges: { short: 3, medium: 6, long: 9 },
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
 * - Standard TW non-diagram LOS (`optionalRules: []`) -> HAS LOS (density 1 <= 2).
 * - TacOps LOS1 diagram LOS (`['ADVANCED_COMBAT_TAC_OPS_LOS1']` or omitted) -> BLOCKED (density 3 > 2).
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

function makeFlatLineGrid(qMax = 3): IHexGrid {
  const hexes: IHex[] = [];
  for (let q = 0; q <= qMax; q++) {
    hexes.push(makeHex(q, 0, TerrainType.Clear, 0));
  }
  return makeGrid(hexes);
}

interface PositionedUnitSpec extends IGameUnit {
  readonly position: IHexCoordinate;
  readonly facing?: Facing;
}

function buildWeaponAttackSession(options: {
  readonly fogOfWar: boolean;
  readonly optionalRules?: readonly string[];
  readonly units: readonly PositionedUnitSpec[];
}): IGameSession {
  const baseUnits: IGameUnit[] = options.units.map(
    ({ position: _pos, facing: _facing, ...unit }) => unit,
  );
  const config: IGameSession['config'] = {
    mapRadius: 12,
    turnLimit: 10,
    victoryConditions: [],
    fogOfWar: options.fogOfWar,
    optionalRules: options.optionalRules ?? [],
  };
  // Older event logs predate the required optionalRules field. Exercise that
  // exact serialized shape on the historical branch only.
  if (options.optionalRules === undefined)
    Reflect.deleteProperty(config, 'optionalRules');
  const id = 'session-ui-vis-f3';
  let session =
    options.optionalRules === undefined
      ? hydrateGameSessionFromEvents(id, [
          historicalBattleOpening(id, config, baseUnits, 'absent'),
        ])
      : createGameSession(config, baseUnits, { id });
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

  session = advancePhase(session);
  expect(session.currentState.phase).toBe(GamePhase.WeaponAttack);
  return session;
}

function makeFakeInteractiveSession(grid: IHexGrid): InteractiveSession {
  return {
    getGrid: () => grid,
    isGameOver: () => false,
    getMovementCapability: () => null,
    getSession: () => ({ currentState: { units: {} } }),
  } as unknown as InteractiveSession;
}

function makeAeroState(
  altitude: number,
  airborneState: 'grounded' | 'airborne',
) {
  const state = createAerospaceCombatState({
    maxSI: 10,
    armorByArc: { nose: 20, leftSide: 20, rightSide: 20, aft: 20 },
    heatSinks: 20,
    fuelPoints: 100,
    safeThrust: 3,
    maxThrust: 5,
  });
  state.altitude = altitude;
  state.airborneState = airborneState;
  return { kind: 'aero' as const, state };
}

describe('Phase 2 F3 live UI visibility rules parity (items 3 & 4)', () => {
  describe('GameplayLayout.tokens: omitted vs [] vs TacOps LOS1 and no fog leaks', () => {
    const baseUnits: readonly PositionedUnitSpec[] = [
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

    it('distinguishes omitted (legacy diagram LOS), [] (TW non-diagram LOS), and TAC_OPS_LOS1 without leaking hidden token fields or fog memory', () => {
      const grid = makeElevatedMidPathWoodsGrid();
      const unitWeapons = { p1: [MEDIUM_LASER_STATUS] };

      const runCase = (optionalRules: readonly string[] | undefined) => {
        const baseSession = buildWeaponAttackSession({
          fogOfWar: true,
          optionalRules,
          units: baseUnits,
        });
        // Give e1 live prone + aero altitude state to prove fog redaction strips live fields when hidden.
        const session: IGameSession = {
          ...baseSession,
          currentState: {
            ...baseSession.currentState,
            units: {
              ...baseSession.currentState.units,
              e1: {
                ...baseSession.currentState.units.e1,
                prone: true,
                combatState: makeAeroState(3, 'airborne'),
              },
            },
          },
        };
        const fogContactMemory = new Map<string, IFogContactObservation>();
        // Exercise the legacy 3-arg visibilityState call too so token projection
        // stays aligned with config.optionalRules even for direct callers.
        const legacyVisibilityState = buildGameplayVisibilityState(
          session.currentState,
          session.sideOwners,
          grid,
        );
        const tokens = buildGameplayTokenProjection({
          currentState: session.currentState,
          config: session.config,
          session,
          unitInfoLookup: buildUnitInfoLookup(session.units),
          selectedUnitId: 'p1',
          validTargetIds: ['e1'],
          activeTargetId: 'e1',
          validPhysicalTargetIds: ['e1'],
          activePhysicalTargetId: 'e1',
          secondaryTargetIds: ['e1'],
          attackInfeasibleReasonByUnitId: { e1: 'Should be redacted in fog' },
          playerSide: GameSide.Player,
          localFogPlayerId: PLAYER_ID,
          visibilityState: legacyVisibilityState,
          fogContactMemory,
          combatGrid: grid,
          unitWeapons,
          hasInteractiveSession: true,
          activeUnitId: 'e1',
        });
        return {
          token: tokens.find((t) => t.unitId === 'e1')!,
          fogContactMemory,
        };
      };

      // Omitted optionalRules -> legacy diagram LOS -> BLOCKED -> hidden in fog, zero leak
      const omitted = runCase(undefined);
      expect(omitted.token.fogStatus).toBe('lastKnown');
      expect(omitted.token.lastKnownPosition).not.toEqual({ q: 4, r: 0 });
      expect(omitted.token.isValidTarget).toBe(false);
      expect(omitted.token.isActiveTarget).toBe(false);
      expect(omitted.token.isSecondaryTarget).toBe(false);
      expect(omitted.token.isActiveUnit).toBeUndefined();
      expect(omitted.token.attackInfeasibleReason).toBeUndefined();
      expect(omitted.token.isProne).toBeUndefined();
      expect(omitted.token.unitType).toBe(TokenUnitType.Mech);
      expect('altitude' in omitted.token).toBe(false);
      expect(omitted.fogContactMemory.has('e1')).toBe(false);

      // Explicit [] -> standard TW non-diagram LOS -> VISIBLE in fog
      const standardTw = runCase([]);
      expect(standardTw.token.fogStatus).toBe('visible');
      expect(standardTw.token.isValidTarget).toBe(true);
      expect(standardTw.token.isActiveTarget).toBe(true);
      expect(standardTw.token.isProne).toBe(true);
      expect(standardTw.token.unitType).toBe(TokenUnitType.Aerospace);
      expect(standardTw.fogContactMemory.get('e1')?.position).toEqual({
        q: 4,
        r: 0,
      });

      // Explicit TAC_OPS_LOS1 -> BLOCKED -> hidden in fog, zero leak
      const tacOps = runCase(['ADVANCED_COMBAT_TAC_OPS_LOS1']);
      expect(tacOps.token.fogStatus).toBe('lastKnown');
      expect(tacOps.token.lastKnownPosition).not.toEqual({ q: 4, r: 0 });
      expect(tacOps.token.isValidTarget).toBe(false);
      expect(tacOps.token.isActiveTarget).toBe(false);
      expect(tacOps.token.isSecondaryTarget).toBe(false);
      expect(tacOps.token.isActiveUnit).toBeUndefined();
      expect(tacOps.token.attackInfeasibleReason).toBeUndefined();
      expect(tacOps.token.isProne).toBeUndefined();
      expect(tacOps.token.unitType).toBe(TokenUnitType.Mech);
      expect('altitude' in tacOps.token).toBe(false);
      expect(tacOps.fogContactMemory.has('e1')).toBe(false);
    });

    it('hides an enemy behind a live grounded DropShip (hydrating missing currentState unitType from session.units) while keeping the DropShip visible', () => {
      const grid = makeFlatLineGrid(3);
      const unitWeapons = { p1: [MEDIUM_LASER_STATUS] };
      const baseSession = buildWeaponAttackSession({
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
            name: 'Shadow Hawk',
            side: GameSide.Opponent,
            unitRef: 'shd-2h',
            pilotRef: 'pilot-e2',
            gunnery: 4,
            piloting: 5,
            position: { q: 2, r: 0 },
            facing: Facing.Northwest,
          },
        ],
      });

      // Strip unitType from currentState.units['ds-1'] to prove buildSessionVisibilityState
      // hydrates roster unitType from session.units onto live occupants.
      const hydratedMissingTypeSession: IGameSession = {
        ...baseSession,
        currentState: {
          ...baseSession.currentState,
          units: {
            ...baseSession.currentState.units,
            'ds-1': {
              ...baseSession.currentState.units['ds-1'],
              unitType: undefined,
            },
            'e-behind': {
              ...baseSession.currentState.units['e-behind'],
              prone: true,
            },
          },
        },
      };

      const fogContactMemory = new Map<string, IFogContactObservation>();
      const visibilityState = buildGameplayVisibilityState(
        hydratedMissingTypeSession,
        grid,
      );
      const tokens = buildGameplayTokenProjection({
        currentState: hydratedMissingTypeSession.currentState,
        config: hydratedMissingTypeSession.config,
        session: hydratedMissingTypeSession,
        unitInfoLookup: buildUnitInfoLookup(hydratedMissingTypeSession.units),
        selectedUnitId: 'p1',
        validTargetIds: ['ds-1', 'e-behind'],
        activeTargetId: 'e-behind',
        validPhysicalTargetIds: [],
        activePhysicalTargetId: null,
        playerSide: GameSide.Player,
        localFogPlayerId: PLAYER_ID,
        visibilityState,
        fogContactMemory,
        combatGrid: grid,
        unitWeapons,
        hasInteractiveSession: true,
        activeUnitId: 'e-behind',
      });

      const dropShipToken = tokens.find((t) => t.unitId === 'ds-1')!;
      const behindToken = tokens.find((t) => t.unitId === 'e-behind')!;
      expect(dropShipToken.fogStatus).toBe('visible');
      expect(behindToken.fogStatus).toBe('lastKnown');
      expect(behindToken.lastKnownPosition).not.toEqual({ q: 2, r: 0 });
      expect(behindToken.isValidTarget).toBe(false);
      expect(behindToken.isActiveTarget).toBe(false);
      expect(behindToken.isActiveUnit).toBeUndefined();
      expect(behindToken.isProne).toBeUndefined();
      expect(fogContactMemory.has('ds-1')).toBe(true);
      expect(fogContactMemory.has('e-behind')).toBe(false);

      // Control: airborne DropShip does NOT block visibility of e-behind.
      const airborneSession: IGameSession = {
        ...hydratedMissingTypeSession,
        currentState: {
          ...hydratedMissingTypeSession.currentState,
          units: {
            ...hydratedMissingTypeSession.currentState.units,
            'ds-1': {
              ...hydratedMissingTypeSession.currentState.units['ds-1'],
              isAirborne: true,
            },
          },
        },
      };
      const airborneMemory = new Map<string, IFogContactObservation>();
      const airborneTokens = buildGameplayTokenProjection({
        currentState: airborneSession.currentState,
        config: airborneSession.config,
        session: airborneSession,
        unitInfoLookup: buildUnitInfoLookup(airborneSession.units),
        selectedUnitId: 'p1',
        validTargetIds: ['ds-1', 'e-behind'],
        activeTargetId: null,
        validPhysicalTargetIds: [],
        activePhysicalTargetId: null,
        playerSide: GameSide.Player,
        localFogPlayerId: PLAYER_ID,
        visibilityState: buildGameplayVisibilityState(airborneSession, grid),
        fogContactMemory: airborneMemory,
        combatGrid: grid,
        unitWeapons,
        hasInteractiveSession: true,
      });
      expect(
        airborneTokens.find((t) => t.unitId === 'e-behind')?.fogStatus,
      ).toBe('visible');
      expect(airborneMemory.get('e-behind')?.position).toEqual({ q: 2, r: 0 });
    });

    it('keeps a DropShip token visible across its own seven-hex footprint while hiding the unit behind it', () => {
      // Pinned MegaMek 48fcb2f64: a grounded ship at (2,0) also fills (1,0)
      // (Dropship.java:581-589); the spotter->target LOS skips only the
      // endpoint ids (LosEffects.java:714-719,1536-1541). So (0,0) -> (2,0)
      // stays clear and (0,0) -> (3,0) is blocked at (1,0)/(2,0).
      const grid = makeFlatLineGrid(3);
      const baseSession = buildWeaponAttackSession({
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
            position: { q: 2, r: 0 },
            facing: Facing.North,
          },
          {
            id: 'e-behind',
            name: 'Shadow Hawk',
            side: GameSide.Opponent,
            unitRef: 'shd-2h',
            pilotRef: 'pilot-e2',
            gunnery: 4,
            piloting: 5,
            position: { q: 3, r: 0 },
            facing: Facing.Northwest,
          },
        ],
      });
      // Roster-only unitType: the hydrated occupant keeps its id for exclusion.
      const session: IGameSession = {
        ...baseSession,
        currentState: {
          ...baseSession.currentState,
          units: {
            ...baseSession.currentState.units,
            'ds-1': {
              ...baseSession.currentState.units['ds-1'],
              unitType: undefined,
            },
          },
        },
      };

      const fogContactMemory = new Map<string, IFogContactObservation>();
      const tokens = buildGameplayTokenProjection({
        currentState: session.currentState,
        config: session.config,
        session,
        unitInfoLookup: buildUnitInfoLookup(session.units),
        selectedUnitId: 'p1',
        validTargetIds: ['ds-1', 'e-behind'],
        activeTargetId: null,
        validPhysicalTargetIds: [],
        activePhysicalTargetId: null,
        playerSide: GameSide.Player,
        localFogPlayerId: PLAYER_ID,
        visibilityState: buildGameplayVisibilityState(session, grid),
        fogContactMemory,
        combatGrid: grid,
        unitWeapons: { p1: [MEDIUM_LASER_STATUS] },
        hasInteractiveSession: true,
      });

      expect(tokens.find((t) => t.unitId === 'ds-1')?.fogStatus).toBe(
        'visible',
      );
      expect(fogContactMemory.get('ds-1')?.position).toEqual({ q: 2, r: 0 });
      expect(tokens.find((t) => t.unitId === 'e-behind')?.fogStatus).toBe(
        'lastKnown',
      );
      expect(fogContactMemory.has('e-behind')).toBe(false);
    });
  });

  describe('GameplayLayout.fogEvents and rendered GameplayLayout UI parity', () => {
    function buildHeatSession(
      optionalRules: readonly string[] | undefined,
      overrideConfigOptionalRules?: readonly string[],
    ): IGameSession {
      let session = buildWeaponAttackSession({
        fogOfWar: true,
        optionalRules,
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
        ],
      });
      session = appendEvent(
        session,
        createHeatGeneratedEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: 1,
          phase: GamePhase.Heat,
          unitId: 'e1',
          amount: 6,
          source: 'weapons',
          newTotal: 14,
        }),
      );
      if (overrideConfigOptionalRules !== undefined) {
        session = {
          ...session,
          config: {
            ...session.config,
            optionalRules: overrideConfigOptionalRules,
          },
        };
      }
      return session;
    }

    it('forwards explicit session.config.optionalRules in useFogRedactedEvents and refolds when optionalRules changes', () => {
      const grid = makeElevatedMidPathWoodsGrid();
      // GameCreated has NO optionalRules (omitted), while live session.config sets [].
      // Without explicit optionalRules forwarding in useFogRedactedEvents,
      // redactEventsForViewer falls back to GameCreated (omitted = diagram LOS) and drops e1's heat event.
      const twOverrideSession = buildHeatSession(undefined, []);
      const { result, rerender } = renderHook(
        ({ session }: { session: IGameSession }) =>
          useFogRedactedEvents(session, PLAYER_ID, grid),
        { initialProps: { session: twOverrideSession } },
      );

      expect(
        result.current.some(
          (e) =>
            e.type === GameEventType.HeatGenerated &&
            (e.payload as { unitId?: string }).unitId === 'e1',
        ),
      ).toBe(true);

      // Flipping session.config.optionalRules to TAC_OPS_LOS1 must invalidate memo/checkpoint and redact e1.
      const tacOpsOverrideSession: IGameSession = {
        ...twOverrideSession,
        config: {
          ...twOverrideSession.config,
          optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
        },
      };
      rerender({ session: tacOpsOverrideSession });
      expect(
        result.current.some(
          (e) =>
            e.type === GameEventType.HeatGenerated &&
            (e.payload as { unitId?: string }).unitId === 'e1',
        ),
      ).toBe(false);
    });

    it('renders GameplayLayout with consistent token inspection and fog event log under [] vs TAC_OPS_LOS1 and grounded DropShip', () => {
      const woodsGrid = makeElevatedMidPathWoodsGrid();
      const twSession = buildHeatSession([]);
      const tacOpsSession = buildHeatSession(['ADVANCED_COMBAT_TAC_OPS_LOS1']);

      // Under standard TW [], selecting e1 shows its live target inspector (not last-known) and event log shows Heat +6.
      const twView = render(
        <GameplayLayout
          session={twSession}
          selectedUnitId="e1"
          onUnitSelect={jest.fn()}
          onAction={jest.fn()}
          isPlayerTurn={true}
          interactiveSession={makeFakeInteractiveSession(woodsGrid)}
          playerSide={GameSide.Player}
        />,
      );
      const twPanel = screen.getByTestId('record-sheet-panel');
      expect(
        within(twPanel).getByTestId('inspector-target'),
      ).toBeInTheDocument();
      expect(within(twPanel).queryByText(FOGGED_CONTACT_LABEL)).toBeNull();
      fireEvent.click(screen.getByTestId('event-log-toggle'));
      const twRows = screen
        .getAllByTestId('event-row')
        .map((row) => `${row.textContent} ${row.title}`)
        .join('\n');
      expect(twRows).toMatch(/Heat \+6 from firing \(total: 14\)/);
      twView.unmount();

      // Under TAC_OPS_LOS1, e1 is hidden in fog (inspector redacted to last-known contact & event log omits Heat +6).
      const tacOpsView = render(
        <GameplayLayout
          session={tacOpsSession}
          selectedUnitId="e1"
          onUnitSelect={jest.fn()}
          onAction={jest.fn()}
          isPlayerTurn={true}
          interactiveSession={makeFakeInteractiveSession(woodsGrid)}
          playerSide={GameSide.Player}
        />,
      );
      const tacOpsPanel = screen.getByTestId('record-sheet-panel');
      expect(within(tacOpsPanel).queryByTestId('inspector-target')).toBeNull();
      expect(
        within(tacOpsPanel).getByText(FOGGED_CONTACT_LABEL),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('event-log-toggle'));
      const tacOpsRows = screen
        .getAllByTestId('event-row')
        .map((row) => `${row.textContent} ${row.title}`)
        .join('\n');
      expect(tacOpsRows).not.toMatch(/Heat \+6/);
      tacOpsView.unmount();

      // Grounded DropShip at (1,0) hides e-behind at (2,0) even when currentState unitType is missing.
      const flatGrid = makeFlatLineGrid(3);
      let dropShipSession = buildWeaponAttackSession({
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
            name: 'Shadow Hawk',
            side: GameSide.Opponent,
            unitRef: 'shd-2h',
            pilotRef: 'pilot-e2',
            gunnery: 4,
            piloting: 5,
            position: { q: 2, r: 0 },
            facing: Facing.Northwest,
          },
        ],
      });
      dropShipSession = appendEvent(
        dropShipSession,
        createHeatGeneratedEvent({
          gameId: dropShipSession.id,
          sequence: dropShipSession.events.length,
          turn: 1,
          phase: GamePhase.Heat,
          unitId: 'ds-1',
          amount: 3,
          source: 'weapons',
          newTotal: 3,
        }),
      );
      dropShipSession = appendEvent(
        dropShipSession,
        createHeatGeneratedEvent({
          gameId: dropShipSession.id,
          sequence: dropShipSession.events.length,
          turn: 1,
          phase: GamePhase.Heat,
          unitId: 'e-behind',
          amount: 8,
          source: 'weapons',
          newTotal: 18,
        }),
      );
      const strippedDropShipSession: IGameSession = {
        ...dropShipSession,
        currentState: {
          ...dropShipSession.currentState,
          units: {
            ...dropShipSession.currentState.units,
            'ds-1': {
              ...dropShipSession.currentState.units['ds-1'],
              unitType: undefined,
            },
          },
        },
      };
      const dsView = render(
        <GameplayLayout
          session={strippedDropShipSession}
          selectedUnitId="e-behind"
          onUnitSelect={jest.fn()}
          onAction={jest.fn()}
          isPlayerTurn={true}
          interactiveSession={makeFakeInteractiveSession(flatGrid)}
          playerSide={GameSide.Player}
        />,
      );
      const dsPanel = screen.getByTestId('record-sheet-panel');
      expect(within(dsPanel).queryByTestId('inspector-target')).toBeNull();
      expect(
        within(dsPanel).getByText(FOGGED_CONTACT_LABEL),
      ).toBeInTheDocument();
      fireEvent.click(screen.getByTestId('event-log-toggle'));
      const dsRows = screen
        .getAllByTestId('event-row')
        .map((row) => `${row.textContent} ${row.title}`)
        .join('\n');
      expect(dsRows).toMatch(/Heat \+3 from firing \(total: 3\)/);
      expect(dsRows).not.toMatch(/Heat \+8/);
      dsView.unmount();
    });
  });
});
