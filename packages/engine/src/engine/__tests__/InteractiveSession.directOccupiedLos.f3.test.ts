/**
 * F3 item 6 regression suite: acting unit's direct LOS, indirect spotter LOS,
 * and PLAYTEST_3 C3 spotter LOS through grounded DropShip occupied hexes across
 * cached projections (`deriveSharedCombatRangeHexes`, `deriveValidWeaponTargetIds`),
 * target previews (`deriveCombatRangeHexes`, `classifyLOS`), committed projections
 * (`deriveCommittedAttackProjection`), and authoritative attack validation /
 * declaration (`declareInteractiveSessionAttackGroup`, `noLineOfSightInvalidSession`,
 * `indirectInterveningTerrainEffects`, `attackPreResolutionForInteractiveAttack`).
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/LosEffects.java:1490,1536-1548,1578-1587,2050-2060`
 *   (grounded DropShips block intervening LOS as 10-level tall buildings;
 *   endpoint hexes ignored; airborne/spaceborne/destroyed excluded)
 * - `megamek/src/megamek/common/LosEffects.java:922-923,1233-1460`
 *   (divided 30° LOS bearing uses defender-favorable path)
 * - `megamek/src/megamek/common/actions/compute/ComputeToHit.java:374,414,458,1013`,
 *   `megamek/src/megamek/common/actions/WeaponAttackAction.java:529-531`,
 *   `megamek/src/megamek/common/compute/Compute.java:1181`
 *   (direct attack LOS and indirect spotter LOS delegate to `LosEffects.calculateLOS`)
 * - `megamek/src/megamek/common/compute/ComputeC3Spotter.java:99,113-118`,
 *   `megamek/src/megamek/common/rules/totalwarfare/TWRulesC3.java:91`,
 *   `megamek/src/megamek/common/rules/core/CoreRulesC3.java:101`
 *   (PLAYTEST_3 requires C3 spotter LOS to target)
 */

import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IAttackInvalidPayload,
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';

import { unitStateToToken } from '@/lib/gameplay/unitStateToToken';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  RangeBracket,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import {
  resolveCombatLineOfSightContext,
  resolveSessionCombatLineOfSightContext,
} from '@/utils/gameplay/combatProjection.los';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection.rangeHex';
import { deriveSharedCombatRangeHexes } from '@/utils/gameplay/combatProjection.shared';
import { combatStateForProjection } from '@/utils/gameplay/combatProjection.state';
import { deriveValidWeaponTargetIds } from '@/utils/gameplay/combatTargetIds';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createUnitDestroyedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { SAMPLE_GROUNDED_DROPSHIP } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { coordToKey, hexEquals } from '@/utils/gameplay/hexMath';
import { calculateLOS } from '@/utils/gameplay/lineOfSight';
import { auditRangedAttackCalculation } from '@/utils/gameplay/toHit/calculationAudit';
import {
  buildSessionVisibilityState,
  canPlayerSeeUnit,
} from '@/utils/gameplay/visibility';
import {
  buildWeaponAttacks,
  inferWeaponCategory,
} from '@/utils/gameplay/weaponAttackBuilder';
import { classifyLOS } from '@/utils/overlays/losClassifier';

import type { IApplyAttackInput } from '../InteractiveSession.actions.attackTypes';

import { declareInteractiveSessionAttackGroup } from '../InteractiveSession.actions.attack';
import {
  attackPreResolutionForInteractiveAttack,
  deriveCommittedAttackProjection,
  indirectInterveningTerrainEffects,
} from '../InteractiveSession.actions.attackProjection';

jest.mock('@/utils/gameplay/combatProjection.rangeHex', () => {
  const actual = jest.requireActual(
    '@/utils/gameplay/combatProjection.rangeHex',
  );
  return {
    ...actual,
    deriveCombatRangeHexes: jest.fn(actual.deriveCombatRangeHexes),
  };
});

const coreProjectionSpy = deriveCombatRangeHexes as jest.MockedFunction<
  typeof deriveCombatRangeHexes
>;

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
  occupantId: string | null = null,
): IHex {
  return { coord: { q, r }, occupantId, terrain, elevation };
}

function makeGrid(overrides: readonly IHex[] = [], radius = 7): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -radius; q <= radius; q += 1) {
    for (let r = -radius; r <= radius; r += 1) {
      if (Math.abs(q + r) <= radius) {
        hexes.set(`${q},${r}`, makeHex(q, r));
      }
    }
  }
  for (const hex of overrides) {
    hexes.set(coordToKey(hex.coord), hex);
  }
  return { config: { radius }, hexes };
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

interface IPlacedUnitSpec extends Pick<
  IGameUnit,
  'motionType' | 'aerospaceInit'
> {
  readonly id: string;
  readonly name?: string;
  readonly side: GameSide;
  readonly unitType?: UnitType;
  readonly position: IHexCoordinate;
  readonly facing?: Facing;
  readonly movementType?: MovementType;
  readonly c3Equipment?: IGameUnit['c3Equipment'];
  readonly stateOverrides?: Partial<IUnitGameState>;
}

