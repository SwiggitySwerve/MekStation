/**
 * Phase 2 UI consumer parity suite for `optionalRules` (TacOps LOS1 direct &
 * indirect LOS, PLAYTEST_3 C3 spotter LOS) and `environmentalConditions`
 * (light, fog, energy blowing sand, missile wind, Environmental Specialist SPA)
 * across all owned live UI paths vs committed `InteractiveSession` declarations:
 * - `LineOfSightOverlay` (including `React.memo` `areLineOfSightOverlayPropsEqual`)
 * - `combatTargetIds.ts` (`deriveValidWeaponTargetIds`) & `GameplayLayout.tokens`
 * - `GameplayLayout.tacticalProjection` (`buildGameplayTacticalProjectionFrame`)
 * - `GameplayLayout.commandPreview` (`buildCommandPreviewInputs`)
 * - `HexMapDisplay` (local fallback + `LineOfSightOverlay` hover)
 * - `combatPlan` (`combatProjectionForAttackTarget`, `forecastOptionsForAttackPlan`)
 * - `AttackIntentComposer` (primary, secondary, C3 PLAYTEST_3, indirect, F3 cover/category, no-grid)
 * - `GameplayLayout` live render wiring
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/LosEffects.java:878,918,1569,1579,1630,1663,1689,1736,1754,1975`
 * - `megamek/src/megamek/common/compute/ComputeC3Spotter.java:99,113-118`,
 *   `megamek/src/megamek/common/rules/totalwarfare/TWRulesC3.java:91`,
 *   `megamek/src/megamek/common/rules/core/CoreRulesC3.java:101`
 * - `megamek/src/megamek/common/actions/compute/ComputeEnvironmentalToHitMods.java:61-148`,
 *   `megamek/src/megamek/common/actions/AbstractAttackAction.java:125`
 * - `megamek/src/megamek/common/PartialCover.java:62-64,83-93`,
 *   `megamek/src/megamek/common/LosEffects.java:717,1771-1780`
 */

import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React from 'react';

import type { InteractiveSession } from '@/engine/InteractiveSession';
import type { ISelectedUnitProjection } from '@/lib/battle-session/planning/selectedUnit';
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IAttackIntentState,
  IEnvironmentalConditions,
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IUnitToken,
  IWeaponStatus,
} from '@/types/gameplay';

import { hexTerrainFromGrid } from '@/engine/GameEngine.helpers';
import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import {
  combatProjectionForAttackTarget,
  forecastOptionsForAttackPlan,
} from '@/lib/battle-session/planning/combatPlan';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  TerrainType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { deriveValidWeaponTargetIds } from '@/utils/gameplay/combatTargetIds';
import { createEnvironmentalConditions } from '@/utils/gameplay/environmentalModifiers';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { buildToHitForecast } from '@/utils/gameplay/toHit/forecast';
import { buildUnitInfoLookup } from '@/utils/gameplay/viewerVisibility';
import { inferWeaponCategory } from '@/utils/gameplay/weaponAttackBuilder';

import { buildWeaponPaletteRows } from '../AttackIntentComposer/AttackIntentComposer.model';
import { GameplayLayout } from '../GameplayLayout';
import { buildCommandPreviewInputs } from '../GameplayLayout.commandPreview';
import { buildGameplayTacticalProjectionFrame } from '../GameplayLayout.tacticalProjection';
import {
  buildGameplayTokenProjection,
  buildGameplayVisibilityState,
} from '../GameplayLayout.tokens';
import { HexMapDisplay } from '../HexMapDisplay';
import {
  areLineOfSightOverlayPropsEqual,
  LineOfSightOverlay,
} from '../overlays/LineOfSightOverlay';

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

const AC_5: IWeapon = {
  id: 'ac5-1',
  name: 'AC/5',
  shortRange: 6,
  mediumRange: 12,
  longRange: 18,
  damage: 5,
  heat: 1,
  minRange: 0,
  ammoPerTon: 20,
  destroyed: false,
  location: 'RIGHT_ARM',
};

const LRM_10: IWeapon = {
  id: 'lrm-10-1',
  name: 'LRM 10',
  shortRange: 7,
  mediumRange: 14,
  longRange: 21,
  damage: 10,
  heat: 4,
  minRange: 0,
  ammoPerTon: 12,
  destroyed: false,
  location: 'LEFT_TORSO',
};

function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

function makeBaseGrid(overrides: readonly IHex[] = [], radius = 6): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q += 1) {
    for (let r = -radius; r <= radius; r += 1) {
      if (Math.abs(q + r) <= radius) {
        hexes.set(`${q},${r}`, makeHex(q, r));
      }
    }
  }
  for (const hex of overrides) {
    hexes.set(`${hex.coord.q},${hex.coord.r}`, hex);
  }
  return { config: { radius }, hexes };
}

function weaponToStatus(weapon: IWeapon): IWeaponStatus {
  return {
    id: weapon.id,
    name: weapon.name,
    category: inferWeaponCategory(weapon),
    location: weapon.location ?? 'RIGHT_TORSO',
    destroyed: weapon.destroyed,
    firedThisTurn: false,
    heat: weapon.heat,
    damage: weapon.damage,
    ranges: {
      short: weapon.shortRange,
      medium: weapon.mediumRange,
      long: weapon.longRange,
      ...(weapon.minRange > 0 ? { minimum: weapon.minRange } : {}),
    },
  };
}

