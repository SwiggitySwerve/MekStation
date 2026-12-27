/**
 * Phase 2 F3 regression suite: explicit LOS `optionalRules` (`ADVANCED_COMBAT_TAC_OPS_LOS1`
 * vs standard TW `[]` vs omitted legacy default) and occupied blockers for grounded
 * large units (DropShips) across authoritative visibility (`visibility.ts`),
 * engine attack visibility validation (`InteractiveSession.actions.attackValidation.ts`),
 * `filterEventForPlayer` / `FogOfWarVisibilityCache` (`fogOfWar.ts`).
 * The P2P fog-safe movement/attack translator cases are in play's
 * visibility.rulesParity.f3.intentTranslation.test.ts.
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

import type {
  IAttackInvalidPayload,
  IGameEvent,
  IHex,
  IHexGrid,
  IUnitGameState,
} from '@/types/gameplay';

import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import {
  filterEventForPlayer,
  FogOfWarVisibilityCache,
} from '@/lib/multiplayer/server/fogOfWar';
import {
  GameEventType,
  GamePhase,
  GameSide,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  createHeatGeneratedEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  buildVisibilityState,
  canPlayerSeeUnit,
  visibleUnitsForPlayer,
} from '@/utils/gameplay/visibility';

import {
  makeAeroCombatState,
  makeUnit as makeUnitState,
  makeWeaponPhaseState,
} from './lineOfSight.fixtures.test-helpers';
import {
  buildWeaponAttackSession,
  makeElevatedMidPathWoodsGrid,
  makeFlatLineGrid,
  makeGrid,
  makeHex,
  MEDIUM_LASER,
  OPPONENT_ID,
  PLAYER_ID,
  SIDE_OWNERS,
} from './visibility.rulesParity.f3.test-helpers';

function makeVisibilityState(
  units: readonly IUnitGameState[],
  options: {
    readonly grid?: IHexGrid;
    readonly optionalRules?: readonly string[];
  },
) {
  return buildVisibilityState(makeWeaponPhaseState('game-vis-f3', units), {
    ...options,
    sideOwners: SIDE_OWNERS,
  });
}

/** `p1` at q=0, a blocker at q=1 and `e-behind` at q=2, under TW LOS. */
function makeShipLineState(
  grid: IHexGrid,
  blockerId: string,
  blocker: Partial<IUnitGameState>,
  behind: Partial<IUnitGameState> = {},
) {
  return makeVisibilityState(
    [
      makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
      makeUnitState(blockerId, GameSide.Opponent, { q: 1, r: 0 }, blocker),
      makeUnitState('e-behind', GameSide.Opponent, { q: 2, r: 0 }, behind),
    ],
    { grid, optionalRules: [] },
  );
}

function heatFor(gameId: string, unitId: string): IGameEvent {
  return createHeatGeneratedEvent({
    gameId,
    sequence: 5,
    turn: 1,
    phase: GamePhase.Heat,
    unitId,
    amount: 3,
    source: 'weapons',
    newTotal: 3,
  });
}

