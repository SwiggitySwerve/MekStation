/**
 * Phase 2 F3 AI vision visibility rules parity regression suite (item 5):
 * - `packages/engine/src/simulation/ai/AIVisionAdvisor.ts`
 * - `packages/engine/src/simulation/ai/BotPlayerMovementDecision.ts` (`buildMoveScoreContext`)
 * - `packages/engine/src/simulation/ai/BotPlayer.ts` (`playMovementPhase` options forwarding)
 *
 * Verifies omitted `optionalRules` (legacy diagram LOS) vs explicit `[]`
 * (standard TW non-diagram LOS) vs `['ADVANCED_COMBAT_TAC_OPS_LOS1']`
 * (TacOps diagram LOS), grounded DropShip 10-level LOS blockers (with live
 * unit occupants, airborne/destroyed/non-DropShip controls, and stale grid
 * `occupantId` clearing), direct caller context forwarding, and default
 * seeded parity.
 *
 * Pinned MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - `megamek/src/megamek/common/LosEffects.java:878,918,1569,1579,1630,1663,1689,1736,1754,1975`
 * - `megamek/src/megamek/common/LosEffects.java:1536-1548,2050-2060`
 * - `megamek/src/megamek/server/totalWarfare/TWGameManager.java:25882-25885`
 * - `megamek/src/megamek/server/ServerHelper.java:401-407`
 */

import type { IHex, IHexGrid, IMovementCapability } from '@/types/gameplay';
import type { IElectronicWarfareState } from '@/utils/gameplay/electronicWarfare';

import { Facing, MovementType, TerrainType } from '@/types/gameplay';
import { coordToKey } from '@/utils/gameplay/hexMath';

import type { IAIUnitState } from '../ai/types';

import {
  resolveAdvancedParameters,
  resolveResourceParameters,
  resolveTierParameters,
} from '../ai/AITierRegistry';
import { adviseDestination } from '../ai/AIVisionAdvisor';
import { BotPlayer } from '../ai/BotPlayer';
import { buildMoveScoreContext } from '../ai/BotPlayerMovementDecision';
import { SeededRandom } from '../core/SeededRandom';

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
 * Real discriminating elevated mid-path woods grid:
 * - `(0,0)` elev 2 -> `(1,0)` clear -> `(2,0)` HeavyWoods -> `(3,0)` LightWoods -> `(4,0)` elev 0:
 *   - omitted `optionalRules` (legacy diagram LOS) -> BLOCKED
 *   - `optionalRules: []` (standard TW non-diagram LOS) -> HAS LOS
 *   - `optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1']` -> BLOCKED
 * - `(0,1)` -> `(4,0)` passes through clear hexes `(1,1)`, `(2,1)`, `(3,0)`? Wait:
 *   put clear hexes along r = 1 and r = 2 so `(0,2)` -> `(4,0)` is clear of woods!
 */
function makeDiscriminatingWoodsGrid(): IHexGrid {
  const hexes: IHex[] = [];
  for (let q = -2; q <= 6; q++) {
    for (let r = -2; r <= 3; r++) {
      hexes.push(makeHex(q, r, TerrainType.Clear, 0));
    }
  }
  const grid = makeGrid(hexes, 12);
  grid.hexes.set('0,0', makeHex(0, 0, TerrainType.Clear, 2));
  grid.hexes.set('2,0', makeHex(2, 0, TerrainType.HeavyWoods, 0));
  grid.hexes.set('3,0', makeHex(3, 0, TerrainType.LightWoods, 0));
  return grid;
}

function makeFlatGrid(
  overrides: Readonly<Record<string, Partial<IHex>>> = {},
): IHexGrid {
  const hexes: IHex[] = [];
  for (let q = -2; q <= 4; q++) {
    for (let r = -2; r <= 4; r++) {
      const key = `${q},${r}`;
      hexes.push({
        ...makeHex(q, r, TerrainType.Clear, 0),
        ...(overrides[key] ?? {}),
      });
    }
  }
  return makeGrid(hexes, 12);
}