function placeAndLockUnit(
  session: IGameSession,
  unitId: string,
  to: IHexCoordinate,
  facing: Facing,
): IGameSession {
  const from = session.currentState.units[unitId]!.position;
  let next = appendEvent(
    session,
    createMovementDeclaredEvent(
      session.id,
      session.events.length,
      session.currentState.turn,
      unitId,
      from,
      to,
      facing,
      MovementType.Stationary,
      0,
      0,
      [to],
      { hexesMoved: 0 },
    ),
  );
  next = appendEvent(
    next,
    createMovementLockedEvent(
      next.id,
      next.events.length,
      next.currentState.turn,
      unitId,
    ),
  );
  return next;
}

function buildWeaponAttackSession(options: {
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly mapRadius?: number;
  readonly attackerPos?: IHexCoordinate;
  readonly targetPos?: IHexCoordinate;
  readonly secondaryTargetPos?: IHexCoordinate;
  readonly spotterPos?: IHexCoordinate;
  readonly attackerOverrides?: Partial<IGameUnit>;
  readonly targetOverrides?: Partial<IGameUnit>;
  readonly spotterOverrides?: Partial<IGameUnit>;
}): IGameSession {
  const units: IGameUnit[] = [
    {
      id: 'a1',
      name: 'Attacker',
      side: GameSide.Player,
      unitRef: 'attacker-mech',
      pilotRef: 'p1',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
      ...options.attackerOverrides,
    } as IGameUnit,
    {
      id: 't1',
      name: 'Target',
      side: GameSide.Opponent,
      unitRef: 'target-mech',
      pilotRef: 'p2',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
      ...options.targetOverrides,
    } as IGameUnit,
  ];
  if (options.secondaryTargetPos) {
    units.push({
      id: 't2',
      name: 'Secondary Target',
      side: GameSide.Opponent,
      unitRef: 'target-2-mech',
      pilotRef: 'p4',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
    } as IGameUnit);
  }
  if (options.spotterPos) {
    units.push({
      id: 's1',
      name: 'Spotter',
      side: GameSide.Player,
      unitRef: 'spotter-mech',
      pilotRef: 'p3',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
      ...options.spotterOverrides,
    } as IGameUnit);
  }
  let session = createGameSession(
    {
      mapRadius: options.mapRadius ?? 6,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: options.optionalRules ?? [],
      ...(options.environmentalConditions !== undefined
        ? { environmentalConditions: options.environmentalConditions }
        : {}),
    } as never,
    units,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session);
  session = advancePhase(session); // Initiative -> Movement
  session = placeAndLockUnit(
    session,
    'a1',
    options.attackerPos ?? { q: 0, r: 0 },
    Facing.Southeast,
  );
  if (options.spotterPos) {
    session = placeAndLockUnit(
      session,
      's1',
      options.spotterPos,
      Facing.Southeast,
    );
  }
  session = placeAndLockUnit(
    session,
    't1',
    options.targetPos ?? { q: 2, r: 0 },
    Facing.North,
  );
  if (options.secondaryTargetPos) {
    session = placeAndLockUnit(
      session,
      't2',
      options.secondaryTargetPos,
      Facing.North,
    );
  }
  session = advancePhase(session); // Movement -> WeaponAttack
  return session;
}

function buildTokens(
  session: IGameSession,
  selectedId = 'a1',
  activeTargetId: string | null = 't1',
): readonly IUnitToken[] {
  const unitsById = new Map(session.units.map((u) => [u.id, u]));
  return Object.entries(session.currentState.units).map(([unitId, state]) => {
    const unit = unitsById.get(unitId);
    return unitStateToToken(
      unitId,
      state,
      {
        name: unit?.name ?? unitId,
        side: state.side,
        unitType: unit?.unitType,
      },
      {
        isSelected: unitId === selectedId,
        isValidTarget: state.side !== GameSide.Player,
        isActiveTarget: unitId === activeTargetId,
      },
    );
  });
}

function commitAttackDeclared(params: {
  readonly session: IGameSession;
  readonly grid?: IHexGrid;
  readonly weapons: readonly IWeapon[];
  readonly targetId?: string;
}): IAttackDeclaredPayload {
  const targetId = params.targetId ?? 't1';
  const targetPos = params.session.currentState.units[targetId]!.position;
  const next = declareInteractiveSessionAttackGroup({
    session: params.session,
    weaponsByUnit: new Map([['a1', [...params.weapons]]]),
    attackerId: 'a1',
    targetId,
    weaponIds: params.weapons.map((w) => w.id),
    grid: params.grid,
    targetHex: targetPos,
  });
  const event = [...next.events]
    .reverse()
    .find((entry) => entry.type === GameEventType.AttackDeclared);
  expect(event).toBeDefined();
  return event!.payload as IAttackDeclaredPayload;
}

function selectedFromSession(session: IGameSession): ISelectedUnitProjection {
  return {
    id: 'a1',
    unit: session.units.find((u) => u.id === 'a1')!,
    state: session.currentState.units.a1!,
  };
}

function makeComposerIntent(
  assignments: IAttackIntentState['assignments'],
  focusedTargetId = 't1',
): IAttackIntentState {
  return {
    focusedTargetId,
    composedTwist: null,
    assignments,
  };
}

const MIXED_ENV: IEnvironmentalConditions = createEnvironmentalConditions({
  light: 'dusk', // +1 all weapons
  blowingSand: true, // +1 energy only
  wind: 'strong', // +2 missile only
});