describe('Phase 2 F3 authoritative visibility rules parity', () => {
  describe('explicit LOS optionalRules and omitted-vs-[] preservation', () => {
    it('distinguishes omitted optionalRules (legacy diagram LOS), [] (TW non-diagram LOS), and TAC_OPS_LOS1', () => {
      const grid = makeElevatedMidPathWoodsGrid();
      const units = [
        makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
        makeUnitState('e1', GameSide.Opponent, { q: 4, r: 0 }),
      ];

      const cases = [
        ['omitted', {}, false],
        ['empty', { optionalRules: [] }, true],
        [
          'full name',
          { optionalRules: ['ADVANCED_COMBAT_TAC_OPS_LOS1'] },
          false,
        ],
        ['short name', { optionalRules: ['tac_ops_los1'] }, false],
      ] as const;
      for (const [label, rules, visible] of cases) {
        const state = makeVisibilityState(units, { grid, ...rules });
        expect([label, canPlayerSeeUnit(PLAYER_ID, 'e1', state)]).toEqual([
          label,
          visible,
        ]);
      }
    });
  });

  describe('grounded DropShip occupied blockers in authoritative visibility', () => {
    it('blocks visibility behind a live grounded DropShip even when grid hexes have occupantId: null, while keeping the DropShip itself visible', () => {
      const grid = makeFlatLineGrid(3);
      const state = makeShipLineState(
        grid,
        'ds-1',
        { unitType: UnitType.DROPSHIP },
        { unitType: UnitType.BATTLEMECH },
      );

      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-1', state)).toBe(true);
      expect(canPlayerSeeUnit(PLAYER_ID, 'e-behind', state)).toBe(false);
      expect(visibleUnitsForPlayer(PLAYER_ID, state)).toEqual(['ds-1', 'p1']);
    });

    it('still blocks visibility when a grounded DropShip shares its intervening hex with a non-DropShip unit', () => {
      const grid = makeFlatLineGrid(3);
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
            combatState: makeAeroCombatState({
              altitude: 2,
              airborneState: 'airborne',
            }),
          },
        ],
        [
          'offMap aero DropShip',
          {
            unitType: UnitType.DROPSHIP,
            combatState: makeAeroCombatState({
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

      const groundedAeroState = makeShipLineState(flatGrid, 'ds-landed', {
        unitType: UnitType.DROPSHIP,
        combatState: makeAeroCombatState({
          altitude: 0,
          airborneState: 'grounded',
        }),
      });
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
    // (3,0) is the ship; (5,0) sits behind its footprint.
    const footprintRoster = () => [
      makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
      makeUnitState('ds-t', GameSide.Opponent, { q: 3, r: 0 }, dropShip),
      makeUnitState('e-behind', GameSide.Opponent, { q: 5, r: 0 }),
    ];

    it('never lets the observed DropShip hide behind its own footprint, but hides units behind that footprint', () => {
      // (0,0) -> (3,0) crosses (1,0) and (2,0); (2,0) is a ds-t footprint hex.
      const state = makeVisibilityState(footprintRoster(), {
        grid: makeFlatRectGrid(6),
        optionalRules: [],
      });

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
      const targetAt = (q: number) =>
        makeVisibilityState(
          [
            makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
            makeUnitState('ds-t', GameSide.Opponent, { q, r: 0 }, dropShip),
          ],
          { grid: makeFlatRectGrid(12), optionalRules: [] },
        );
      const atRange = targetAt(10);
      const pastRange = targetAt(11);

      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-t', atRange)).toBe(true);
      expect(visibleUnitsForPlayer(PLAYER_ID, atRange)).toEqual(['ds-t', 'p1']);
      expect(canPlayerSeeUnit(PLAYER_ID, 'ds-t', pastRange)).toBe(false);
      expect(visibleUnitsForPlayer(PLAYER_ID, pastRange)).toEqual(['p1']);
    });

    it('delivers a fogged event about a DropShip across its own footprint and withholds one behind it', () => {
      const state = makeVisibilityState(footprintRoster(), {
        grid: makeFlatRectGrid(6),
      });
      const options = {
        config: { fogOfWar: true, optionalRules: [] as const },
        cache: new FogOfWarVisibilityCache(),
      };

      const dsEvent = heatFor(state.gameId, 'ds-t');
      expect(filterEventForPlayer(dsEvent, PLAYER_ID, state, options)).toBe(
        dsEvent,
      );
      expect(
        filterEventForPlayer(
          heatFor(state.gameId, 'e-behind'),
          PLAYER_ID,
          state,
          options,
        ),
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

  describe('fogOfWar filterEventForPlayer', () => {
    it('applies config.optionalRules without poisoning FogOfWarVisibilityCache and blocks behind grounded DropShips', () => {
      const grid = makeElevatedMidPathWoodsGrid();
      const baseState = makeVisibilityState(
        [
          makeUnitState('p1', GameSide.Player, { q: 0, r: 0 }),
          makeUnitState('e1', GameSide.Opponent, { q: 4, r: 0 }),
        ],
        { grid },
      );
      const heatEvent = heatFor(baseState.gameId, 'e1');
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

      // Preserves exact state reference to custom canSeeUnit when config.optionalRules is omitted
      const spyCanSee = jest.fn(() => true);
      filterEventForPlayer(heatEvent, PLAYER_ID, baseState, {
        fogOfWar: true,
        canSeeUnit: spyCanSee,
      });
      expect(spyCanSee).toHaveBeenCalledWith(PLAYER_ID, 'e1', baseState);

      // Grounded DropShip withholds observer-visible event
      const dsState = makeShipLineState(makeFlatLineGrid(3), 'ds-1', {
        unitType: UnitType.DROPSHIP,
      });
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
  });
});