const EMPTY_EW_STATE: IElectronicWarfareState = {
  ecmSuites: [],
  activeProbes: [],
};

function makeUnit(
  overrides: Partial<IAIUnitState> & { unitId: string },
): IAIUnitState {
  return {
    position: { q: 0, r: 0 },
    facing: Facing.Southeast,
    heat: 0,
    weapons: [],
    ammo: {},
    destroyed: false,
    gunnery: 4,
    movementType: MovementType.Stationary,
    hexesMoved: 0,
    ...overrides,
  };
}

describe('Phase 2 F3 AIVisionAdvisor & caller visibility rules parity (item 5)', () => {
  describe('explicit LOS optionalRules (omitted vs [] vs TAC_OPS_LOS1)', () => {
    it('distinguishes omitted (legacy diagram LOS), [] (TW non-diagram LOS), and TAC_OPS_LOS1 for scouting and LOS-breaking', () => {
      const grid = makeDiscriminatingWoodsGrid();
      const enemy = makeUnit({ unitId: 'e1', position: { q: 4, r: 0 } });
      const clearFlank = { q: 0, r: 2 }; // clear line to (4,0)

      // 1) Scouting from elevated (0,0) -> clearFlank (0,2):
      //    - omitted / TAC_OPS_LOS1: enemy is NOT spotted from (0,0), so moving to (0,2) newly spots it (scoutBonus = 1).
      //    - []: enemy IS already spotted from (0,0) under TW non-diagram LOS, so scoutBonus = 0.
      const scoutUnit = makeUnit({ unitId: 'a1', position: { q: 0, r: 0 } });
      expect(
        adviseDestination(scoutUnit, clearFlank, {
          grid,
          enemies: [enemy],
        }).scoutBonus,
      ).toBe(1);
      expect(
        adviseDestination(scoutUnit, clearFlank, {
          grid,
          enemies: [enemy],
          optionalRules: [],
        }).scoutBonus,
      ).toBe(0);
      expect(
        adviseDestination(scoutUnit, clearFlank, {
          grid,
          enemies: [enemy],
          optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
        }).scoutBonus,
      ).toBe(1);

      // 2) LOS-breaking from clearFlank (0,2) -> elevated (0,0):
      //    - omitted / TAC_OPS_LOS1: enemy spots (0,2) but NOT (0,0) -> losBreakBonus = 0.4.
      //    - []: enemy spots BOTH (0,2) and (0,0) under TW non-diagram LOS -> losBreakBonus = 0.
      const flankUnit = makeUnit({ unitId: 'a1', position: clearFlank });
      expect(
        adviseDestination(
          flankUnit,
          { q: 0, r: 0 },
          {
            grid,
            enemies: [enemy],
          },
        ).losBreakBonus,
      ).toBeGreaterThan(0);
      expect(
        adviseDestination(
          flankUnit,
          { q: 0, r: 0 },
          {
            grid,
            enemies: [enemy],
            optionalRules: [],
          },
        ).losBreakBonus,
      ).toBe(0);
      expect(
        adviseDestination(
          flankUnit,
          { q: 0, r: 0 },
          {
            grid,
            enemies: [enemy],
            optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
          },
        ).losBreakBonus,
      ).toBeGreaterThan(0);
    });
  });

  describe('grounded DropShip occupied blockers & live unit occupants', () => {
    it('blocks spotting behind a grounded DropShip in enemies, lancemates, or extra occupants while keeping the DropShip itself spotted', () => {
      const grid = makeFlatGrid();
      const moverAtOrigin = makeUnit({
        unitId: 'a1',
        position: { q: 0, r: 0 },
      });
      // Seven-hex footprint (Dropship.java:581-589): a ship at (2,0) also fills
      // (1,0), (1,1), (2,-1), (2,1), (3,-1) and (3,0). (0,0) -> (4,0) crosses
      // (1,0); the flank line (2,2) -> (4,0) crosses only (3,1), outside it.
      // Before the footprint the ship sat at (1,0) with e-behind at (2,0) and
      // flank (0,2); that flank line crosses (1,1), now a footprint hex.
      const flankHex = { q: 2, r: 2 };
      const enemyBehind = makeUnit({
        unitId: 'e-behind',
        position: { q: 4, r: 0 },
        unitType: 'BattleMech',
      });
      const groundedEnemyDropShip = makeUnit({
        unitId: 'ds-enemy',
        position: { q: 2, r: 0 },
        unitType: 'DropShip',
      });

      // Enemy grounded DropShip at (2,0): ds-enemy is already spotted from (0,0)
      // across its own footprint hex (1,0) (LosEffects.java:1539-1541),
      // e-behind at (4,0) is blocked -> flanking newly spots ONLY e-behind (scoutBonus === 1).
      const enemyDsAdvice = adviseDestination(moverAtOrigin, flankHex, {
        grid,
        enemies: [groundedEnemyDropShip, enemyBehind],
        optionalRules: [],
      });
      expect(enemyDsAdvice.scoutBonus).toBe(1);

      // Stepping from the flank behind the grounded DropShip to (0,0) breaks e-behind's spotting line.
      // (Use extra occupant so ds-enemy itself is not spotting (0,0) as an enemy.)
      const extraDropShip = makeUnit({
        unitId: 'ds-neutral',
        position: { q: 2, r: 0 },
        unitType: 'DropShip',
      });
      const moverAtFlank = makeUnit({ unitId: 'a1', position: flankHex });
      const breakAdvice = adviseDestination(
        moverAtFlank,
        { q: 0, r: 0 },
        {
          grid,
          enemies: [enemyBehind],
          occupants: [extraDropShip],
          optionalRules: [],
        },
      );
      expect(breakAdvice.losBreakBonus).toBeGreaterThan(0);
      expect(breakAdvice.scoutBonus).toBe(0);

      // Extra occupant DropShip also blocks scouting from (0,0) -> (4,0) without itself being counted as a scouted enemy.
      const neutralScoutAdvice = adviseDestination(moverAtOrigin, flankHex, {
        grid,
        enemies: [enemyBehind],
        occupants: [extraDropShip],
        optionalRules: [],
      });
      expect(neutralScoutAdvice.scoutBonus).toBe(1);

      // A friendly lancemate DropShip at (2,0) blocks the enemy's line too:
      // verify enemy LOS-break behind a friendly DropShip.
      const friendlyDropShip = makeUnit({
        unitId: 'ds-friendly',
        position: { q: 2, r: 0 },
        unitType: 'DropShip',
      });
      const breakBehindFriendlyDs = adviseDestination(
        moverAtFlank,
        { q: 0, r: 0 },
        {
          grid,
          enemies: [enemyBehind],
          lancemates: [friendlyDropShip],
          optionalRules: [],
        },
      );
      expect(breakBehindFriendlyDs.losBreakBonus).toBeGreaterThan(0);
    });

    it('does not block for airborne, destroyed, or non-DropShip occupants, and clears stale grid occupantId', () => {
      const mover = makeUnit({ unitId: 'a1', position: { q: 0, r: 0 } });
      const flankHex = { q: 0, r: 1 };
      const enemyBehind = makeUnit({
        unitId: 'e-behind',
        position: { q: 2, r: 0 },
        unitType: 'BattleMech',
      });
      const flatGrid = makeFlatGrid();

      const nonBlockingCases: readonly IAIUnitState[] = [
        makeUnit({
          unitId: 'ds-airborne',
          position: { q: 1, r: 0 },
          unitType: 'DropShip',
          isAirborne: true,
        }),
        makeUnit({
          unitId: 'ds-destroyed',
          position: { q: 1, r: 0 },
          unitType: 'DropShip',
          destroyed: true,
        }),
        makeUnit({
          unitId: 'mech-blocker',
          position: { q: 1, r: 0 },
          unitType: 'BattleMech',
        }),
      ];

      for (const nonBlocker of nonBlockingCases) {
        const advice = adviseDestination(mover, flankHex, {
          grid: flatGrid,
          enemies: [enemyBehind],
          occupants: [nonBlocker],
          optionalRules: [],
        });
        // Enemy is already spotted from (0,0) since nonBlocker does not block LOS.
        expect(advice.scoutBonus).toBe(0);
      }

      // Stale grid occupantId at (1,0) while live DropShip moved to (-1,1):
      // its footprint fills (0,1) but not (1,0), so (0,0) -> (2,0) is CLEAR
      // (enemyEast already spotted), while (0,0) -> (0,2) is BLOCKED at (0,1)
      // (enemySouth unspotted). Before the seven-hex footprint the ship sat at
      // (0,1), whose footprint now also fills (1,0).
      const staleGrid = makeFlatGrid({
        '1,0': { occupantId: 'ds-moved' },
      });
      const movedDropShip = makeUnit({
        unitId: 'ds-moved',
        position: { q: -1, r: 1 },
        unitType: 'DropShip',
      });
      const enemyEast = makeUnit({
        unitId: 'e-east',
        position: { q: 2, r: 0 },
      });
      const enemySouth = makeUnit({
        unitId: 'e-south',
        position: { q: 0, r: 2 },
      });

      const advice = adviseDestination(
        mover,
        { q: 1, r: 1 },
        {
          grid: staleGrid,
          enemies: [enemyEast, enemySouth],
          occupants: [movedDropShip],
          optionalRules: [],
        },
      );
      // Only enemySouth flips from unspotted to spotted; enemyEast was already spotted despite stale (1,0) occupantId.
      expect(advice.scoutBonus).toBe(1);
      // Grid must never be mutated.
      expect(staleGrid.hexes.get('1,0')?.occupantId).toBe('ds-moved');
      expect(staleGrid.hexes.get('0,1')?.occupantId).toBeNull();
    });
  });

  // Pinned MegaMek 48fcb2f64: spotting uses LosEffects.calculateLOS(game,
  // spotter, entity), which skips only the spotter's and target's own ids in
  // each hex (LosEffects.java:714-719,1536-1541); a grounded DropShip fills
  // its centre and six neighbours (Dropship.java:581-589).
  describe('grounded DropShip seven-hex footprint and endpoint identity', () => {
    function makeWideFlatGrid(): IHexGrid {
      const hexes: IHex[] = [];
      for (let q = -10; q <= 6; q++) {
        for (let r = -2; r <= 3; r++) {
          hexes.push(makeHex(q, r));
        }
      }
      return makeGrid(hexes, 12);
    }
    // (-8,0) is 11 hexes from (3,0): outside the 10-hex sensor range.
    const outOfRange = { q: -8, r: 0 };

    it('treats an enemy DropShip seen across its own footprint as already spotted and as a spotter', () => {
      const grid = makeWideFlatGrid();
      const mover = makeUnit({ unitId: 'a1', position: { q: 0, r: 0 } });
      // (0,0) -> (3,0) crosses ds-enemy footprint hex (2,0).
      const dsEnemy = makeUnit({
        unitId: 'ds-enemy',
        position: { q: 3, r: 0 },
        unitType: 'DropShip',
      });

      // Already spotted from (0,0), so stepping adjacent scouts nothing.
      expect(
        adviseDestination(
          mover,
          { q: 2, r: 1 },
          {
            grid,
            enemies: [dsEnemy],
            optionalRules: [],
          },
        ).scoutBonus,
      ).toBe(0);
      // The ship spots the mover at (0,0) across its own footprint, so
      // leaving its sensor range breaks that line.
      expect(
        adviseDestination(mover, outOfRange, {
          grid,
          enemies: [dsEnemy],
          optionalRules: [],
        }).losBreakBonus,
      ).toBeGreaterThan(0);
    });

    it('lets a moving DropShip be spotted across its own footprint', () => {
      const grid = makeWideFlatGrid();
      // (3,0) -> (0,0) crosses the moving ship's footprint hex (1,0).
      const movingDs = makeUnit({
        unitId: 'ds-mover',
        position: { q: 0, r: 0 },
        unitType: 'DropShip',
      });
      const enemy = makeUnit({ unitId: 'e1', position: { q: 3, r: 0 } });

      expect(
        adviseDestination(movingDs, outOfRange, {
          grid,
          enemies: [enemy],
          optionalRules: [],
        }).losBreakBonus,
      ).toBeGreaterThan(0);
    });
  });

  describe('direct caller context forwarding (BotPlayerMovementDecision & BotPlayer)', () => {
    const eliteTier = resolveTierParameters('Elite');
    const eliteAdvanced = resolveAdvancedParameters(eliteTier);
    const eliteResource = resolveResourceParameters(eliteTier);
    const capability: IMovementCapability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      movementHeatProfile: 'mek',
    };

    it('forwards optionalRules and occupants through buildMoveScoreContext into vision context', () => {
      const grid = makeDiscriminatingWoodsGrid();
      const unit = makeUnit({ unitId: 'a1', position: { q: 0, r: 0 } });
      const enemy = makeUnit({ unitId: 'e1', position: { q: 4, r: 0 } });
      const dropShip = makeUnit({
        unitId: 'ds-1',
        position: { q: 1, r: 0 },
        unitType: 'DropShip',
      });

      const ctxFromMovementRules = buildMoveScoreContext({
        unit,
        allUnits: [unit, enemy],
        grid,
        capability,
        advanced: eliteAdvanced,
        resource: eliteResource,
        optionalRules: [],
        advancedContext: {
          movingUnitTeamId: 'player',
          ewState: EMPTY_EW_STATE,
          occupants: [dropShip],
        },
      });
      expect(ctxFromMovementRules?.vision?.optionalRules).toEqual([]);
      expect(ctxFromMovementRules?.vision?.occupants).toEqual([dropShip]);

      const ctxFromAdvancedRules = buildMoveScoreContext({
        unit,
        allUnits: [unit, enemy],
        grid,
        capability,
        advanced: eliteAdvanced,
        resource: eliteResource,
        advancedContext: {
          movingUnitTeamId: 'player',
          ewState: EMPTY_EW_STATE,
          optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'],
        },
      });
      expect(ctxFromAdvancedRules?.vision?.optionalRules).toEqual([
        'ADVANCED_COMBAT_TAC_OPS_LOS1',
      ]);

      const ctxOmitted = buildMoveScoreContext({
        unit,
        allUnits: [unit, enemy],
        grid,
        capability,
        advanced: eliteAdvanced,
        resource: eliteResource,
      });
      expect(ctxOmitted?.vision?.optionalRules).toBeUndefined();
      expect(ctxOmitted?.vision?.occupants).toBeUndefined();
    });

    it('threads movementContext.optionalRules through BotPlayer.playMovementPhase and preserves seeded parity when omitted', () => {
      // Two symmetric 1-hex destinations from (0,0) facing East? Place a unit at (0,0) with walkMP 2
      // on discriminating grid and verify BotPlayer.playMovementPhase is deterministic and threads optionalRules.
      const grid = makeDiscriminatingWoodsGrid();
      const unit = makeUnit({
        unitId: 'a1',
        position: { q: 0, r: 0 },
        facing: Facing.Southeast,
      });
      const enemy = makeUnit({ unitId: 'e1', position: { q: 4, r: 0 } });
      const eliteBehavior = {
        retreatThreshold: 0.3,
        retreatEdge: 'nearest' as const,
        safeHeatThreshold: 13,
        tier: 'Elite' as const,
      };

      const runOmitted1 = new BotPlayer(
        new SeededRandom(42),
        eliteBehavior,
      ).playMovementPhase(unit, grid, capability, [unit, enemy]);
      const runOmitted2 = new BotPlayer(
        new SeededRandom(42),
        eliteBehavior,
      ).playMovementPhase(unit, grid, capability, [unit, enemy]);
      expect(runOmitted1).toEqual(runOmitted2);

      // Explicit TAC_OPS_LOS1 matches omitted legacy diagram-LOS default on the discriminating grid.
      const runTacOps = new BotPlayer(
        new SeededRandom(42),
        eliteBehavior,
      ).playMovementPhase(
        unit,
        grid,
        capability,
        [unit, enemy],
        undefined,
        undefined,
        { optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'] },
      );
      expect(runTacOps).toEqual(runOmitted1);

      // Behavioral end-to-end proof through BotPlayer.playMovementPhase ->
      // buildMoveScoreContext -> MoveAI.scoreMove -> AIVisionAdvisor:
      // Two symmetric 2-hex destinations from elevated (0,0) facing East (3 MP):
      // - (1,1) via (0,1): d=3 to (4,0), clear LOS via (2,1)+(3,0) LightWoods.
      // - (2,-1) via (1,-1): d=2 to (4,0), clear raw terrain LOS via (3,-1)+(3,0),
      //   but blocked at footprint hex (3,-1) of the grounded DropShip at (4,-2)
      //   (off this restricted grid). Its footprint misses (2,0), (2,1), (3,0)
      //   and both destinations. Before the seven-hex footprint the ship sat at
      //   (3,-1), whose footprint now also fills (2,0) on (0,0) -> (4,0).
      // (1,0) is omitted from the grid so the bot cannot walk straight east while
      // calculateLOS treats absent (1,0) as clear elev 0 along (0,0)->(4,0).
      // - Under TW [] (enemy already spotted at (0,0)): (2,-1) wins on losBreakBonus (+120).
      // - Under TAC_OPS_LOS1 or omitted (enemy blocked at (0,0)): (1,1) wins on scoutBonus (+300).
      const tightBudget: IMovementCapability = {
        walkMP: 6,
        runMP: 6,
        jumpMP: 0,
        movementHeatProfile: 'mek',
      };
      const groundedDsAtNorth = makeUnit({
        unitId: 'ds-north',
        position: { q: 4, r: -2 },
        unitType: 'DropShip',
      });
      const restrictedGrid = makeGrid([
        makeHex(0, 0, TerrainType.Clear, 2),
        makeHex(0, 1, TerrainType.Clear, 1),
        makeHex(1, 1, TerrainType.Clear, 0),
        makeHex(1, -1, TerrainType.Clear, 1),
        makeHex(2, -1, TerrainType.Clear, 0),
        makeHex(2, 0, TerrainType.HeavyWoods, 0),
        makeHex(3, 0, TerrainType.LightWoods, 0),
        makeHex(4, 0, TerrainType.Clear, 0),
        makeHex(3, -1, TerrainType.Clear, 0),
        makeHex(2, 1, TerrainType.Clear, 0),
      ]);
      const eastFacingUnit = makeUnit({
        unitId: 'a1',
        position: { q: 0, r: 0 },
        facing: Facing.Southeast,
      });
      const advancedWithDs = {
        movingUnitTeamId: 'player',
        ewState: EMPTY_EW_STATE,
        occupants: [groundedDsAtNorth],
      };

      const twDecision = new BotPlayer(
        new SeededRandom(7),
        eliteBehavior,
      ).playMovementPhase(
        eastFacingUnit,
        restrictedGrid,
        tightBudget,
        [eastFacingUnit, enemy],
        undefined,
        advancedWithDs,
        { optionalRules: [] },
      );
      const tacOpsDecision = new BotPlayer(
        new SeededRandom(7),
        eliteBehavior,
      ).playMovementPhase(
        eastFacingUnit,
        restrictedGrid,
        tightBudget,
        [eastFacingUnit, enemy],
        undefined,
        advancedWithDs,
        { optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'] },
      );
      const omittedDecision = new BotPlayer(
        new SeededRandom(7),
        eliteBehavior,
      ).playMovementPhase(
        eastFacingUnit,
        restrictedGrid,
        tightBudget,
        [eastFacingUnit, enemy],
        undefined,
        advancedWithDs,
      );

      // Under TW [], (2,-1) wins on losBreakBonus behind the grounded DropShip;
      // under TAC_OPS_LOS1 and omitted, (1,1) wins on scoutBonus.
      expect(twDecision?.payload.to).toEqual({ q: 2, r: -1 });
      expect(tacOpsDecision?.payload.to).toEqual({ q: 1, r: 1 });
      expect(omittedDecision?.payload.to).toEqual({ q: 1, r: 1 });
    });
  });
});