function buildWeaponAttackSession(options: {
  readonly fogOfWar?: boolean;
  readonly optionalRules: readonly string[];
  readonly units: readonly IPlacedUnitSpec[];
}): IGameSession {
  const roster: IGameUnit[] = options.units.map((spec) => ({
    id: spec.id,
    name: spec.name ?? spec.id,
    side: spec.side,
    unitRef: `${spec.id}-ref`,
    pilotRef: `pilot-${spec.id}`,
    gunnery: 4,
    piloting: 5,
    unitType: spec.unitType ?? UnitType.BATTLEMECH,
    motionType: spec.motionType,
    aerospaceInit: spec.aerospaceInit,
    ...(spec.c3Equipment !== undefined
      ? { c3Equipment: spec.c3Equipment }
      : {}),
  }));

  let session = createGameSession(
    {
      mapRadius: 7,
      turnLimit: 10,
      victoryConditions: ['elimination'],
      fogOfWar: options.fogOfWar ?? false,
      optionalRules: options.optionalRules,
    },
    roster,
    {
      id: 'session-direct-occupied-los',
      sideOwners: {
        [GameSide.Player]: PLAYER_ID,
        [GameSide.Opponent]: OPPONENT_ID,
      },
    },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 4);
  session = advancePhase(session);
  expect(session.currentState.phase).toBe(GamePhase.Movement);

  for (const spec of options.units) {
    const current = session.currentState.units[spec.id]!;
    session = appendEvent(
      session,
      createMovementDeclaredEvent({
        gameId: session.id,
        sequence: session.events.length,
        turn: session.currentState.turn,
        unitId: spec.id,
        from: current.position,
        to: spec.position,
        facing: spec.facing ?? Facing.Southeast,
        movementType: spec.movementType ?? MovementType.Stationary,
        mpUsed: spec.movementType === MovementType.Walk ? 1 : 0,
        heatGenerated: 0,
      }),
    );
    session = appendEvent(
      session,
      createMovementLockedEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        spec.id,
      ),
    );
  }

  session = advancePhase(session);
  expect(session.currentState.phase).toBe(GamePhase.WeaponAttack);

  const hasStateOverrides = options.units.some(
    (spec) => spec.stateOverrides !== undefined,
  );
  if (!hasStateOverrides) return session;

  const units = { ...session.currentState.units };
  for (const spec of options.units) {
    if (spec.stateOverrides) {
      units[spec.id] = { ...units[spec.id]!, ...spec.stateOverrides };
    }
  }
  return {
    ...session,
    currentState: {
      ...session.currentState,
      units,
    },
  };
}

function buildTokens(
  session: IGameSession,
  attackerId: string,
  targetId?: string,
) {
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
        isSelected: unitId === attackerId,
        isValidTarget: unitId === targetId,
        isActiveTarget: unitId === targetId,
      },
    );
  });
}

function newEvents(before: IGameSession, after: IGameSession) {
  return after.events.slice(before.events.length);
}

