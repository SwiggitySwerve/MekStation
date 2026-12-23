/**
 * Phase 2 F3: the P2P fog-safe movement/attack translators
 * (`intentTranslationCombatTranslators.ts`) decide visibility as engine attack
 * validation does. The other F3 cases, and the pinned MegaMek references, are
 * in the engine's visibility.rulesParity.f3.test.ts.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackInvalidPayload,
  IMovementCapability,
} from '@/types/gameplay';

import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import {
  buildDeclareAttackIntent,
  buildDeclareMovementIntent,
  translateIntentToEvents,
} from '@/lib/p2p/intentTranslation';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  buildWeaponAttackSession,
  makeElevatedMidPathWoodsGrid,
  makeFlatLineGrid,
  makeGrid,
  makeHex,
  MEDIUM_LASER,
  MEDIUM_LASER_STATUS,
  PLAYER_ID,
  WALK6_RUN9,
} from '@/utils/gameplay/__tests__/visibility.rulesParity.f3.test-helpers';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';

describe('Phase 2 F3 authoritative visibility rules parity', () => {
  describe('explicit LOS optionalRules and omitted-vs-[] preservation', () => {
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
});
