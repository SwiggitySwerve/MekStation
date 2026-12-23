/**
 * @spec openspec/specs/game-session-management/spec.md
 * @spec openspec/specs/to-hit-resolution/spec.md
 * F3 item 3 regression suite: `optionalRules` (TacOps LOS1 direct/indirect
 * LOS, PLAYTEST_3 C3 spotter LOS) and `environmentalConditions` (light,
 * precipitation, fog, energy blowing sand, missile wind, Environmental
 * Specialist SPA) across `classifyLOS`, `deriveCombatRangeHexes`,
 * `deriveSharedCombatRangeHexes`, `deriveCommittedAttackProjection`, and
 * authoritative per-weapon `AttackDeclared`.
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/LosEffects.java:878,918,1569,1579,1630,1663,1689,1736,1754,1975`
 *   (`ADVANCED_COMBAT_TAC_OPS_LOS1` diagram LOS vs standard TW non-diagram LOS)
 * - `megamek/src/megamek/common/compute/ComputeC3Spotter.java:99,113-118`,
 *   `megamek/src/megamek/common/rules/totalwarfare/TWRulesC3.java:91`,
 *   `megamek/src/megamek/common/rules/core/CoreRulesC3.java:101`
 *   (default TW C3 spotters do not need LOS; Playtest 3 / Core Rules requires spotter LOS)
 * - `megamek/src/megamek/common/actions/compute/ComputeEnvironmentalToHitMods.java:61-148`,
 *   `megamek/src/megamek/common/actions/AbstractAttackAction.java:125`
 *   (planetary light, weather/precipitation, fog, energy blowing sand, missile wind)
 */

import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IEnvironmentalConditions,
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
  IWeaponStatus,
} from '@/types/gameplay';

import { unitStateToToken } from '@/lib/gameplay/unitStateToToken';
import {
  Facing,
  GameEventType,
  GameSide,
  MovementType,
  RangeBracket,
  TerrainType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { deriveSharedCombatRangeHexes } from '@/utils/gameplay/combatProjection.shared';
import {
  createEnvironmentalConditions,
  DEFAULT_ENVIRONMENTAL_CONDITIONS,
} from '@/utils/gameplay/environmentalModifiers';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  declareAttack,
  hydrateGameSessionFromEvents,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import {
  readEventPrefix,
  trackEventPrefix,
} from '@/utils/gameplay/gameState/foldRevision';
import { auditRangedAttackCalculation } from '@/utils/gameplay/toHit/calculationAudit';
import {
  buildWeaponAttacks,
  inferWeaponCategory,
} from '@/utils/gameplay/weaponAttackBuilder';
import {
  classifyLOS,
  createLOSClassifier,
} from '@/utils/overlays/losClassifier';

import type { IApplyAttackInput } from '../InteractiveSession.actions.attackTypes';

import { declareInteractiveSessionAttackGroup } from '../InteractiveSession.actions.attack';
import {
  deriveCommittedAttackProjection,
  enrichAttackDeclaredEventFromProjection,
} from '../InteractiveSession.actions.attackProjection';
import {
  LEGACY_VEHICLE,
  makeVehicleInit,
  openAttackProjectionSession,
} from './attackProjectionOpening.test-helpers';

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

function makeHex(
  q: number,
  r: number,
  terrain: string = TerrainType.Clear,
  elevation = 0,
): IHex {
  return { coord: { q, r }, occupantId: null, terrain, elevation };
}

function makeBaseGrid(overrides: readonly IHex[] = []): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -2; q <= 7; q += 1) {
    for (let r = -2; r <= 4; r += 1) {
      hexes.set(`${q},${r}`, makeHex(q, r));
    }
  }
  for (const hex of overrides) {
    hexes.set(`${hex.coord.q},${hex.coord.r}`, hex);
  }
  return { config: { radius: 7 }, hexes };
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
  readonly recordedGrid?: IHexGrid;
  readonly optionalRules?: readonly string[];
  readonly environmentalConditions?: IEnvironmentalConditions;
  readonly attackerPos?: IHexCoordinate;
  readonly targetPos?: IHexCoordinate;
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
  let session = openAttackProjectionSession(
    {
      mapRadius: 7,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: options.optionalRules ?? [],
      ...(options.environmentalConditions !== undefined
        ? { environmentalConditions: options.environmentalConditions }
        : {}),
    },
    units,
    options.recordedGrid,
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
  session = advancePhase(session); // Movement -> WeaponAttack
  return session;
}