describe('F3 item 6: direct & spotter LOS through grounded DropShip occupied hexes', () => {
  it('blocks direct fire across a grounded DropShip even when a flank scout sees the target under fog-of-war, with full parity across cache, preview, target IDs, and validation', () => {
    // Dropship.java:581-589 and Compute.java:2003-2017. Keep both units
    // outside the footprint. Its nearest hex (1,0) blocks the line.
    const grid = makeGrid();
    const shipCenter = { q: 2, r: 0 };
    const victim = { q: 4, r: 0 };
    const session = buildWeaponAttackSession({
      fogOfWar: true,
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 's1',
          side: GameSide.Player,
          position: { q: 4, r: -1 },
          facing: Facing.South,
        },
        {
          id: 'ds-1',
          side: GameSide.Opponent,
          ...SAMPLE_GROUNDED_DROPSHIP,
          position: shipCenter,
          facing: Facing.North,
        },
        {
          id: 't1',
          side: GameSide.Opponent,
          position: victim,
          facing: Facing.Northwest,
        },
      ],
    });

    // Flank scout s1 gives the player side visibility on t1 despite ds-1 blocking a1.
    expect(
      canPlayerSeeUnit(
        PLAYER_ID,
        't1',
        buildSessionVisibilityState(session, grid),
      ),
    ).toBe(true);

    const tokens = buildTokens(session, 'a1', 't1');
    const attacker = tokens.find((t) => t.unitId === 'a1')!;
    const hexes = Array.from(grid.hexes.values(), (hex) => hex.coord);
    const weapons = [weaponToStatus(MEDIUM_LASER)];
    const combatState = combatStateForProjection(session.currentState);

    const previewHex = deriveCombatRangeHexes({
      attacker,
      targetUnitId: 't1',
      hexes,
      grid,
      tokens,
      weapons,
      combatState,
      optionalRules: session.config.optionalRules,
    }).find((hex) => hexEquals(hex.hex, victim));

    const cachedHex = deriveSharedCombatRangeHexes({
      attacker,
      targetUnitId: 't1',
      hexes,
      grid,
      tokens,
      weapons,
      combatState,
      optionalRules: session.config.optionalRules,
    }).find((hex) => hexEquals(hex.hex, victim));

    const validTargets = deriveValidWeaponTargetIds({
      currentState: session.currentState,
      selectedUnitId: 'a1',
      tokens,
      mapRadius: 7,
      grid,
      unitWeapons: { a1: weapons },
      optionalRules: session.config.optionalRules,
    });

    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['a1', [MEDIUM_LASER]],
    ]);
    const attackInput: IApplyAttackInput = {
      session,
      weaponsByUnit,
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: [MEDIUM_LASER.id],
      grid,
      targetHex: victim,
    };
    const committedHex = deriveCommittedAttackProjection({
      input: attackInput,
      weaponAttacks: buildWeaponAttacks(
        [MEDIUM_LASER.id],
        [MEDIUM_LASER],
        'a1',
      ),
      targetHex: victim,
    });
    const afterAttack = declareInteractiveSessionAttackGroup(attackInput);
    const invalidEvent = newEvents(session, afterAttack).find(
      (event) => event.type === GameEventType.AttackInvalid,
    );
    const invalidPayload = invalidEvent?.payload as
      | IAttackInvalidPayload
      | undefined;

    for (const projected of [previewHex, cachedHex, committedHex]) {
      expect(projected).toBeDefined();
      expect(projected?.losState).toBe('blocked');
      expect(projected?.attackable).toBe(false);
      expect(projected?.validTargetUnitIds).toEqual([]);
      expect(projected?.attackInvalidReason).toBe('NoLineOfSight');
      expect(projected?.attackInvalidDetails).toBe(
        'Line of sight blocked at (1, 0)',
      );
      expect(projected?.lineOfSightBlocker).toEqual({
        hex: { q: 1, r: 0 },
        kind: 'unknown',
        terrain: undefined,
        reason: 'Line of sight blocked at (1, 0)',
      });
    }

    // Target t1 is blocked; the DropShip itself at (2,0) remains a valid target (LosEffects.java:1490,1539-1541).
    expect(validTargets).not.toContain('t1');
    expect(validTargets).toContain('ds-1');

    // Validation must reject with NoLineOfSight (NOT TargetNotVisible, because flank scout sees t1).
    expect(
      newEvents(session, afterAttack).some(
        (event) => event.type === GameEventType.AttackDeclared,
      ),
    ).toBe(false);
    expect(invalidPayload?.reason).toBe('NoLineOfSight');
    expect(invalidPayload?.details).toBe('Line of sight blocked at (1, 0)');

    // Firing directly at the grounded DropShip itself is allowed.
    const attackDropShip = declareInteractiveSessionAttackGroup({
      ...attackInput,
      targetId: 'ds-1',
      targetHex: shipCenter,
    });
    expect(
      newEvents(session, attackDropShip).some(
        (event) => event.type === GameEventType.AttackDeclared,
      ),
    ).toBe(true);
  });

  it('switches an LRM attack blocked by a grounded DropShip to indirect fire via a clear flank scout across cache, preview, and AttackDeclared', () => {
    const grid = makeGrid();
    const session = buildWeaponAttackSession({
      fogOfWar: true,
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 's1',
          side: GameSide.Player,
          position: { q: 2, r: -1 },
          facing: Facing.South,
        },
        {
          id: 'ds-1',
          side: GameSide.Opponent,
          unitType: UnitType.DROPSHIP,
          position: { q: 1, r: 0 },
          facing: Facing.North,
        },
        {
          id: 't1',
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
          facing: Facing.Northwest,
        },
      ],
    });

    const tokens = buildTokens(session, 'a1', 't1');
    const attacker = tokens.find((t) => t.unitId === 'a1')!;
    const hexes = Array.from(grid.hexes.values(), (hex) => hex.coord);
    const weapons = [weaponToStatus(LRM_10)];
    const combatState = combatStateForProjection(session.currentState);

    const previewHex = deriveCombatRangeHexes({
      attacker,
      targetUnitId: 't1',
      hexes,
      grid,
      tokens,
      weapons,
      combatState,
      optionalRules: session.config.optionalRules,
    }).find((hex) => hexEquals(hex.hex, { q: 2, r: 0 }));
    const cachedHex = deriveSharedCombatRangeHexes({
      attacker,
      targetUnitId: 't1',
      hexes,
      grid,
      tokens,
      weapons,
      combatState,
      optionalRules: session.config.optionalRules,
    }).find((hex) => hexEquals(hex.hex, { q: 2, r: 0 }));

    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['a1', [LRM_10]],
    ]);
    const attackInput: IApplyAttackInput = {
      session,
      weaponsByUnit,
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: [LRM_10.id],
      grid,
      targetHex: { q: 2, r: 0 },
    };
    const committedHex = deriveCommittedAttackProjection({
      input: attackInput,
      weaponAttacks: buildWeaponAttacks([LRM_10.id], [LRM_10], 'a1'),
      targetHex: { q: 2, r: 0 },
    });

    for (const projected of [previewHex, cachedHex, committedHex]) {
      expect(projected?.losState).toBe('blocked');
      expect(projected?.indirectFireAvailable).toBe(true);
      expect(projected?.indirectFireSpotterId).toBe('s1');
      expect(projected?.indirectFireBasis).toBe('los');
      expect(projected?.indirectFireToHitPenalty).toBe(1);
      expect(projected?.attackable).toBe(true);
      expect(projected?.toHitNumber).toBe(5);
    }

    const afterAttack = declareInteractiveSessionAttackGroup(attackInput);
    const appended = newEvents(session, afterAttack);
    const declared = appended.find(
      (event) => event.type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload | undefined;
    const spotterSelected = appended.find(
      (event) => event.type === GameEventType.IndirectFireSpotterSelected,
    );

    expect(declared).toBeDefined();
    expect(declared?.toHitNumber).toBe(5);
    expect(declared?.modifiers).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ name: 'Indirect fire', value: 1 }),
      ]),
    );
    expect(spotterSelected).toBeDefined();
    expect(
      (spotterSelected?.payload as { spotterId?: string } | undefined)
        ?.spotterId,
    ).toBe('s1');
    expect(
      auditRangedAttackCalculation({
        projection: committedHex,
        declared: declared!,
      }).summary.findings,
    ).toBe(0);
  });

  it('blocks indirect spotters whose sightline crosses a grounded DropShip and falls back to an unblocked spotter consistently', () => {
    // Attacker (0,0) blocked by elev-4 hill at (1,0) from target (4,0).
    // Stationary spotter s-blocked at (0,2) looks through (2,1) where grounded ds-2 sits.
    const grid = makeGrid([makeHex(1, 0, TerrainType.Clear, 4)]);
    const blockedOnlySession = buildWeaponAttackSession({
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 's-blocked',
          side: GameSide.Player,
          position: { q: 0, r: 2 },
          facing: Facing.Northeast,
        },
        {
          id: 'ds-2',
          side: GameSide.Opponent,
          unitType: UnitType.DROPSHIP,
          position: { q: 2, r: 1 },
          facing: Facing.North,
        },
        {
          id: 't1',
          side: GameSide.Opponent,
          position: { q: 4, r: 0 },
          facing: Facing.Northwest,
        },
      ],
    });

    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['a1', [LRM_10]],
    ]);
    const blockedInput: IApplyAttackInput = {
      session: blockedOnlySession,
      weaponsByUnit,
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: [LRM_10.id],
      grid,
      targetHex: { q: 4, r: 0 },
    };
    const blockedProjection = deriveCommittedAttackProjection({
      input: blockedInput,
      weaponAttacks: buildWeaponAttacks([LRM_10.id], [LRM_10], 'a1'),
      targetHex: { q: 4, r: 0 },
    });
    expect(blockedProjection?.losState).toBe('blocked');
    expect(blockedProjection?.indirectFireAvailable).toBeUndefined();
    expect(blockedProjection?.attackable).toBe(false);
    expect(blockedProjection?.attackInvalidReason).toBe('NoLineOfSight');

    // Fallback prepareAttackContext path (committedAttackProjection === undefined) also rejects blocked spotter.
    const fallbackPreRes = attackPreResolutionForInteractiveAttack({
      input: blockedInput,
      committedAttackProjection: undefined,
      usableWeaponAttacks: buildWeaponAttacks([LRM_10.id], [LRM_10], 'a1'),
    });
    expect(fallbackPreRes).toEqual({ kind: 'direct' });

    const rejected = declareInteractiveSessionAttackGroup(blockedInput);
    const invalidPayload = newEvents(blockedOnlySession, rejected).find(
      (event) => event.type === GameEventType.AttackInvalid,
    )?.payload as IAttackInvalidPayload | undefined;
    expect(invalidPayload?.reason).toBe('NoLineOfSight');

    // Adding a walked flank spotter s-clear at (4,-2) elects s-clear (+2 indirect penalty) across preview and commit.
    const fallbackSpotterSession = buildWeaponAttackSession({
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 's-blocked',
          side: GameSide.Player,
          position: { q: 0, r: 2 },
          facing: Facing.Northeast,
        },
        {
          id: 's-clear',
          side: GameSide.Player,
          position: { q: 4, r: -2 },
          facing: Facing.South,
          movementType: MovementType.Walk,
        },
        {
          id: 'ds-2',
          side: GameSide.Opponent,
          unitType: UnitType.DROPSHIP,
          position: { q: 2, r: 1 },
          facing: Facing.North,
        },
        {
          id: 't1',
          side: GameSide.Opponent,
          position: { q: 4, r: 0 },
          facing: Facing.Northwest,
        },
      ],
    });
    const fallbackInput: IApplyAttackInput = {
      session: fallbackSpotterSession,
      weaponsByUnit,
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: [LRM_10.id],
      grid,
      targetHex: { q: 4, r: 0 },
    };
    const fallbackProjection = deriveCommittedAttackProjection({
      input: fallbackInput,
      weaponAttacks: buildWeaponAttacks([LRM_10.id], [LRM_10], 'a1'),
      targetHex: { q: 4, r: 0 },
    });
    expect(fallbackProjection?.indirectFireAvailable).toBe(true);
    expect(fallbackProjection?.indirectFireSpotterId).toBe('s-clear');
    expect(fallbackProjection?.indirectFireToHitPenalty).toBe(2);
    expect(fallbackProjection?.toHitNumber).toBe(6);

    const declaredSession = declareInteractiveSessionAttackGroup(fallbackInput);
    const appended = newEvents(fallbackSpotterSession, declaredSession);
    const declared = appended.find(
      (event) => event.type === GameEventType.AttackDeclared,
    )?.payload as IAttackDeclaredPayload | undefined;
    const spotterEvent = appended.find(
      (event) => event.type === GameEventType.IndirectFireSpotterSelected,
    );
    expect(declared?.toHitNumber).toBe(6);
    expect(
      (spotterEvent?.payload as { spotterId?: string } | undefined)?.spotterId,
    ).toBe('s-clear');
    // Verify indirectInterveningTerrainEffects also uses occupied LOS context
    // (spotter blocked by grounded DropShip has no clear sightline past it,
    // while clear flank spotter s-clear picks up intervening LightWoods).
    const woodsGrid = makeGrid([
      makeHex(1, 0, TerrainType.Clear, 4),
      makeHex(3, 0, TerrainType.LightWoods, 0),
    ]);
    const woodsSession = buildWeaponAttackSession({
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 's-clear',
          side: GameSide.Player,
          position: { q: 2, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 'ds-off-line',
          side: GameSide.Opponent,
          unitType: UnitType.DROPSHIP,
          position: { q: 2, r: 2 },
          facing: Facing.North,
        },
        {
          id: 't1',
          side: GameSide.Opponent,
          position: { q: 4, r: 0 },
          facing: Facing.Northwest,
        },
      ],
    });
    const effects = indirectInterveningTerrainEffects({
      session: woodsSession,
      grid: woodsGrid,
      targetHex: { q: 4, r: 0 },
      indirectFireResolution: {
        permitted: true,
        isIndirect: true,
        spotterId: 's-clear',
        basis: 'los',
        toHitPenalty: 1,
      },
    });
    expect(effects).toEqual([
      expect.objectContaining({
        coord: { q: 3, r: 0 },
        terrain: TerrainType.LightWoods,
        modifier: 1,
      }),
    ]);

    expect(
      auditRangedAttackCalculation({
        projection: fallbackProjection,
        declared: declared!,
      }).summary.findings,
    ).toBe(0);
  });

  it('enforces grounded DropShip blockers on PLAYTEST_3 C3 spotter LOS across preview, cache, and AttackDeclared', () => {
    // Attacker (0,0) -> Target (6,0): distance 6 (Medium +2), clear LOS.
    // C3 master s1 at (3,3) -> Target (6,0): distance 3 (Short +0), grounded ds-1 at (5,2) covers (4,2) and (5,1).
    const grid = makeGrid();
    const buildC3 = (optionalRules: readonly string[]) =>
      buildWeaponAttackSession({
        optionalRules,
        units: [
          {
            id: 'a1',
            side: GameSide.Player,
            position: { q: 0, r: 0 },
            facing: Facing.Southeast,
            c3Equipment: [{ role: 'slave', sourceEquipmentId: 'ISC3S' }],
          },
          {
            id: 's1',
            side: GameSide.Player,
            position: { q: 3, r: 3 },
            facing: Facing.Northeast,
            c3Equipment: [{ role: 'master', sourceEquipmentId: 'ISC3M' }],
          },
          {
            id: 'ds-1',
            side: GameSide.Opponent,
            unitType: UnitType.DROPSHIP,
            position: { q: 5, r: 2 },
            facing: Facing.North,
          },
          {
            id: 't1',
            side: GameSide.Opponent,
            position: { q: 6, r: 0 },
            facing: Facing.Northwest,
          },
        ],
      });

    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['a1', [MEDIUM_LASER]],
    ]);

    // TW default ([]): C3 spotter does not require LOS -> Short (+0), TN 4
    const twSession = buildC3([]);
    const twInput: IApplyAttackInput = {
      session: twSession,
      weaponsByUnit,
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: [MEDIUM_LASER.id],
      grid,
      targetHex: { q: 6, r: 0 },
    };
    const twProjection = deriveCommittedAttackProjection({
      input: twInput,
      weaponAttacks: buildWeaponAttacks(
        [MEDIUM_LASER.id],
        [MEDIUM_LASER],
        'a1',
      ),
      targetHex: { q: 6, r: 0 },
    });
    const twDeclared = newEvents(
      twSession,
      declareInteractiveSessionAttackGroup(twInput),
    ).find((e) => e.type === GameEventType.AttackDeclared)?.payload as
      | IAttackDeclaredPayload
      | undefined;
    expect(twProjection?.c3BenefitApplied).toBe(true);
    expect(twProjection?.rangeBracket).toBe(RangeBracket.Short);
    expect(twProjection?.toHitNumber).toBe(4);
    expect(twDeclared?.toHitNumber).toBe(4);

    // PLAYTEST_3: C3 spotter blocked by grounded DropShip at (5,2) -> Medium (+2), TN 6
    const pt3Session = buildC3(['playtest_3']);
    const pt3Input: IApplyAttackInput = {
      session: pt3Session,
      weaponsByUnit,
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: [MEDIUM_LASER.id],
      grid,
      targetHex: { q: 6, r: 0 },
    };
    const pt3Projection = deriveCommittedAttackProjection({
      input: pt3Input,
      weaponAttacks: buildWeaponAttacks(
        [MEDIUM_LASER.id],
        [MEDIUM_LASER],
        'a1',
      ),
      targetHex: { q: 6, r: 0 },
    });
    const pt3Tokens = buildTokens(pt3Session, 'a1', 't1');
    const pt3Cached = deriveSharedCombatRangeHexes({
      attacker: pt3Tokens.find((t) => t.unitId === 'a1')!,
      targetUnitId: 't1',
      hexes: [{ q: 6, r: 0 }],
      grid,
      tokens: pt3Tokens,
      weapons: [weaponToStatus(MEDIUM_LASER)],
      combatState: combatStateForProjection(pt3Session.currentState),
      optionalRules: pt3Session.config.optionalRules,
    })[0];
    const pt3Declared = newEvents(
      pt3Session,
      declareInteractiveSessionAttackGroup(pt3Input),
    ).find((e) => e.type === GameEventType.AttackDeclared)?.payload as
      | IAttackDeclaredPayload
      | undefined;

    expect(pt3Projection?.c3BenefitApplied).not.toBe(true);
    expect(pt3Projection?.rangeBracket).toBe(RangeBracket.Medium);
    expect(pt3Projection?.toHitNumber).toBe(6);
    expect(pt3Cached?.c3BenefitApplied).not.toBe(true);
    expect(pt3Cached?.toHitNumber).toBe(6);
    expect(pt3Declared?.range).toBe(RangeBracket.Medium);
    expect(pt3Declared?.toHitNumber).toBe(6);
    expect(
      auditRangedAttackCalculation({
        projection: pt3Projection,
        declared: pt3Declared!,
      }).summary.findings,
    ).toBe(0);
  });

  it('honors pinned MegaMek occupied line rules: endpoints, co-located units, elevation overlook, divided 30° bearing, non-blocking states, stale occupantId, and roster-only unitType', () => {
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['a1', [MEDIUM_LASER]],
    ]);
    const checkDirect = (
      session: IGameSession,
      grid: IHexGrid,
      targetId = 't1',
      targetHex?: IHexCoordinate,
    ) => {
      const resolvedTargetHex =
        targetHex ?? session.currentState.units[targetId]!.position;
      const input: IApplyAttackInput = {
        session,
        weaponsByUnit,
        attackerId: 'a1',
        targetId,
        weaponIds: [MEDIUM_LASER.id],
        grid,
        targetHex: resolvedTargetHex,
      };
      const projected = deriveCommittedAttackProjection({
        input,
        weaponAttacks: buildWeaponAttacks(
          [MEDIUM_LASER.id],
          [MEDIUM_LASER],
          'a1',
        ),
        targetHex: resolvedTargetHex,
      });
      const after = declareInteractiveSessionAttackGroup(input);
      const declared = newEvents(session, after).some(
        (e) => e.type === GameEventType.AttackDeclared,
      );
      return { projected, declared };
    };
    const checkProjectionAndLos = (
      session: IGameSession,
      grid: IHexGrid,
      targetId = 't1',
    ) => {
      const targetHex = session.currentState.units[targetId]!.position;
      const input: IApplyAttackInput = {
        session,
        weaponsByUnit,
        attackerId: 'a1',
        targetId,
        weaponIds: [MEDIUM_LASER.id],
        grid,
        targetHex,
      };
      const projected = deriveCommittedAttackProjection({
        input,
        weaponAttacks: buildWeaponAttacks(
          [MEDIUM_LASER.id],
          [MEDIUM_LASER],
          'a1',
        ),
        targetHex,
      });
      const losCtx = resolveSessionCombatLineOfSightContext(session, grid);
      const directLos = calculateLOS(
        session.currentState.units.a1!.position,
        targetHex,
        losCtx.grid,
        undefined,
        undefined,
        losCtx.losOptions,
      );
      return { projected, directLos };
    };

    const flatGrid = makeGrid();

    // 1. Firing FROM a grounded DropShip at (0,0) -> (2,0) is NOT self-blocked (LosEffects.java:1490,1539-1541).
    const fromDropShip = checkDirect(
      buildWeaponAttackSession({
        optionalRules: [],
        units: [
          {
            id: 'a1',
            side: GameSide.Player,
            unitType: UnitType.DROPSHIP,
            position: { q: 0, r: 0 },
            facing: Facing.Southeast,
          },
          {
            id: 't1',
            side: GameSide.Opponent,
            position: { q: 2, r: 0 },
            facing: Facing.Northwest,
          },
        ],
      }),
      flatGrid,
    );
    expect(fromDropShip.projected?.losState).toBe('clear');
    expect(fromDropShip.declared).toBe(true);

    // 2. Only the ship itself gets the endpoint exemption. Its footprint at
    // (1,0) still blocks a different unit at (2,0) (LosEffects.java:1538-1541).
    const sharedTargetHex = buildWeaponAttackSession({
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 'ds-1',
          side: GameSide.Opponent,
          ...SAMPLE_GROUNDED_DROPSHIP,
          position: { q: 2, r: 0 },
          facing: Facing.North,
        },
        {
          id: 't1',
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
          facing: Facing.Northwest,
        },
      ],
    });
    const otherTarget = checkDirect(sharedTargetHex, flatGrid);
    expect(otherTarget.projected?.losState).toBe('blocked');
    expect(otherTarget.declared).toBe(false);
    const shipTarget = checkDirect(sharedTargetHex, flatGrid, 'ds-1');
    expect(shipTarget.projected?.losState).toBe('clear');
    expect(shipTarget.declared).toBe(true);

    // 3. Non-DropShip co-located with a grounded DropShip on an INTERVENING hex (1,0) STILL blocks.
    const coLocatedIntervening = checkDirect(
      buildWeaponAttackSession({
        optionalRules: [],
        units: [
          {
            id: 'a1',
            side: GameSide.Player,
            position: { q: 0, r: 0 },
            facing: Facing.Southeast,
          },
          {
            id: 'ds-1',
            side: GameSide.Opponent,
            unitType: UnitType.DROPSHIP,
            position: { q: 1, r: 0 },
            facing: Facing.North,
          },
          {
            id: 'e-escort',
            side: GameSide.Opponent,
            unitType: UnitType.BATTLEMECH,
            position: { q: 1, r: 0 },
            facing: Facing.North,
          },
          {
            id: 't1',
            side: GameSide.Opponent,
            position: { q: 2, r: 0 },
            facing: Facing.Northwest,
          },
        ],
      }),
      flatGrid,
    );
    expect(coLocatedIntervening.projected?.losState).toBe('blocked');
    expect(coLocatedIntervening.declared).toBe(false);

    // 4. High overlook (elev 11 -> elev 11 over elev-0 DropShip, height 10 <= 12) sees over (LosEffects.java:1536-1548,1578-1585).
    const overlookGrid = makeGrid([
      makeHex(0, 0, TerrainType.Clear, 11),
      makeHex(1, 0, TerrainType.Clear, 0),
      makeHex(2, 0, TerrainType.Clear, 11),
    ]);
    const overlook = checkDirect(
      buildWeaponAttackSession({
        optionalRules: [],
        units: [
          {
            id: 'a1',
            side: GameSide.Player,
            position: { q: 0, r: 0 },
            facing: Facing.Southeast,
          },
          {
            id: 'ds-1',
            side: GameSide.Opponent,
            unitType: UnitType.DROPSHIP,
            position: { q: 1, r: 0 },
            facing: Facing.North,
          },
          {
            id: 't1',
            side: GameSide.Opponent,
            position: { q: 2, r: 0 },
            facing: Facing.Northwest,
          },
        ],
      }),
      overlookGrid,
    );
    expect(overlook.projected?.losState).toBe('clear');
    expect(overlook.declared).toBe(true);

    // 5. Divided 30° LOS spine (0,0) -> (1,1): grounded DropShip at (2,0) covers (1,0) while (0,1) is clear -> defender-favorable BLOCKED (LosEffects.java:922-923,1233-1460).
    const dividedSpine = checkDirect(
      buildWeaponAttackSession({
        optionalRules: [],
        units: [
          {
            id: 'a1',
            side: GameSide.Player,
            position: { q: 0, r: 0 },
            facing: Facing.South,
          },
          {
            id: 'ds-1',
            side: GameSide.Opponent,
            unitType: UnitType.DROPSHIP,
            position: { q: 2, r: 0 },
            facing: Facing.North,
          },
          {
            id: 't1',
            side: GameSide.Opponent,
            position: { q: 1, r: 1 },
            facing: Facing.North,
          },
        ],
      }),
      flatGrid,
    );
    expect(dividedSpine.projected?.losState).toBe('blocked');
    expect(dividedSpine.declared).toBe(false);

    // 6a. Real event-sourced destroyed DropShip does NOT block across projection and AttackDeclared (LosEffects.java:1542).
    const baseWithDropShip = buildWeaponAttackSession({
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 'ds-1',
          side: GameSide.Opponent,
          unitType: UnitType.DROPSHIP,
          position: { q: 1, r: 0 },
          facing: Facing.North,
        },
        {
          id: 't1',
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
          facing: Facing.Northwest,
        },
      ],
    });
    const destroyedDropShipSession = appendEvent(
      baseWithDropShip,
      createUnitDestroyedEvent(
        baseWithDropShip.id,
        baseWithDropShip.events.length,
        baseWithDropShip.currentState.turn,
        GamePhase.WeaponAttack,
        'ds-1',
        'ct_destroyed',
      ),
    );
    const destroyedCheck = checkDirect(destroyedDropShipSession, flatGrid);
    expect(destroyedCheck.projected?.losState).toBe('clear');
    expect(destroyedCheck.declared).toBe(true);

    // 6b. Non-blocking unit states do NOT block (LosEffects.java:1542); grounded aero-state DropShip DOES block.
    const nonBlockingOverrides: readonly Partial<IUnitGameState>[] = [
      { destroyed: true },
      { isAirborne: true },
      {
        combatState: makeAeroState({ altitude: 2, airborneState: 'airborne' }),
      },
      {
        combatState: makeAeroState({
          altitude: 0,
          airborneState: 'grounded',
          offMap: true,
        }),
      },
      { hasRetreated: true },
    ];
    for (const stateOverrides of nonBlockingOverrides) {
      const clearCase = checkProjectionAndLos(
        buildWeaponAttackSession({
          optionalRules: [],
          units: [
            {
              id: 'a1',
              side: GameSide.Player,
              position: { q: 0, r: 0 },
              facing: Facing.Southeast,
            },
            {
              id: 'ds-1',
              side: GameSide.Opponent,
              unitType: UnitType.DROPSHIP,
              position: { q: 1, r: 0 },
              facing: Facing.North,
              stateOverrides,
            },
            {
              id: 't1',
              side: GameSide.Opponent,
              position: { q: 2, r: 0 },
              facing: Facing.Northwest,
            },
          ],
        }),
        flatGrid,
      );
      expect(clearCase.projected?.losState).toBe('clear');
      expect(clearCase.directLos.hasLOS).toBe(true);
    }

    const groundedAero = checkProjectionAndLos(
      buildWeaponAttackSession({
        optionalRules: [],
        units: [
          {
            id: 'a1',
            side: GameSide.Player,
            position: { q: 0, r: 0 },
            facing: Facing.Southeast,
          },
          {
            id: 'ds-1',
            side: GameSide.Opponent,
            unitType: UnitType.DROPSHIP,
            position: { q: 1, r: 0 },
            facing: Facing.North,
            stateOverrides: {
              combatState: makeAeroState({
                altitude: 0,
                airborneState: 'grounded',
              }),
            },
          },
          {
            id: 't1',
            side: GameSide.Opponent,
            position: { q: 2, r: 0 },
            facing: Facing.Northwest,
          },
        ],
      }),
      flatGrid,
    );
    expect(groundedAero.projected?.losState).toBe('blocked');
    expect(groundedAero.directLos.hasLOS).toBe(false);

    // 7. Stale grid occupantId at (1,0) after DropShip moved to (0,2): east is CLEAR, south is BLOCKED.
    const staleGrid = makeGrid([makeHex(1, 0, TerrainType.Clear, 0, 'ds-1')]);
    const movedEastSession = buildWeaponAttackSession({
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 'ds-1',
          side: GameSide.Opponent,
          unitType: UnitType.DROPSHIP,
          position: { q: 0, r: 2 },
          facing: Facing.North,
        },
        {
          id: 't-east',
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
          facing: Facing.Northwest,
        },
        {
          id: 't-south',
          side: GameSide.Opponent,
          position: { q: 0, r: 4 },
          facing: Facing.North,
        },
      ],
    });
    const eastCheck = checkDirect(movedEastSession, staleGrid, 't-east');
    expect(eastCheck.projected?.losState).toBe('clear');
    expect(eastCheck.declared).toBe(true);

    const movedSouthSession = buildWeaponAttackSession({
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.South,
        },
        {
          id: 'ds-1',
          side: GameSide.Opponent,
          unitType: UnitType.DROPSHIP,
          position: { q: 0, r: 2 },
          facing: Facing.North,
        },
        {
          id: 't-south',
          side: GameSide.Opponent,
          position: { q: 0, r: 4 },
          facing: Facing.North,
        },
      ],
    });
    const southCheck = checkDirect(movedSouthSession, staleGrid, 't-south');
    expect(southCheck.projected?.losState).toBe('blocked');
    expect(southCheck.declared).toBe(false);

    // 8. Roster-only unitType (currentState.units['ds-1'].unitType omitted): still blocks consistently.
    const rosterOnlyBase = buildWeaponAttackSession({
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 'ds-1',
          side: GameSide.Opponent,
          unitType: UnitType.DROPSHIP,
          position: { q: 1, r: 0 },
          facing: Facing.North,
          stateOverrides: { unitType: undefined },
        },
        {
          id: 't1',
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
          facing: Facing.Northwest,
        },
      ],
    });
    const rosterOnlyCheck = checkProjectionAndLos(rosterOnlyBase, flatGrid);
    expect(rosterOnlyCheck.projected?.losState).toBe('blocked');
    expect(rosterOnlyCheck.directLos.hasLOS).toBe(false);
  });

  it('preserves shared cache memo identity, target splicing, in-place grid invalidation, and avoids O(map) hex cloning when grounded DropShips are present', () => {
    const grid = makeGrid();
    const session = buildWeaponAttackSession({
      optionalRules: [],
      units: [
        {
          id: 'a1',
          side: GameSide.Player,
          position: { q: 0, r: 0 },
          facing: Facing.Southeast,
        },
        {
          id: 'ds-1',
          side: GameSide.Opponent,
          unitType: UnitType.DROPSHIP,
          position: { q: 1, r: 0 },
          facing: Facing.North,
        },
        {
          id: 't1',
          side: GameSide.Opponent,
          position: { q: 2, r: 0 },
          facing: Facing.Northwest,
        },
      ],
    });
    const hexes = Array.from(grid.hexes.values(), (hex) => hex.coord);
    const tokens = buildTokens(session, 'a1');
    const attacker = tokens.find((t) => t.unitId === 'a1')!;
    const weapons = [weaponToStatus(MEDIUM_LASER)];
    const combatState = combatStateForProjection(session.currentState);

    // Verify classifyLOS emits non-terrain annotation for grounded DropShip on a clear hex.
    const losCtx = resolveCombatLineOfSightContext({
      grid,
      combatState,
      optionalRules: session.config.optionalRules,
    });
    const classified = classifyLOS(
      { q: 0, r: 0 },
      { q: 2, r: 0 },
      losCtx.grid,
      {
        losOptions: losCtx.losOptions,
      },
    );
    expect(classified.state).toBe('blocked');
    expect(classified.blockerAnnotations).toEqual([
      {
        coord: { q: 1, r: 0 },
        icon: 'wall',
        title: 'Line of sight blocked at (1, 0)',
      },
    ]);

    // Verify resolveCombatLineOfSightContext + deriveCombatRangeHexes do NOT iterate/clone all grid.hexes.
    const entriesSpy = jest.spyOn(grid.hexes, 'entries');
    const forEachSpy = jest.spyOn(grid.hexes, 'forEach');
    const iterSpy = jest.spyOn(grid.hexes, Symbol.iterator);
    const uncached = deriveCombatRangeHexes({
      attacker,
      targetUnitId: 't1',
      hexes,
      grid,
      tokens,
      weapons,
      combatState,
      optionalRules: session.config.optionalRules,
    });
    expect(entriesSpy).not.toHaveBeenCalled();
    expect(forEachSpy).not.toHaveBeenCalled();
    expect(iterSpy).not.toHaveBeenCalled();
    entriesSpy.mockRestore();
    forEachSpy.mockRestore();
    iterSpy.mockRestore();

    // Shared cache: verify exact call counts and array identity (===).
    coreProjectionSpy.mockClear();
    const firstNoTarget = deriveSharedCombatRangeHexes({
      attacker,
      hexes,
      grid,
      tokens,
      weapons,
      combatState,
      optionalRules: session.config.optionalRules,
    });
    expect(coreProjectionSpy).toHaveBeenCalledTimes(1);
    expect(coreProjectionSpy.mock.calls[0]?.[0].hexes).toHaveLength(
      hexes.length,
    );

    const noisyTokens = tokens.map((token) => ({
      ...token,
      isValidTarget: token.unitId === 'ds-1',
      isActiveTarget: token.unitId === 't1',
    }));
    coreProjectionSpy.mockClear();
    const secondNoTarget = deriveSharedCombatRangeHexes({
      attacker: { ...attacker, isSelected: false },
      hexes,
      grid,
      tokens: noisyTokens,
      weapons,
      combatState,
      optionalRules: session.config.optionalRules,
    });
    expect(secondNoTarget).toBe(firstNoTarget);
    expect(coreProjectionSpy).toHaveBeenCalledTimes(0);

    // Target splice triggers ONLY a 1-hex recompute and matches uncached hex-for-hex.
    coreProjectionSpy.mockClear();
    const withTarget = deriveSharedCombatRangeHexes({
      attacker,
      targetUnitId: 't1',
      hexes,
      grid,
      tokens,
      weapons,
      combatState,
      optionalRules: session.config.optionalRules,
    });
    expect(coreProjectionSpy).toHaveBeenCalledTimes(1);
    expect(coreProjectionSpy.mock.calls[0]?.[0].hexes).toHaveLength(1);
    expect(withTarget).toStrictEqual(uncached);

    // New combatState (DropShip lifts off) misses cache and unblocks (2,0).
    const airborneState = {
      ...combatState,
      units: {
        ...combatState.units,
        'ds-1': { ...combatState.units['ds-1']!, isAirborne: true },
      },
    };
    const afterLiftOff = deriveSharedCombatRangeHexes({
      attacker,
      targetUnitId: 't1',
      hexes,
      grid,
      tokens,
      weapons,
      combatState: airborneState,
      optionalRules: session.config.optionalRules,
    }).find((hex) => hexEquals(hex.hex, { q: 2, r: 0 }));
    expect(afterLiftOff?.losState).toBe('clear');
    expect(afterLiftOff?.attackable).toBe(true);

    // In-place grid mutation under SAME combatState (raise endpoints to elev 11) sees over DropShip immediately.
    grid.hexes.set('0,0', makeHex(0, 0, TerrainType.Clear, 11));
    grid.hexes.set('2,0', makeHex(2, 0, TerrainType.Clear, 11));
    const afterOverlookEdit = deriveSharedCombatRangeHexes({
      attacker,
      targetUnitId: 't1',
      hexes,
      grid,
      tokens,
      weapons,
      combatState,
      optionalRules: session.config.optionalRules,
    }).find((hex) => hexEquals(hex.hex, { q: 2, r: 0 }));
    expect(afterOverlookEdit?.losState).toBe('clear');
    expect(afterOverlookEdit?.attackable).toBe(true);
  });
});