describe('Phase 2 UI consumer wiring: optionalRules & environmentalConditions parity', () => {
  describe('LineOfSightOverlay optionalRules & React.memo cache accuracy', () => {
    // Shooter (0,0) elev 1 -> Target (4,0) elev 0 across mid-path LightWoods (2,0) elev 0.
    // Diagram LOS (omitted or TacOps LOS1): partial. Standard TW ([]): clear.
    const losGrid = makeBaseGrid([
      makeHex(0, 0, TerrainType.Clear, 1),
      makeHex(2, 0, TerrainType.LightWoods, 0),
      makeHex(4, 0, TerrainType.Clear, 0),
    ]);

    it('preserves omitted default, flips to clear on explicit [], and re-renders through React.memo on rule change', () => {
      const baseProps = {
        origin: { q: 0, r: 0 },
        target: { q: 4, r: 0 },
        grid: losGrid,
      };
      expect(
        areLineOfSightOverlayPropsEqual(baseProps, {
          ...baseProps,
          optionalRules: [],
        }),
      ).toBe(false);
      expect(
        areLineOfSightOverlayPropsEqual(
          { ...baseProps, optionalRules: [] },
          { ...baseProps, optionalRules: ['advanced_combat_tac_ops_los1'] },
        ),
      ).toBe(false);
      expect(
        areLineOfSightOverlayPropsEqual(
          { ...baseProps, optionalRules: ['advanced_combat_tac_ops_los1'] },
          { ...baseProps, optionalRules: ['advanced_combat_tac_ops_los1'] },
        ),
      ).toBe(true);

      const { rerender } = render(
        <svg>
          <LineOfSightOverlay {...baseProps} />
        </svg>,
      );
      expect(screen.getByTestId('los-line')).toHaveAttribute(
        'data-state',
        'partial',
      );

      rerender(
        <svg>
          <LineOfSightOverlay {...baseProps} optionalRules={[]} />
        </svg>,
      );
      expect(screen.getByTestId('los-line')).toHaveAttribute(
        'data-state',
        'clear',
      );

      rerender(
        <svg>
          <LineOfSightOverlay
            {...baseProps}
            optionalRules={['advanced_combat_tac_ops_los1']}
          />
        </svg>,
      );
      expect(screen.getByTestId('los-line')).toHaveAttribute(
        'data-state',
        'partial',
      );
    });
  });

  describe('combatTargetIds, GameplayLayout.tokens & GameplayLayout.tacticalProjection (indirect spotter LOS + shared cache accuracy)', () => {
    // Attacker (0,0) blocked by elev-4 wall at (1,0),(2,0) from target (5,1) elev 0.
    // Spotter (0,1) elev 1 looks across non-adjacent (2,1) HeavyWoods & (3,1) LightWoods.
    // Standard TW ([]): spotter sees over woods -> indirect fire valid (t1 valid target).
    // Omitted or TacOps LOS1: diagram LOS blocks spotter -> indirect fire unavailable (no valid target).
    const indirectGrid = makeBaseGrid([
      makeHex(0, 0, TerrainType.Clear, 0),
      makeHex(1, 0, TerrainType.Clear, 4),
      makeHex(2, 0, TerrainType.Clear, 4),
      makeHex(0, 1, TerrainType.Clear, 1),
      makeHex(2, 1, TerrainType.HeavyWoods, 0),
      makeHex(3, 1, TerrainType.LightWoods, 0),
      makeHex(5, 1, TerrainType.Clear, 0),
    ]);

    it('preserves omitted vs explicit [] vs TacOps LOS1 and never returns stale shared-cache results', () => {
      const twSession = buildWeaponAttackSession({
        optionalRules: [],
        attackerPos: { q: 0, r: 0 },
        spotterPos: { q: 0, r: 1 },
        targetPos: { q: 5, r: 1 },
      });
      const tokens = buildTokens(twSession);
      const unitWeapons = { a1: [weaponToStatus(LRM_10)] };

      // 1) Omitted optionalRules preserves legacy diagram LOS default -> spotter blocked -> []
      expect(
        deriveValidWeaponTargetIds({
          currentState: twSession.currentState,
          selectedUnitId: 'a1',
          tokens,
          mapRadius: twSession.config.mapRadius,
          grid: indirectGrid,
          unitWeapons,
        }),
      ).toEqual([]);

      // 2) Explicit [] on SAME currentState object must NOT hit omitted cache -> spotter sees -> ['t1']
      expect(
        deriveValidWeaponTargetIds({
          currentState: twSession.currentState,
          selectedUnitId: 'a1',
          tokens,
          mapRadius: twSession.config.mapRadius,
          grid: indirectGrid,
          unitWeapons,
          optionalRules: [],
        }),
      ).toEqual(['t1']);

      // 3) TacOps LOS1 on SAME currentState object -> spotter blocked -> []
      expect(
        deriveValidWeaponTargetIds({
          currentState: twSession.currentState,
          selectedUnitId: 'a1',
          tokens,
          mapRadius: twSession.config.mapRadius,
          grid: indirectGrid,
          unitWeapons,
          optionalRules: ['advanced_combat_tac_ops_los1'],
        }),
      ).toEqual([]);

      // 4) Committed indirect attack under TW ([]) matches GameplayLayout.tacticalProjection & GameplayLayout.tokens
      const committed = commitAttackDeclared({
        session: twSession,
        grid: indirectGrid,
        weapons: [LRM_10],
      });
      const twFrame = buildGameplayTacticalProjectionFrame({
        sessionId: twSession.id,
        mapRadius: twSession.config.mapRadius,
        currentState: twSession.currentState,
        selectedUnitId: 'a1',
        activeTargetId: 't1',
        playerSide: GameSide.Player,
        tokens,
        hexTerrain: hexTerrainFromGrid(indirectGrid),
        movementRange: [],
        grid: indirectGrid,
        unitWeapons,
        optionalRules: twSession.config.optionalRules,
        environmentalConditions: twSession.config.environmentalConditions,
      });
      const twHex = twFrame.lookup.get('5,1')?.combat;
      expect(twHex?.indirectFireAvailable).toBe(true);
      expect(twHex?.indirectFireSpotterId).toBe('s1');
      expect(twHex?.attackable).toBe(true);
      expect(twHex?.toHitNumber).toBe(committed.toHitNumber);

      const tacOpsSession = buildWeaponAttackSession({
        optionalRules: ['advanced_combat_tac_ops_los1'],
        attackerPos: { q: 0, r: 0 },
        spotterPos: { q: 0, r: 1 },
        targetPos: { q: 5, r: 1 },
      });
      const tacOpsFrame = buildGameplayTacticalProjectionFrame({
        sessionId: tacOpsSession.id,
        mapRadius: tacOpsSession.config.mapRadius,
        currentState: tacOpsSession.currentState,
        selectedUnitId: 'a1',
        activeTargetId: 't1',
        playerSide: GameSide.Player,
        tokens: buildTokens(tacOpsSession),
        hexTerrain: hexTerrainFromGrid(indirectGrid),
        movementRange: [],
        grid: indirectGrid,
        unitWeapons,
        optionalRules: tacOpsSession.config.optionalRules,
      });
      expect(
        tacOpsFrame.lookup.get('5,1')?.combat?.indirectFireAvailable,
      ).toBeUndefined();
      expect(tacOpsFrame.lookup.get('5,1')?.combat?.attackable).toBe(false);

      // 5) GameplayLayout.tokens marks t1 valid under [] and invalid under TacOps LOS1
      const twTokens = buildGameplayTokenProjection({
        currentState: twSession.currentState,
        config: twSession.config,
        session: twSession,
        unitInfoLookup: buildUnitInfoLookup(twSession.units),
        selectedUnitId: 'a1',
        validTargetIds: [],
        activeTargetId: null,
        validPhysicalTargetIds: [],
        activePhysicalTargetId: null,
        playerSide: GameSide.Player,
        localFogPlayerId: GameSide.Player.toString(),
        visibilityState: buildGameplayVisibilityState(
          twSession.currentState,
          null,
          indirectGrid,
        ),
        fogContactMemory: new Map(),
        combatGrid: indirectGrid,
        unitWeapons,
        hasInteractiveSession: true,
      });
      expect(twTokens.find((t) => t.unitId === 't1')?.isValidTarget).toBe(true);

      const tacOpsTokens = buildGameplayTokenProjection({
        currentState: tacOpsSession.currentState,
        config: tacOpsSession.config,
        session: tacOpsSession,
        unitInfoLookup: buildUnitInfoLookup(tacOpsSession.units),
        selectedUnitId: 'a1',
        validTargetIds: [],
        activeTargetId: null,
        validPhysicalTargetIds: [],
        activePhysicalTargetId: null,
        playerSide: GameSide.Player,
        localFogPlayerId: GameSide.Player.toString(),
        visibilityState: buildGameplayVisibilityState(
          tacOpsSession.currentState,
          null,
          indirectGrid,
        ),
        fogContactMemory: new Map(),
        combatGrid: indirectGrid,
        unitWeapons,
        hasInteractiveSession: true,
      });
      expect(tacOpsTokens.find((t) => t.unitId === 't1')?.isValidTarget).toBe(
        false,
      );
    });
  });

  describe('PLAYTEST_3 C3 spotter LOS & environmentalConditions across HexMapDisplay, combatPlan, commandPreview, tacticalProjection & AttackIntentComposer', () => {
    it('matches committed PLAYTEST_3 C3 spotter LOS gating across all UI preview consumers', () => {
      // Attacker (0,0) C3 Slave -> Target (6,0) distance 6 (Medium +2 for Medium Laser, clear LOS).
      // Spotter (4,2) C3 Master -> Target (6,0) distance 2 (Short +0), blocked by elev-3 hill at (5,1).
      const c3Grid = makeBaseGrid([makeHex(5, 1, TerrainType.Clear, 3)]);
      const mlStatus = weaponToStatus(MEDIUM_LASER);
      const unitWeapons = { a1: [mlStatus] };

      const twSession = buildWeaponAttackSession({
        optionalRules: [],
        attackerPos: { q: 0, r: 0 },
        spotterPos: { q: 4, r: 2 },
        targetPos: { q: 6, r: 0 },
        attackerOverrides: {
          c3Equipment: [{ role: 'slave', sourceEquipmentId: 'ISC3S' }],
        },
        spotterOverrides: {
          c3Equipment: [{ role: 'master', sourceEquipmentId: 'ISC3M' }],
        },
      });
      const pt3Session = buildWeaponAttackSession({
        optionalRules: ['PLAYTEST_3'],
        attackerPos: { q: 0, r: 0 },
        spotterPos: { q: 4, r: 2 },
        targetPos: { q: 6, r: 0 },
        attackerOverrides: {
          c3Equipment: [{ role: 'slave', sourceEquipmentId: 'ISC3S' }],
        },
        spotterOverrides: {
          c3Equipment: [{ role: 'master', sourceEquipmentId: 'ISC3M' }],
        },
      });

      const twCommitted = commitAttackDeclared({
        session: twSession,
        grid: c3Grid,
        weapons: [MEDIUM_LASER],
      });
      const pt3Committed = commitAttackDeclared({
        session: pt3Session,
        grid: c3Grid,
        weapons: [MEDIUM_LASER],
      });
      expect(twCommitted.toHitNumber).toBe(4);
      expect(pt3Committed.toHitNumber).toBe(6);

      for (const [session, committed, expectC3] of [
        [twSession, twCommitted, true] as const,
        [pt3Session, pt3Committed, false] as const,
      ]) {
        const tokens = buildTokens(session);

        // 1. GameplayLayout.tacticalProjection
        const frame = buildGameplayTacticalProjectionFrame({
          sessionId: session.id,
          mapRadius: session.config.mapRadius,
          currentState: session.currentState,
          selectedUnitId: 'a1',
          activeTargetId: 't1',
          playerSide: GameSide.Player,
          tokens,
          hexTerrain: hexTerrainFromGrid(c3Grid),
          movementRange: [],
          grid: c3Grid,
          unitWeapons,
          optionalRules: session.config.optionalRules,
          environmentalConditions: session.config.environmentalConditions,
        });
        expect(frame.lookup.get('6,0')?.combat?.toHitNumber).toBe(
          committed.toHitNumber,
        );
        expect(Boolean(frame.lookup.get('6,0')?.combat?.c3BenefitApplied)).toBe(
          expectC3,
        );

        // 2. GameplayLayout.commandPreview (reads the frame)
        const preview = buildCommandPreviewInputs({
          tacticalProjectionFrame: frame,
          physicalAttackOptionsByTargetId: {},
          currentState: session.currentState,
          selectedUnitId: 'a1',
          activeTargetId: 't1',
          tokens,
          unitBindings: session.units,
          mapRadius: session.config.mapRadius,
          grid: c3Grid,
          unitWeapons,
          hitChance: null,
          optionalRules: session.config.optionalRules,
          environmentalConditions: session.config.environmentalConditions,
        });
        expect(preview.combatInfo?.toHitNumber).toBe(committed.toHitNumber);

        // 3. combatPlan
        const panelProjection = combatProjectionForAttackTarget({
          selected: selectedFromSession(session),
          targetUnitId: 't1',
          session,
          grid: c3Grid,
          unitWeaponStatuses: [mlStatus],
        });
        expect(panelProjection?.toHitNumber).toBe(committed.toHitNumber);

        // 4. AttackIntentComposer.model (primary target)
        const composerRows = buildWeaponPaletteRows(
          makeComposerIntent([{ weaponId: mlStatus.id, targetId: 't1' }]),
          {
            active: true,
            attackerId: 'a1',
            unit: session.currentState.units.a1!,
            weapons: [mlStatus],
            session,
            grid: c3Grid,
            gunnery: 4,
            heatDissipation: 10,
            movementHeat: 0,
          },
        );
        expect(composerRows[0]?.finalToHit).toBe(committed.toHitNumber);
      }
    });

    it('matches committed mixed-volley environmentalConditions & Environmental Specialist SPA across all UI preview consumers', () => {
      const grid = makeBaseGrid();
      const weapons = [MEDIUM_LASER, AC_5, LRM_10];
      const statuses = weapons.map(weaponToStatus);
      const unitWeapons = { a1: statuses };

      const session = buildWeaponAttackSession({
        optionalRules: [],
        environmentalConditions: MIXED_ENV,
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 2, r: 0 },
        secondaryTargetPos: { q: 3, r: 0 },
      });
      const committed = commitAttackDeclared({
        session,
        grid,
        weapons,
      });
      const committedByWeaponId = new Map(
        (committed.weaponAttacks ?? []).map((w) => [w.weaponId, w.toHitNumber]),
      );
      // Base 4 + Dusk (+1) + Blowing Sand (+1 energy only) / Strong Wind (+2 missile, +1 ballistic)
      expect(committedByWeaponId.get(MEDIUM_LASER.id)).toBe(6);
      expect(committedByWeaponId.get(AC_5.id)).toBe(6);
      expect(committedByWeaponId.get(LRM_10.id)).toBe(7);

      const tokens = buildTokens(session);

      // 1. GameplayLayout.tacticalProjection (and cache accuracy when env changes on same state)
      const clearFrame = buildGameplayTacticalProjectionFrame({
        sessionId: session.id,
        mapRadius: session.config.mapRadius,
        currentState: session.currentState,
        selectedUnitId: 'a1',
        activeTargetId: 't1',
        playerSide: GameSide.Player,
        tokens,
        hexTerrain: hexTerrainFromGrid(grid),
        movementRange: [],
        grid,
        unitWeapons,
        optionalRules: [],
      });
      expect(clearFrame.lookup.get('2,0')?.combat?.toHitNumber).toBe(4);

      const envFrame = buildGameplayTacticalProjectionFrame({
        sessionId: session.id,
        mapRadius: session.config.mapRadius,
        currentState: session.currentState,
        selectedUnitId: 'a1',
        activeTargetId: 't1',
        playerSide: GameSide.Player,
        tokens,
        hexTerrain: hexTerrainFromGrid(grid),
        movementRange: [],
        grid,
        unitWeapons,
        optionalRules: [],
        environmentalConditions: MIXED_ENV,
      });
      const envFrameByWeapon = new Map(
        (envFrame.lookup.get('2,0')?.combat?.weaponRangeOptions ?? []).map(
          (o) => [o.weaponId, o.toHitNumber],
        ),
      );
      expect(envFrameByWeapon.get(MEDIUM_LASER.id)).toBe(6);
      expect(envFrameByWeapon.get(AC_5.id)).toBe(6);
      expect(envFrameByWeapon.get(LRM_10.id)).toBe(7);

      // 2. GameplayLayout.commandPreview (reads the frame)
      const preview = buildCommandPreviewInputs({
        tacticalProjectionFrame: envFrame,
        physicalAttackOptionsByTargetId: {},
        currentState: session.currentState,
        selectedUnitId: 'a1',
        activeTargetId: 't1',
        tokens,
        unitBindings: session.units,
        mapRadius: session.config.mapRadius,
        grid,
        unitWeapons,
        hitChance: null,
        optionalRules: [],
        environmentalConditions: MIXED_ENV,
      });
      const previewByWeapon = new Map(
        (preview.combatInfo?.weaponRangeOptions ?? []).map((o) => [
          o.weaponId,
          o.toHitNumber,
        ]),
      );
      expect(previewByWeapon.get(MEDIUM_LASER.id)).toBe(6);
      expect(previewByWeapon.get(AC_5.id)).toBe(6);
      expect(previewByWeapon.get(LRM_10.id)).toBe(7);

      // 3. combatPlan (projection AND forecastOptionsForAttackPlan)
      const panelProjection = combatProjectionForAttackTarget({
        selected: selectedFromSession(session),
        targetUnitId: 't1',
        session,
        grid,
        unitWeaponStatuses: statuses,
      });
      const panelByWeapon = new Map(
        (panelProjection?.weaponRangeOptions ?? []).map((o) => [
          o.weaponId,
          o.toHitNumber,
        ]),
      );
      expect(panelByWeapon.get(MEDIUM_LASER.id)).toBe(6);
      expect(panelByWeapon.get(AC_5.id)).toBe(6);
      expect(panelByWeapon.get(LRM_10.id)).toBe(7);

      const forecastOpts = forecastOptionsForAttackPlan({
        isIndirectFire: false,
        selected: selectedFromSession(session),
        session,
        targetUnitId: 't1',
      });
      const modalRows = buildToHitForecast(
        forecastOpts!.attackerForWeapon!({
          weaponId: MEDIUM_LASER.id,
          weaponName: MEDIUM_LASER.name,
          minRange: 0,
          shortRange: 3,
          mediumRange: 6,
          longRange: 9,
        }),
        {
          movementType: MovementType.Stationary,
          hexesMoved: 0,
          prone: false,
          immobile: false,
          partialCover: false,
        },
        weapons.map((w) => ({
          weaponId: w.id,
          weaponName: w.name,
          minRange: w.minRange,
          shortRange: w.shortRange,
          mediumRange: w.mediumRange,
          longRange: w.longRange,
        })),
        2,
        forecastOpts,
      );
      expect(
        modalRows.find((r) => r.weaponId === MEDIUM_LASER.id)?.finalToHit,
      ).toBe(6);
      expect(modalRows.find((r) => r.weaponId === AC_5.id)?.finalToHit).toBe(6);
      expect(modalRows.find((r) => r.weaponId === LRM_10.id)?.finalToHit).toBe(
        7,
      );

      // 4. AttackIntentComposer (primary target, secondary target +1 front arc, and no-grid fallback)
      const primaryRows = buildWeaponPaletteRows(
        makeComposerIntent([
          { weaponId: MEDIUM_LASER.id, targetId: 't1' },
          { weaponId: AC_5.id, targetId: 't1' },
          { weaponId: LRM_10.id, targetId: 't1' },
        ]),
        {
          active: true,
          attackerId: 'a1',
          unit: session.currentState.units.a1!,
          weapons: statuses,
          session,
          grid,
          gunnery: 4,
          heatDissipation: 10,
          movementHeat: 0,
        },
      );
      expect(
        primaryRows.find((r) => r.weaponId === MEDIUM_LASER.id)?.finalToHit,
      ).toBe(6);
      expect(primaryRows.find((r) => r.weaponId === AC_5.id)?.finalToHit).toBe(
        6,
      );
      expect(
        primaryRows.find((r) => r.weaponId === LRM_10.id)?.finalToHit,
      ).toBe(7);

      const multiTargetRows = buildWeaponPaletteRows(
        makeComposerIntent([
          { weaponId: AC_5.id, targetId: 't1' },
          { weaponId: MEDIUM_LASER.id, targetId: 't2' },
          { weaponId: LRM_10.id, targetId: 't2' },
        ]),
        {
          active: true,
          attackerId: 'a1',
          unit: session.currentState.units.a1!,
          weapons: statuses,
          session,
          grid,
          gunnery: 4,
          heatDissipation: 10,
          movementHeat: 0,
        },
      );
      expect(
        multiTargetRows.find((r) => r.weaponId === AC_5.id)?.finalToHit,
      ).toBe(6);
      // Secondary target t2 in front arc adds +1 to each weapon's per-weapon env TN
      expect(
        multiTargetRows.find((r) => r.weaponId === MEDIUM_LASER.id)?.finalToHit,
      ).toBe(7);
      expect(
        multiTargetRows.find((r) => r.weaponId === LRM_10.id)?.finalToHit,
      ).toBe(8);

      // No-grid fallback still applies per-weapon environmentalConditions matching committed no-grid declaration
      const committedNoGrid = commitAttackDeclared({
        session,
        weapons,
      });
      const committedNoGridByWeapon = new Map(
        (committedNoGrid.weaponAttacks ?? []).map((w) => [
          w.weaponId,
          w.toHitNumber,
        ]),
      );
      const noGridRows = buildWeaponPaletteRows(
        makeComposerIntent([
          { weaponId: MEDIUM_LASER.id, targetId: 't1' },
          { weaponId: AC_5.id, targetId: 't1' },
          { weaponId: LRM_10.id, targetId: 't1' },
        ]),
        {
          active: true,
          attackerId: 'a1',
          unit: session.currentState.units.a1!,
          weapons: statuses,
          session,
          grid: null,
          gunnery: 4,
          heatDissipation: 10,
          movementHeat: 0,
        },
      );
      expect(
        noGridRows.find((r) => r.weaponId === MEDIUM_LASER.id)?.finalToHit,
      ).toBe(committedNoGridByWeapon.get(MEDIUM_LASER.id));
      expect(noGridRows.find((r) => r.weaponId === AC_5.id)?.finalToHit).toBe(
        committedNoGridByWeapon.get(AC_5.id),
      );
      expect(noGridRows.find((r) => r.weaponId === LRM_10.id)?.finalToHit).toBe(
        committedNoGridByWeapon.get(LRM_10.id),
      );

      // 5. Environmental Specialist SPA (heavy_fog +1 reduced to 0)
      const fogEnv = createEnvironmentalConditions({ fog: 'heavy_fog' });
      const envSpecSession = buildWeaponAttackSession({
        optionalRules: [],
        environmentalConditions: fogEnv,
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 2, r: 0 },
        attackerOverrides: {
          abilities: ['env_specialist'],
          designatedEnvironment: 'fog',
        } as Partial<IGameUnit>,
      });
      const envSpecCommitted = commitAttackDeclared({
        session: envSpecSession,
        grid,
        weapons: [MEDIUM_LASER],
      });
      // Base 4 + Heavy Fog (+1) - Env Specialist (-1) = 4
      expect(envSpecCommitted.toHitNumber).toBe(4);
      const envSpecPanel = combatProjectionForAttackTarget({
        selected: selectedFromSession(envSpecSession),
        targetUnitId: 't1',
        session: envSpecSession,
        grid,
        unitWeaponStatuses: [weaponToStatus(MEDIUM_LASER)],
      });
      expect(envSpecPanel?.toHitNumber).toBe(envSpecCommitted.toHitNumber);
      const envSpecComposer = buildWeaponPaletteRows(
        makeComposerIntent([{ weaponId: MEDIUM_LASER.id, targetId: 't1' }]),
        {
          active: true,
          attackerId: 'a1',
          unit: envSpecSession.currentState.units.a1!,
          weapons: [weaponToStatus(MEDIUM_LASER)],
          session: envSpecSession,
          grid,
          gunnery: 4,
          heatDissipation: 10,
          movementHeat: 0,
        },
      );
      expect(envSpecComposer[0]?.finalToHit).toBe(envSpecCommitted.toHitNumber);
    });

    it('aligns AttackIntentComposer with committed F3 vehicle horizontal cover and weapon.category SPA', () => {
      // Attacker (0,0) elev 0 -> Target vehicle (2,0) elev 1 behind an elev-1
      // hill at (1,0), which reaches the vehicle's top.
      // Vehicle target is ineligible for Mek horizontal partial cover.
      // Attacker has Gunnery Specialist ('specialist') for Energy (-1 Energy, +1 non-Energy).
      const coverGrid = makeBaseGrid([
        makeHex(0, 0, TerrainType.Clear, 0),
        makeHex(1, 0, TerrainType.Clear, 1),
        makeHex(2, 0, TerrainType.Clear, 1),
      ]);
      const session = buildWeaponAttackSession({
        optionalRules: [],
        environmentalConditions: createEnvironmentalConditions({
          light: 'dusk',
        }),
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 2, r: 0 },
        attackerOverrides: {
          abilities: ['specialist'],
          designatedWeaponCategory: 'energy',
        } as Partial<IGameUnit>,
        targetOverrides: {
          unitType: UnitType.VEHICLE,
          vehicleInit: {
            motionType: GroundMotionType.TRACKED,
            originalCruiseMP: 4,
            armor: { Front: 20, Left: 15, Right: 15, Rear: 10 },
            structure: { Front: 5, Left: 5, Right: 5, Rear: 5 },
          },
        } as Partial<IGameUnit>,
      });
      const committed = commitAttackDeclared({
        session,
        grid: coverGrid,
        weapons: [MEDIUM_LASER, LRM_10],
      });
      const committedByWeapon = new Map(
        (committed.weaponAttacks ?? []).map((w) => [w.weaponId, w.toHitNumber]),
      );
      // Base 4 + Dusk (+1) + 0 cover (vehicle) + Gunnery Specialist (-1 ML / +1 LRM) = 4 (ML) / 6 (LRM)
      expect(committedByWeapon.get(MEDIUM_LASER.id)).toBe(4);
      expect(committedByWeapon.get(LRM_10.id)).toBe(6);

      const statuses = [weaponToStatus(MEDIUM_LASER), weaponToStatus(LRM_10)];
      const rows = buildWeaponPaletteRows(
        makeComposerIntent([
          { weaponId: MEDIUM_LASER.id, targetId: 't1' },
          { weaponId: LRM_10.id, targetId: 't1' },
        ]),
        {
          active: true,
          attackerId: 'a1',
          unit: session.currentState.units.a1!,
          weapons: statuses,
          session,
          grid: coverGrid,
          gunnery: 4,
          heatDissipation: 10,
          movementHeat: 0,
        },
      );
      expect(rows.find((r) => r.weaponId === MEDIUM_LASER.id)?.finalToHit).toBe(
        committedByWeapon.get(MEDIUM_LASER.id),
      );
      expect(rows.find((r) => r.weaponId === LRM_10.id)?.finalToHit).toBe(
        committedByWeapon.get(LRM_10.id),
      );
    });
  });

  describe('HexMapDisplay standalone & GameplayLayout live wiring', () => {
    const losGrid = makeBaseGrid(
      [
        makeHex(0, 0, TerrainType.Clear, 1),
        makeHex(2, 0, TerrainType.LightWoods, 0),
        makeHex(4, 0, TerrainType.Clear, 0),
      ],
      4,
    );

    it('wires optionalRules and environmentalConditions in standalone HexMapDisplay and its hovered LineOfSightOverlay', () => {
      const env = createEnvironmentalConditions({
        light: 'dusk',
        blowingSand: true,
      });
      const twSession = buildWeaponAttackSession({
        mapRadius: 4,
        optionalRules: [],
        environmentalConditions: env,
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 4, r: 0 },
      });
      const tacOpsSession = buildWeaponAttackSession({
        mapRadius: 4,
        optionalRules: ['advanced_combat_tac_ops_los1'],
        environmentalConditions: env,
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 4, r: 0 },
      });
      const twCommitted = commitAttackDeclared({
        session: twSession,
        grid: losGrid,
        weapons: [MEDIUM_LASER],
      });
      const tacOpsCommitted = commitAttackDeclared({
        session: tacOpsSession,
        grid: losGrid,
        weapons: [MEDIUM_LASER],
      });
      // Range 4 = Medium (+2), Base 4 + Medium (+2) + Dusk (+1) + Blowing Sand (+1) = 8 (TW) / 9 (TacOps +1 woods)
      expect(twCommitted.toHitNumber).toBe(8);
      expect(tacOpsCommitted.toHitNumber).toBe(9);

      const mlStatus = weaponToStatus(MEDIUM_LASER);
      const terrain = hexTerrainFromGrid(losGrid);
      const { rerender } = render(
        <HexMapDisplay
          radius={4}
          tokens={buildTokens(twSession)}
          selectedHex={{ q: 0, r: 0 }}
          hexTerrain={terrain}
          targetUnitId="t1"
          unitWeapons={{ a1: [mlStatus] }}
          combatState={twSession.currentState}
          optionalRules={twSession.config.optionalRules}
          environmentalConditions={twSession.config.environmentalConditions}
        />,
      );
      const targetHex = screen.getByTestId('hex-4-0');
      expect(targetHex).toHaveAttribute('data-combat-los-state', 'clear');
      expect(targetHex).toHaveAttribute(
        'data-combat-to-hit-number',
        String(twCommitted.toHitNumber),
      );
      fireEvent.click(screen.getByTestId('overlay-toggle-los'));
      fireEvent.mouseEnter(targetHex);
      expect(screen.getByTestId('los-line')).toHaveAttribute(
        'data-state',
        'clear',
      );

      // Flip to TacOps LOS1 -> both hex cell projection AND LineOfSightOverlay update
      rerender(
        <HexMapDisplay
          radius={4}
          tokens={buildTokens(tacOpsSession)}
          selectedHex={{ q: 0, r: 0 }}
          hexTerrain={terrain}
          targetUnitId="t1"
          unitWeapons={{ a1: [mlStatus] }}
          combatState={tacOpsSession.currentState}
          optionalRules={tacOpsSession.config.optionalRules}
          environmentalConditions={tacOpsSession.config.environmentalConditions}
        />,
      );
      expect(screen.getByTestId('hex-4-0')).toHaveAttribute(
        'data-combat-los-state',
        'partial',
      );
      expect(screen.getByTestId('hex-4-0')).toHaveAttribute(
        'data-combat-to-hit-number',
        String(tacOpsCommitted.toHitNumber),
      );
      expect(screen.getByTestId('los-line')).toHaveAttribute(
        'data-state',
        'partial',
      );

      // Omitted optionalRules preserves legacy diagram LOS ('partial')
      rerender(
        <HexMapDisplay
          radius={4}
          tokens={buildTokens(twSession)}
          selectedHex={{ q: 0, r: 0 }}
          hexTerrain={terrain}
          targetUnitId="t1"
          unitWeapons={{ a1: [mlStatus] }}
          combatState={twSession.currentState}
        />,
      );
      expect(screen.getByTestId('hex-4-0')).toHaveAttribute(
        'data-combat-los-state',
        'partial',
      );
      expect(screen.getByTestId('los-line')).toHaveAttribute(
        'data-state',
        'partial',
      );
    });

    it('wires session.config.optionalRules & environmentalConditions end-to-end through GameplayLayout', () => {
      const env = createEnvironmentalConditions({
        light: 'dusk',
        blowingSand: true,
      });
      const twSession = buildWeaponAttackSession({
        mapRadius: 4,
        optionalRules: [],
        environmentalConditions: env,
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 4, r: 0 },
      });
      const committed = commitAttackDeclared({
        session: twSession,
        grid: losGrid,
        weapons: [MEDIUM_LASER],
      });
      const mlStatus = weaponToStatus(MEDIUM_LASER);
      const interactiveSession = {
        getGrid: () => losGrid,
        getMovementCapability: () => ({ walkMP: 4, runMP: 6, jumpMP: 0 }),
        declareWithdrawal: jest.fn(),
        concede: jest.fn(),
        isGameOver: () => false,
        getSession: () => twSession,
      } as unknown as InteractiveSession;

      render(
        <GameplayLayout
          session={twSession}
          selectedUnitId="a1"
          onUnitSelect={jest.fn()}
          onAction={jest.fn()}
          isPlayerTurn={true}
          unitWeapons={{ a1: [mlStatus] }}
          interactiveSession={interactiveSession}
          playerSide={GameSide.Player}
        />,
      );

      const targetHex = screen.getByTestId('hex-4-0');
      expect(targetHex).toHaveAttribute('data-combat-los-state', 'clear');
      expect(targetHex).toHaveAttribute(
        'data-combat-to-hit-number',
        String(committed.toHitNumber),
      );
      fireEvent.click(screen.getByTestId('overlay-toggle-los'));
      fireEvent.mouseEnter(targetHex);
      expect(screen.getByTestId('los-line')).toHaveAttribute(
        'data-state',
        'clear',
      );
    });
  });
});