function buildTokens(session: IGameSession) {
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
        isSelected: unitId === 'a1',
        isValidTarget: unitId === 't1',
        isActiveTarget: unitId === 't1',
      },
    );
  });
}

function latestAttackDeclared(session: IGameSession): IAttackDeclaredPayload {
  const event = [...session.events]
    .reverse()
    .find((entry) => entry.type === GameEventType.AttackDeclared);
  expect(event).toBeDefined();
  return event!.payload as IAttackDeclaredPayload;
}

describe('F3 item 3: optionalRules & environmentalConditions attack parity', () => {
  it('carries the recorded prefix through an enriched attack only up to the first edit', () => {
    const session = buildWeaponAttackSession({
      environmentalConditions: createEnvironmentalConditions({ light: 'dusk' }),
    });
    const targetHex = { q: 2, r: 0 };
    const input = {
      session,
      weaponsByUnit: new Map([['a1', [MEDIUM_LASER]]]),
      attackerId: 'a1',
      targetId: 't1',
      weaponIds: ['ml-1'],
      grid: makeBaseGrid(),
      targetHex,
    };
    const previous = trackEventPrefix(session.events);
    const declared = declareInteractiveSessionAttackGroup(input);
    expect(latestAttackDeclared(declared).range).toBe(RangeBracket.Short);
    expect(readEventPrefix(declared.events)).toBe(previous);
    session.events.forEach((event, index) =>
      expect(declared.events[index]).toBe(event),
    );
    expect(declared.currentState).toEqual(
      hydrateGameSessionFromEvents(session.id, declared.events).currentState,
    );

    // A proof covering the declaration itself cannot survive a rewrite.
    const includingDeclaration = trackEventPrefix(declared.events);
    const weaponAttacks = buildWeaponAttacks(
      input.weaponIds,
      [MEDIUM_LASER],
      'a1',
    );
    const projection = deriveCommittedAttackProjection({
      input,
      weaponAttacks,
      targetHex,
    });
    const changed = enrichAttackDeclaredEventFromProjection({
      ...input,
      session: declared,
      appendedFromIndex: session.events.length,
      projection,
      weaponAttacks,
    });
    expect(latestAttackDeclared(changed)).not.toBe(
      latestAttackDeclared(declared),
    );
    expect(readEventPrefix(changed.events)).toBeUndefined();
    expect(readEventPrefix(declared.events)).toBe(includingDeclaration);
  });

  it.each([false, true])(
    'charges the spotter attack penalty from session history (JSON reopen %s)',
    (reopen) => {
      const grid = makeBaseGrid([makeHex(2, 0, TerrainType.Clear, 4)]);
      const session = buildWeaponAttackSession({
        spotterPos: { q: 4, r: -1 },
        targetPos: { q: 4, r: 0 },
      });
      const weaponsByUnit = new Map([
        ['a1', [LRM_10]],
        ['s1', [MEDIUM_LASER]],
      ]);
      const afterSpotter = declareInteractiveSessionAttackGroup({
        session,
        grid,
        weaponsByUnit,
        attackerId: 's1',
        targetId: 't1',
        weaponIds: ['ml-1'],
      });
      expect(latestAttackDeclared(afterSpotter).attackerId).toBe('s1');
      const input = {
        session: reopen
          ? (JSON.parse(JSON.stringify(afterSpotter)) as IGameSession)
          : afterSpotter,
        grid,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['lrm-10-1'],
      };
      const projection = deriveCommittedAttackProjection({
        input,
        targetHex: { q: 4, r: 0 },
        weaponAttacks: buildWeaponAttacks(input.weaponIds, [LRM_10], 'a1'),
      });
      expect(projection).toMatchObject({
        indirectFireSpotterId: 's1',
        indirectFireSpotterAttacked: true,
        indirectFireToHitPenalty: 2,
        toHitNumber: 6,
      });
      // A cold projection is read-only. Commit only after rebuilding from the log.
      const committed = declareInteractiveSessionAttackGroup({
        ...input,
        session: reopen
          ? hydrateGameSessionFromEvents(input.session.id, input.session.events)
          : input.session,
      });
      expect(latestAttackDeclared(committed)).toMatchObject({
        attackerId: 'a1',
        toHitNumber: 6,
      });
      expect(
        committed.events.find(
          (e) => e.type === GameEventType.IndirectFireSpotterSelected,
        )?.payload,
      ).toMatchObject({ spotterId: 's1', spotterAttackedThisTurn: true });
    },
  );
  describe('TacOps LOS1 optional rule (direct & indirect LOS)', () => {
    it('classifies mid-path woods via optionalRules in classifyLOS and createLOSClassifier while preserving omitted-options default', () => {
      // Shooter at (0,0) elev 1 (height 2) -> target at (4,0) elev 0 (height 1).
      // Intervening LightWoods at (2,0) elev 0 has height 2, non-adjacent to both.
      // Diagram LOS: losHeight = 1.5 <= 2 -> partial (+1).
      // Standard TW non-diagram LOS: maxEndpointHeight = 2, 2 is NOT > 2 -> clear (0).
      const grid = makeBaseGrid([
        makeHex(0, 0, TerrainType.Clear, 1),
        makeHex(2, 0, TerrainType.LightWoods, 0),
        makeHex(4, 0, TerrainType.Clear, 0),
      ]);

      // Omitted options preserves legacy diagram LOS default
      expect(classifyLOS({ q: 0, r: 0 }, { q: 4, r: 0 }, grid).state).toBe(
        'partial',
      );

      // Explicit empty optionalRules uses TW non-diagram LOS
      const standardResult = classifyLOS({ q: 0, r: 0 }, { q: 4, r: 0 }, grid, {
        optionalRules: [],
      });
      expect(standardResult.state).toBe('clear');
      expect(standardResult.engineResult.interveningTerrainEffects).toEqual([]);

      // Explicit TacOps LOS1 enables diagram LOS
      const tacOpsResult = classifyLOS({ q: 0, r: 0 }, { q: 4, r: 0 }, grid, {
        optionalRules: ['advanced_combat_tac_ops_los1'],
      });
      expect(tacOpsResult.state).toBe('partial');
      expect(tacOpsResult.engineResult.interveningTerrainEffects).toHaveLength(
        1,
      );

      // createLOSClassifier respects optionalRules in cached lookups
      const standardClassifier = createLOSClassifier(grid, {
        optionalRules: [],
      });
      const tacOpsClassifier = createLOSClassifier(grid, {
        optionalRules: ['tac_ops_los1'],
      });
      expect(standardClassifier({ q: 0, r: 0 }, { q: 4, r: 0 }).state).toBe(
        'clear',
      );
      expect(tacOpsClassifier({ q: 0, r: 0 }, { q: 4, r: 0 }).state).toBe(
        'partial',
      );
    });

    it('keeps deriveCombatRangeHexes, deriveCommittedAttackProjection, and AttackDeclared aligned for standard TW vs TacOps LOS1', () => {
      const grid = makeBaseGrid([
        makeHex(0, 0, TerrainType.Clear, 1),
        makeHex(2, 0, TerrainType.LightWoods, 0),
        makeHex(4, 0, TerrainType.Clear, 0),
      ]);
      const weaponsByUnit = new Map([['a1', [LRM_10]]]);

      // Standard TW (optionalRules: []): mid-path LightWoods does NOT add +1.
      const standardSession = buildWeaponAttackSession({
        optionalRules: [],
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 4, r: 0 },
      });
      const standardInput: IApplyAttackInput = {
        session: standardSession,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['lrm-10-1'],
        grid,
        targetHex: { q: 4, r: 0 },
      };
      const standardProjection = deriveCommittedAttackProjection({
        input: standardInput,
        weaponAttacks: buildWeaponAttacks(['lrm-10-1'], [LRM_10], 'a1'),
        targetHex: { q: 4, r: 0 },
      });
      const standardDeclared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup(standardInput),
      );
      expect(standardProjection?.losState).toBe('clear');
      expect(standardProjection?.toHitNumber).toBe(4);
      expect(standardDeclared.toHitNumber).toBe(4);
      expect(
        standardDeclared.modifiers.some((m) =>
          m.name.toLowerCase().includes('intervening'),
        ),
      ).toBe(false);
      expect(
        auditRangedAttackCalculation({
          projection: standardProjection,
          declared: standardDeclared,
        }).summary.findings,
      ).toBe(0);

      // TacOps LOS1 enabled: mid-path LightWoods DOES add +1.
      const tacOpsSession = buildWeaponAttackSession({
        optionalRules: ['advanced_combat_tac_ops_los1'],
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 4, r: 0 },
      });
      const tacOpsInput: IApplyAttackInput = {
        session: tacOpsSession,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['lrm-10-1'],
        grid,
        targetHex: { q: 4, r: 0 },
      };
      const tacOpsProjection = deriveCommittedAttackProjection({
        input: tacOpsInput,
        weaponAttacks: buildWeaponAttacks(['lrm-10-1'], [LRM_10], 'a1'),
        targetHex: { q: 4, r: 0 },
      });
      const tacOpsDeclared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup(tacOpsInput),
      );
      expect(tacOpsProjection?.losState).toBe('partial');
      expect(tacOpsProjection?.toHitNumber).toBe(5);
      expect(tacOpsDeclared.toHitNumber).toBe(5);
      expect(tacOpsDeclared.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Intervening Terrain', value: 1 }),
        ]),
      );
      expect(
        auditRangedAttackCalculation({
          projection: tacOpsProjection,
          declared: tacOpsDeclared,
        }).summary.findings,
      ).toBe(0);
    });

    it('threads optionalRules into indirect-fire spotter LOS in combatProjection', () => {
      // Attacker at (0,0) blocked by elev-4 wall at (1,0) from target at (5,0).
      // Spotter at (0,2) elev 1 looks along (0,2)->(5,0) across (2,1) HeavyWoods
      // and (3,1) LightWoods (neither adjacent to spotter or target, elev 0).
      // Actually place target at (5,1), spotter at (0,1) elev 1, (2,1) HeavyWoods,
      // (3,1) LightWoods, attacker at (0,0) blocked by elev-4 hill at (1,0) & (2,0).
      const grid = makeBaseGrid([
        makeHex(0, 0, TerrainType.Clear, 0),
        makeHex(1, 0, TerrainType.Clear, 4),
        makeHex(2, 0, TerrainType.Clear, 4),
        makeHex(0, 1, TerrainType.Clear, 1),
        makeHex(2, 1, TerrainType.HeavyWoods, 0),
        makeHex(3, 1, TerrainType.LightWoods, 0),
        makeHex(5, 1, TerrainType.Clear, 0),
      ]);
      const weaponsByUnit = new Map([['a1', [LRM_10]]]);

      // Under standard TW (optionalRules: []), spotter at (0,1) elev 1 sees over
      // non-adjacent level-0 woods at (2,1) & (3,1) -> indirect fire IS available!
      const standardSession = buildWeaponAttackSession({
        optionalRules: [],
        attackerPos: { q: 0, r: 0 },
        spotterPos: { q: 0, r: 1 },
        targetPos: { q: 5, r: 1 },
      });
      const standardProjection = deriveCommittedAttackProjection({
        input: {
          session: standardSession,
          weaponsByUnit,
          attackerId: 'a1',
          targetId: 't1',
          weaponIds: ['lrm-10-1'],
          grid,
          targetHex: { q: 5, r: 1 },
        },
        weaponAttacks: buildWeaponAttacks(['lrm-10-1'], [LRM_10], 'a1'),
        targetHex: { q: 5, r: 1 },
      });
      expect(standardProjection?.losState).toBe('blocked');
      expect(standardProjection?.indirectFireAvailable).toBe(true);
      expect(standardProjection?.indirectFireSpotterId).toBe('s1');
      expect(standardProjection?.attackable).toBe(true);

      // Under TacOps LOS1, spotter's diagram LOS hits HeavyWoods(2)+LightWoods(1)=3 -> blocked!
      const tacOpsSession = buildWeaponAttackSession({
        optionalRules: ['advanced_combat_tac_ops_los1'],
        attackerPos: { q: 0, r: 0 },
        spotterPos: { q: 0, r: 1 },
        targetPos: { q: 5, r: 1 },
      });
      const tacOpsProjection = deriveCommittedAttackProjection({
        input: {
          session: tacOpsSession,
          weaponsByUnit,
          attackerId: 'a1',
          targetId: 't1',
          weaponIds: ['lrm-10-1'],
          grid,
          targetHex: { q: 5, r: 1 },
        },
        weaponAttacks: buildWeaponAttacks(['lrm-10-1'], [LRM_10], 'a1'),
        targetHex: { q: 5, r: 1 },
      });
      expect(tacOpsProjection?.losState).toBe('blocked');
      expect(tacOpsProjection?.indirectFireAvailable).toBeUndefined();
      expect(tacOpsProjection?.attackable).toBe(false);
    });
  });

  describe('PLAYTEST_3 optional rule (C3 spotter LOS gating)', () => {
    function buildC3Session(
      optionalRules: readonly string[],
      recordedGrid?: IHexGrid,
    ): {
      readonly session: IGameSession;
      readonly grid: IHexGrid;
    } {
      // Attacker at (0,0) -> Target at (6,0): distance 6 (Medium +2 for Medium Laser), clear LOS.
      // C3 Spotter at (4,2) -> Target at (6,0): distance 2 (Short +0), blocked by elev-3 hill at (5,1).
      const grid = makeBaseGrid([makeHex(5, 1, TerrainType.Clear, 3)]);
      const session = buildWeaponAttackSession({
        recordedGrid,
        optionalRules,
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
      return { session, grid };
    }

    it.each([
      { rules: [], hill: undefined, expected: 4 },
      { rules: ['PLAYTEST_3'], hill: undefined, expected: 6 },
      { rules: ['playtest-3'], hill: 3, expected: 6 },
      { rules: ['playtest3'], hill: 1, expected: 4 },
    ])(
      'honors spotter visibility in a raw declaration ($rules, hill $hill)',
      ({ rules, hill, expected }) => {
        const recorded =
          hill === undefined
            ? undefined
            : makeBaseGrid([makeHex(5, 1, TerrainType.Clear, hill)]);
        const { session } = buildC3Session(rules, recorded);
        const result = declareAttack(
          session,
          'a1',
          't1',
          buildWeaponAttacks(['ml-1'], [MEDIUM_LASER], 'a1'),
          6,
          RangeBracket.Medium,
        );
        expect(latestAttackDeclared(result).toHitNumber).toBe(expected);
      },
    );

    it('allows blocked C3 spotter under TW default ([]) and denies it under PLAYTEST_3 across projection and AttackDeclared', () => {
      const weaponsByUnit = new Map([['a1', [MEDIUM_LASER]]]);

      // TW default: C3 spotter does NOT require LOS -> Short (+0), TN 4
      const tw = buildC3Session([]);
      const twInput: IApplyAttackInput = {
        session: tw.session,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['ml-1'],
        grid: tw.grid,
        targetHex: { q: 6, r: 0 },
      };
      const twProjection = deriveCommittedAttackProjection({
        input: twInput,
        weaponAttacks: buildWeaponAttacks(['ml-1'], [MEDIUM_LASER], 'a1'),
        targetHex: { q: 6, r: 0 },
      });
      const twDeclared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup(twInput),
      );
      expect(twProjection?.c3BenefitApplied).toBe(true);
      expect(twProjection?.rangeBracket).toBe(RangeBracket.Short);
      expect(twProjection?.toHitNumber).toBe(4);
      expect(twDeclared.range).toBe(RangeBracket.Short);
      expect(twDeclared.toHitNumber).toBe(4);

      // PLAYTEST_3: C3 spotter MUST have LOS -> spotter blocked by elev-3 at (5,1) -> Medium (+2), TN 6
      const pt3 = buildC3Session(['playtest_3']);
      const pt3Input: IApplyAttackInput = {
        session: pt3.session,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['ml-1'],
        grid: pt3.grid,
        targetHex: { q: 6, r: 0 },
      };
      const pt3Projection = deriveCommittedAttackProjection({
        input: pt3Input,
        weaponAttacks: buildWeaponAttacks(['ml-1'], [MEDIUM_LASER], 'a1'),
        targetHex: { q: 6, r: 0 },
      });
      const pt3Declared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup(pt3Input),
      );
      expect(pt3Projection?.c3BenefitApplied).not.toBe(true);
      expect(pt3Projection?.rangeBracket).toBe(RangeBracket.Medium);
      expect(pt3Projection?.toHitNumber).toBe(6);
      expect(pt3Declared.range).toBe(RangeBracket.Medium);
      expect(pt3Declared.toHitNumber).toBe(6);
      expect(
        auditRangedAttackCalculation({
          projection: pt3Projection,
          declared: pt3Declared,
        }).summary.findings,
      ).toBe(0);
    });
  });

  describe('environmentalConditions across preview, shared cache, and authoritative per-weapon AttackDeclared', () => {
    it('applies per-weapon energy blowing sand, missile wind, and light penalties in mixed volleys and matches AttackDeclared', () => {
      const grid = makeBaseGrid();
      const environmentalConditions = createEnvironmentalConditions({
        light: 'dusk', // +1 all weapons
        blowingSand: true, // +1 energy only
        wind: 'strong', // +2 missiles only
      });
      const session = buildWeaponAttackSession({
        environmentalConditions,
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 2, r: 0 },
      });
      const weapons = [MEDIUM_LASER, LRM_10, AC_5];
      const weaponsByUnit = new Map([['a1', weapons]]);
      const input: IApplyAttackInput = {
        session,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['ml-1', 'lrm-10-1', 'ac5-1'],
        grid,
        targetHex: { q: 2, r: 0 },
      };

      const committedProjection = deriveCommittedAttackProjection({
        input,
        weaponAttacks: buildWeaponAttacks(
          ['ml-1', 'lrm-10-1', 'ac5-1'],
          weapons,
          'a1',
        ),
        targetHex: { q: 2, r: 0 },
      });
      const declared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup(input),
      );

      // Volley summary follows primary weapon (Medium Laser): 4 + 1 (light) + 1 (sand) = 6
      expect(committedProjection?.toHitNumber).toBe(6);
      expect(declared.toHitNumber).toBe(6);

      const mlDeclared = declared.weaponAttacks?.find(
        (w) => w.weaponId === 'ml-1',
      );
      const lrmDeclared = declared.weaponAttacks?.find(
        (w) => w.weaponId === 'lrm-10-1',
      );
      const ac5Declared = declared.weaponAttacks?.find(
        (w) => w.weaponId === 'ac5-1',
      );

      expect(mlDeclared?.toHitNumber).toBe(6);
      expect(mlDeclared?.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Light Conditions', value: 1 }),
          expect.objectContaining({ name: 'Blowing Sand', value: 1 }),
        ]),
      );
      expect(
        mlDeclared?.modifiers?.some((m) => m.name === 'Wind (Missiles)'),
      ).toBe(false);

      expect(lrmDeclared?.toHitNumber).toBe(7);
      expect(lrmDeclared?.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Light Conditions', value: 1 }),
          expect.objectContaining({ name: 'Wind (Missiles)', value: 2 }),
        ]),
      );
      expect(
        lrmDeclared?.modifiers?.some((m) => m.name === 'Blowing Sand'),
      ).toBe(false);

      expect(ac5Declared?.toHitNumber).toBe(5);
      expect(ac5Declared?.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Light Conditions', value: 1 }),
        ]),
      );
      expect(
        ac5Declared?.modifiers?.some(
          (m) => m.name === 'Blowing Sand' || m.name === 'Wind (Missiles)',
        ),
      ).toBe(false);

      expect(
        auditRangedAttackCalculation({
          projection: committedProjection,
          declared,
        }).summary.findings,
      ).toBe(0);
    });

    it('applies Environmental Specialist SPA per weapon (Fog -> energy only) and Light with represented target illumination', () => {
      const grid = makeBaseGrid();
      const heavyFog = createEnvironmentalConditions({ fog: 'heavy_fog' });
      const fogSession = buildWeaponAttackSession({
        environmentalConditions: heavyFog,
        attackerOverrides: {
          abilities: ['env_specialist'],
          designatedEnvironment: 'fog',
        },
      });
      const weapons = [MEDIUM_LASER, LRM_10];
      const fogInput: IApplyAttackInput = {
        session: fogSession,
        weaponsByUnit: new Map([['a1', weapons]]),
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['ml-1', 'lrm-10-1'],
        grid,
        targetHex: { q: 2, r: 0 },
      };
      const fogDeclared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup(fogInput),
      );
      // Medium Laser (energy): 4 + 2 (Heavy Fog) - 1 (Env Spec Fog) = 5
      expect(
        fogDeclared.weaponAttacks?.find((w) => w.weaponId === 'ml-1')
          ?.toHitNumber,
      ).toBe(5);
      // LRM 10 (missile): 4 + 2 (Heavy Fog) = 6 (Env Spec Fog applies to energy only)
      expect(
        fogDeclared.weaponAttacks?.find((w) => w.weaponId === 'lrm-10-1')
          ?.toHitNumber,
      ).toBe(6);

      // Environmental Specialist (Light) against unilluminated target in full_moon
      const fullMoon = createEnvironmentalConditions({ light: 'full_moon' });
      const baseLightSession = buildWeaponAttackSession({
        environmentalConditions: fullMoon,
        attackerOverrides: {
          abilities: ['env_specialist'],
          designatedEnvironment: 'light',
        },
      });
      const lightCombatState = {
        ...baseLightSession.currentState,
        units: {
          ...baseLightSession.currentState.units,
          t1: {
            ...baseLightSession.currentState.units.t1,
            isIlluminated: false,
          },
        },
      };
      const lightTokens = buildTokens(baseLightSession);
      const lightAttacker = lightTokens.find((t) => t.unitId === 'a1')!;
      const lightProjection = deriveCombatRangeHexes({
        attacker: lightAttacker,
        targetUnitId: 't1',
        hexes: [{ q: 2, r: 0 }],
        grid,
        tokens: lightTokens,
        weapons: [weaponToStatus(MEDIUM_LASER)],
        combatState: lightCombatState,
        environmentalConditions: fullMoon,
      })[0];
      // 4 + 2 (Full Moon) - 1 (Env Spec Light) = 5
      expect(lightProjection.toHitNumber).toBe(5);
      expect(lightProjection.toHitModifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Light Conditions', value: 2 }),
          expect.objectContaining({
            name: 'Environmental Specialist (Light)',
            value: -1,
          }),
        ]),
      );
    });

    it('separates deriveSharedCombatRangeHexes cache entries by optionalRules and environmentalConditions', () => {
      const grid = makeBaseGrid([
        makeHex(0, 0, TerrainType.Clear, 1),
        makeHex(2, 0, TerrainType.LightWoods, 0),
        makeHex(4, 0, TerrainType.Clear, 0),
      ]);
      const session = buildWeaponAttackSession({
        attackerPos: { q: 0, r: 0 },
        targetPos: { q: 4, r: 0 },
      });
      const tokens = buildTokens(session);
      const attacker = tokens.find((t) => t.unitId === 'a1')!;
      const weapons = [weaponToStatus(LRM_10)];

      const standard = deriveSharedCombatRangeHexes({
        attacker,
        targetUnitId: 't1',
        hexes: [{ q: 4, r: 0 }],
        grid,
        tokens,
        weapons,
        combatState: session.currentState,
        optionalRules: [],
      })[0];
      const tacOps = deriveSharedCombatRangeHexes({
        attacker,
        targetUnitId: 't1',
        hexes: [{ q: 4, r: 0 }],
        grid,
        tokens,
        weapons,
        combatState: session.currentState,
        optionalRules: ['advanced_combat_tac_ops_los1'],
      })[0];
      const nightStandard = deriveSharedCombatRangeHexes({
        attacker,
        targetUnitId: 't1',
        hexes: [{ q: 4, r: 0 }],
        grid,
        tokens,
        weapons,
        combatState: session.currentState,
        optionalRules: [],
        environmentalConditions: createEnvironmentalConditions({
          light: 'night',
        }),
      })[0];

      expect(standard.toHitNumber).toBe(4);
      expect(tacOps.toHitNumber).toBe(5);
      expect(nightStandard.toHitNumber).toBe(6);
    });

    it('applies per-weapon environmentalConditions even on no-grid interactive declarations', () => {
      const session = buildWeaponAttackSession({
        environmentalConditions: createEnvironmentalConditions({
          precipitation: 'light_rain', // +1 all
          blowingSand: true, // +1 energy only
          wind: 'moderate', // +1 missile only
        }),
      });
      const declared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup({
          session,
          weaponsByUnit: new Map([['a1', [MEDIUM_LASER, LRM_10, AC_5]]]),
          attackerId: 'a1',
          targetId: 't1',
          weaponIds: ['ml-1', 'lrm-10-1', 'ac5-1'],
        }),
      );
      expect(declared.toHitNumber).toBe(6);
      expect(
        declared.weaponAttacks?.find((w) => w.weaponId === 'ml-1')?.toHitNumber,
      ).toBe(6);
      expect(
        declared.weaponAttacks?.find((w) => w.weaponId === 'lrm-10-1')
          ?.toHitNumber,
      ).toBe(6);
      expect(
        declared.weaponAttacks?.find((w) => w.weaponId === 'ac5-1')
          ?.toHitNumber,
      ).toBe(5);

      // Weapon-specific condition only (blowingSand): ballistic AC/5 must keep
      // explicit TN 4 and NOT inherit primary Medium Laser's +1 Blowing Sand TN 5.
      const sandOnlySession = buildWeaponAttackSession({
        environmentalConditions: createEnvironmentalConditions({
          blowingSand: true,
        }),
      });
      const sandDeclared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup({
          session: sandOnlySession,
          weaponsByUnit: new Map([['a1', [MEDIUM_LASER, AC_5]]]),
          attackerId: 'a1',
          targetId: 't1',
          weaponIds: ['ml-1', 'ac5-1'],
        }),
      );
      expect(sandDeclared.toHitNumber).toBe(5);
      expect(
        sandDeclared.weaponAttacks?.find((w) => w.weaponId === 'ml-1')
          ?.toHitNumber,
      ).toBe(5);
      expect(
        sandDeclared.weaponAttacks?.find((w) => w.weaponId === 'ac5-1')
          ?.toHitNumber,
      ).toBe(4);
    });
  });

  describe('controls: default seeded attacks, F3 cover, and weaponCategory preserved', () => {
    it('preserves compact AI payload identically when environmentalConditions are omitted or default', () => {
      const grid = makeBaseGrid();
      for (const environmentalConditions of [
        undefined,
        DEFAULT_ENVIRONMENTAL_CONDITIONS,
      ]) {
        const session = buildWeaponAttackSession({
          optionalRules: [],
          environmentalConditions,
        });
        const after = declareInteractiveSessionAttackGroup(
          {
            session,
            weaponsByUnit: new Map([['a1', [MEDIUM_LASER]]]),
            attackerId: 'a1',
            targetId: 't1',
            weaponIds: ['ml-1'],
            grid,
            targetHex: { q: 2, r: 0 },
          },
          { compactRedundantEnrichment: true },
        );
        const declared = latestAttackDeclared(after);
        expect(declared.toHitNumber).toBe(4);
        expect(declared.range).toBeUndefined();
        expect(
          declared.modifiers.some((m) => m.source === 'environmental'),
        ).toBe(false);
      }
    });

    it.each([LEGACY_VEHICLE, UnitType.VEHICLE])(
      'preserves F3 non-Mek cover denial and Gunnery Specialist weaponCategory alongside environmentalConditions for %s',
      (unitType) => {
        const grid = makeBaseGrid([makeHex(1, 0, TerrainType.Clear, 1)]);
        const session = buildWeaponAttackSession({
          optionalRules: [],
          environmentalConditions: createEnvironmentalConditions({
            light: 'dusk', // +1
          }),
          attackerOverrides: {
            abilities: ['specialist'],
            designatedWeaponCategory: 'energy',
          },
          targetOverrides: {
            unitType,
            ...(unitType === UnitType.VEHICLE
              ? { vehicleInit: makeVehicleInit() }
              : {}),
          },
        });
        expect(session.units[1].unitType).toBe(unitType);
        expect(session.events[0].payload).toMatchObject({
          replayFidelityVersion: unitType === LEGACY_VEHICLE ? 2 : 3,
        });
        const tokens = buildTokens(session);
        const attacker = tokens.find((t) => t.unitId === 'a1')!;
        const weapons = [MEDIUM_LASER, LRM_10];

        const uiProjection = deriveCombatRangeHexes({
          attacker,
          targetUnitId: 't1',
          hexes: [{ q: 2, r: 0 }],
          grid,
          tokens,
          weapons: weapons.map(weaponToStatus),
          combatState: session.currentState,
          optionalRules: session.config.optionalRules,
          environmentalConditions: session.config.environmentalConditions,
        })[0];

        // Non-Mek target gets NO partial cover; ML gets -1 specialist + 1 dusk = 4; LRM gets +1 specialist + 1 dusk = 6
        expect(uiProjection.targetPartialCover).toBe(false);
        expect(uiProjection.toHitNumber).toBe(4);
        expect(
          uiProjection.weaponRangeOptions.find((w) => w.weaponId === 'ml-1')
            ?.toHitNumber,
        ).toBe(4);
        expect(
          uiProjection.weaponRangeOptions.find((w) => w.weaponId === 'lrm-10-1')
            ?.toHitNumber,
        ).toBe(6);

        const declared = latestAttackDeclared(
          declareInteractiveSessionAttackGroup({
            session,
            weaponsByUnit: new Map([['a1', weapons]]),
            attackerId: 'a1',
            targetId: 't1',
            weaponIds: ['ml-1', 'lrm-10-1'],
            grid,
            targetHex: { q: 2, r: 0 },
          }),
        );
        expect(declared.toHitNumber).toBe(4);
        expect(
          declared.weaponAttacks?.find((w) => w.weaponId === 'lrm-10-1')
            ?.toHitNumber,
        ).toBe(6);
        expect(declared.modifiers.some((m) => m.name === 'Partial Cover')).toBe(
          false,
        );
        expect(
          auditRangedAttackCalculation({
            projection: uiProjection,
            declared,
          }).summary.findings,
        ).toBe(0);
      },
    );
  });
});
