/**
 * P2P `translateDeclareAttack` authoritative derivation & security tests (F5).
 *
 * Verifies `translateDeclareAttack` delegates to the trusted interactive attack
 * core (`declareInteractiveSessionAttackGroup`) instead of hardcoding
 * `range = 3, RangeBracket.Short` with no LOS/cover/terrain/fog checks.
 *
 * Pinned reference: MegaMek `48fcb2f64a1b3f2d575707ce5653dad64927b587`
 * (`config/reference-policy/derivation.json` `goalPins.megamek`):
 * - Partial cover eligibility (Mek-only horizontal / water cover):
 *   `PartialCover.java:62-64,83-93`, `LosEffects.java:717,1142-1157,1771-1780`,
 *   `ComputeTerrainMods.java:155,277-279`
 * - Hull-down defense modifier (MekStation v1 default replaces +1 partial cover
 *   with +2 total, 0 without partial cover; upstream stacks +1 + +2 = +3):
 *   `ComputeTerrainMods.java:283-291`, `docs/CAMPAIGN-HOUSE-RULES.md:22,26`
 * - Pilot wounds on ranged to-hit (MekStation v1 default +1/wound on BattleMechs;
 *   upstream applies only to Aero/Tank/Building/Vessel crews):
 *   `ComputeAttackerToHitMods.java:423-451`, `docs/CAMPAIGN-HOUSE-RULES.md:21,26`
 */

import { describe, expect, it } from '@jest/globals';

import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHex,
  IHexCoordinate,
  IHexGrid,
} from '@/types/gameplay';

import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import {
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  GameSide,
  LockState,
  MovementType,
  RangeBracket,
  TerrainType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { TurretType } from '@/types/unit/VehicleInterfaces';
import {
  createPilotHitEvent,
  createCriticalHitResolvedEvent,
  createUnitDestroyedEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  appendEvent,
  createGameSession,
  declareMovement,
  lockMovement,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { createHexGrid } from '@/utils/gameplay/hexGrid';
import { coordToKey } from '@/utils/gameplay/hexMath';

import { createHostIntentRouter } from '../hostIntentRouter';
import {
  buildDeclareAttackIntent,
  type IIntentTranslationAuthorityContext,
  translateIntentToEvents,
} from '../intentTranslation';

const FIXED_TIMESTAMP = '2026-12-12T00:00:00.000Z';
const HOST_PEER = 'host-peer';
const GUEST_PEER = 'guest-peer';

function mediumLaser(id = 'ml-1'): IWeapon {
  return {
    id,
    name: 'Medium Laser',
    mountingArc: FiringArc.Front,
    shortRange: 3,
    mediumRange: 6,
    longRange: 9,
    damage: 5,
    heat: 3,
    minRange: 0,
    ammoPerTon: -1,
    destroyed: false,
  };
}

function lrm10(id = 'lrm-10'): IWeapon {
  return {
    id,
    name: 'LRM 10',
    shortRange: 7,
    mediumRange: 14,
    longRange: 21,
    damage: 10,
    heat: 4,
    minRange: 6,
    ammoPerTon: 12,
    destroyed: false,
  };
}

function makeMechUnit(
  id: string,
  name: string,
  side: GameSide,
  overrides: Partial<IGameUnit> = {},
): IGameUnit {
  return {
    id,
    name,
    side,
    unitRef: `${id}-ref`,
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
    unitType: UnitType.BATTLEMECH,
    ...overrides,
  };
}

function makeVehicleUnit(id: string, name: string, side: GameSide): IGameUnit {
  const armor: Partial<Record<VehicleLocation, number>> = {
    [VehicleLocation.FRONT]: 32,
    [VehicleLocation.LEFT]: 24,
    [VehicleLocation.RIGHT]: 24,
    [VehicleLocation.REAR]: 18,
    [VehicleLocation.TURRET]: 24,
  };
  const structure: Partial<Record<VehicleLocation, number>> = {
    [VehicleLocation.FRONT]: 5,
    [VehicleLocation.LEFT]: 5,
    [VehicleLocation.RIGHT]: 5,
    [VehicleLocation.REAR]: 5,
    [VehicleLocation.TURRET]: 5,
  };
  return {
    id,
    name,
    side,
    unitRef: `${id}-ref`,
    pilotRef: `pilot-${id}`,
    gunnery: 4,
    piloting: 5,
    unitType: UnitType.VEHICLE,
    vehicleInit: {
      motionType: GroundMotionType.TRACKED,
      turretType: TurretType.SINGLE,
      originalCruiseMP: 4,
      armor,
      structure,
    },
  };
}

interface IGridEdit {
  readonly coord: IHexCoordinate;
  readonly terrain?: string;
  readonly elevation?: number;
}

function makeGrid(radius: number, edits: readonly IGridEdit[] = []): IHexGrid {
  const base = createHexGrid({ radius });
  const hexes = new Map<string, IHex>(base.hexes);
  for (const edit of edits) {
    const key = coordToKey(edit.coord);
    const existing = hexes.get(key);
    if (!existing) throw new Error(`Missing hex ${key}`);
    hexes.set(key, {
      ...existing,
      ...(edit.terrain !== undefined ? { terrain: edit.terrain } : {}),
      ...(edit.elevation !== undefined ? { elevation: edit.elevation } : {}),
    });
  }
  return { config: base.config, hexes };
}

interface IUnitPlacement {
  readonly id: string;
  readonly position: IHexCoordinate;
  readonly facing: Facing;
  readonly movementType?: MovementType;
  readonly hexesMoved?: number;
  readonly hullDown?: boolean;
  readonly pilotWounds?: number;
  readonly destroyed?: boolean;
}

/**
 * Build a 100% event-sourced WeaponAttack session with exact host-owned unit
 * positions, facings, movement modes, hull-down status, pilot wounds, and fog.
 */
function buildWeaponAttackSession(options: {
  readonly units: readonly IGameUnit[];
  readonly placements: readonly IUnitPlacement[];
  readonly mapRadius?: number;
  readonly fogOfWar?: boolean;
}): IGameSession {
  let session = createGameSession(
    {
      mapRadius: options.mapRadius ?? 12,
      turnLimit: 30,
      victoryConditions: ['destroy_all'],
      optionalRules: [],
      ...(options.fogOfWar ? { fogOfWar: true } : {}),
    },
    options.units,
    {
      id: 'match-p2p-attack',
      createdAt: FIXED_TIMESTAMP,
      hostPeerId: HOST_PEER,
      guestPeerId: GUEST_PEER,
      sideOwners: {
        [GameSide.Player]: HOST_PEER,
        [GameSide.Opponent]: GUEST_PEER,
      },
    },
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session, GameSide.Player, () => 6);
  session = advancePhase(session); // Initiative -> Movement

  for (const placement of options.placements) {
    const current = session.currentState.units[placement.id];
    const movementType = placement.movementType ?? MovementType.Stationary;
    const hexesMoved = placement.hexesMoved ?? 0;
    session = declareMovement(
      session,
      placement.id,
      current.position,
      placement.position,
      placement.facing,
      movementType,
      hexesMoved,
      movementType === MovementType.Walk ? 1 : 0,
      [placement.position],
      {
        hexesMoved,
        ...(placement.hullDown ? { hullDownEntryAttempt: true } : {}),
      },
    );
    session = lockMovement(session, placement.id);

    if (placement.pilotWounds && placement.pilotWounds > 0) {
      session = appendEvent(
        session,
        createPilotHitEvent({
          gameId: session.id,
          sequence: session.events.length,
          turn: session.currentState.turn,
          phase: session.currentState.phase,
          unitId: placement.id,
          wounds: placement.pilotWounds,
          totalWounds: placement.pilotWounds,
          source: 'head_hit',
          consciousnessCheckRequired: false,
        }),
      );
    }

    if (placement.destroyed) {
      session = appendEvent(
        session,
        createUnitDestroyedEvent(
          session.id,
          session.events.length,
          session.currentState.turn,
          session.currentState.phase,
          placement.id,
          'ct_destroyed',
        ),
      );
    }
  }

  return advancePhase(session); // Movement -> WeaponAttack
}

function defaultUnits(): readonly IGameUnit[] {
  return [
    makeMechUnit('host-0', 'Wasp', GameSide.Player),
    makeMechUnit('guest-0', 'Cicada', GameSide.Opponent),
  ];
}

describe('P2P translateDeclareAttack authoritative combat derivation (F5)', () => {
  it('derives real Medium and Long range brackets and matches declareInteractiveSessionAttackGroup', () => {
    const grid = makeGrid(12);
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['guest-0', [mediumLaser()]],
    ]);

    // Medium range (5 hexes for Medium Laser 3/6/9 -> +2 range mod, TN = 4 + 2 = 6).
    const mediumSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 5 }, facing: Facing.North },
      ],
    });
    const intent = buildDeclareAttackIntent(GUEST_PEER, {
      attackerId: 'guest-0',
      targetId: 'host-0',
      weapons: ['ml-1'],
      toHitNumber: 2, // forged client value must be ignored
    });

    const result = translateIntentToEvents(intent, mediumSession, {
      grid,
      weaponsByUnit,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.events.map((e) => e.type)).toEqual([
      GameEventType.AttackDeclared,
      GameEventType.AttackLocked,
    ]);
    const declared = result.events[0].payload as IAttackDeclaredPayload;
    expect(declared.range).toBe(RangeBracket.Medium);
    expect(declared.toHitNumber).toBe(6);

    const expectedSession = declareInteractiveSessionAttackGroup({
      session: mediumSession,
      weaponsByUnit,
      attackerId: 'guest-0',
      targetId: 'host-0',
      weaponIds: ['ml-1'],
      grid,
      targetHex: { q: 0, r: 5 },
    });
    const expectedDeclared = expectedSession.events[mediumSession.events.length]
      .payload as IAttackDeclaredPayload;
    expect(declared).toEqual(expectedDeclared);

    // Long range (8 hexes for Medium Laser 3/6/9 -> +4 range mod, TN = 4 + 4 = 8).
    const longSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 8 }, facing: Facing.North },
      ],
    });
    const longResult = translateIntentToEvents(intent, longSession, {
      grid,
      weaponsByUnit,
    });
    expect(longResult.ok).toBe(true);
    if (!longResult.ok) return;
    const longDeclared = longResult.events[0].payload as IAttackDeclaredPayload;
    expect(longDeclared.range).toBe(RangeBracket.Long);
    expect(longDeclared.toHitNumber).toBe(8);
  });

  it('rejects out-of-range, out-of-arc, same-hex, and blocked-LOS attacks without emitting events', () => {
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['guest-0', [mediumLaser()]],
    ]);
    const intent = buildDeclareAttackIntent(GUEST_PEER, {
      attackerId: 'guest-0',
      targetId: 'host-0',
      weapons: ['ml-1'],
      toHitNumber: 4,
    });

    // Out of range: 10 hexes for Medium Laser (max 9).
    const outOfRangeSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 10 }, facing: Facing.North },
      ],
    });
    const outOfRange = translateIntentToEvents(intent, outOfRangeSession, {
      grid: makeGrid(12),
      weaponsByUnit,
    });
    expect(outOfRange).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });

    // Out of arc: guest-0 faces North while host-0 is directly South.
    const outOfArcSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.North },
        { id: 'host-0', position: { q: 0, r: 3 }, facing: Facing.North },
      ],
    });
    const outOfArc = translateIntentToEvents(intent, outOfArcSession, {
      grid: makeGrid(12),
      weaponsByUnit,
    });
    expect(outOfArc).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });

    // Same hex: range 0.
    const sameHexSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 0 }, facing: Facing.North },
      ],
    });
    const sameHex = translateIntentToEvents(intent, sameHexSession, {
      grid: makeGrid(12),
      weaponsByUnit,
    });
    expect(sameHex).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });

    // Blocked LOS: level-3 hill at (0, 2) between (0, 0) and (0, 4).
    const blockedGrid = makeGrid(12, [{ coord: { q: 0, r: 2 }, elevation: 3 }]);
    const blockedLosSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 4 }, facing: Facing.North },
      ],
    });
    const blockedLos = translateIntentToEvents(intent, blockedLosSession, {
      grid: blockedGrid,
      weaponsByUnit,
    });
    expect(blockedLos).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });
  });

  it('applies intervening woods, target-hex woods, Mek partial cover, vehicle cover exclusion, and hull-down defaults', () => {
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['guest-0', [mediumLaser()]],
    ]);
    const intent = buildDeclareAttackIntent(GUEST_PEER, {
      attackerId: 'guest-0',
      targetId: 'host-0',
      weapons: ['ml-1'],
      toHitNumber: 4,
    });

    // Intervening light woods at (0, 1) (+1) + target heavy woods at (0, 3) (+2) -> 4 + 1 + 2 = 7.
    const woodsGrid = makeGrid(10, [
      {
        coord: { q: 0, r: 1 },
        terrain: TerrainType.LightWoods,
      },
      {
        coord: { q: 0, r: 3 },
        terrain: TerrainType.HeavyWoods,
      },
    ]);
    const woodsSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 3 }, facing: Facing.North },
      ],
    });
    const woodsResult = translateIntentToEvents(intent, woodsSession, {
      grid: woodsGrid,
      weaponsByUnit,
    });
    expect(woodsResult.ok).toBe(true);
    if (!woodsResult.ok) return;
    expect(
      (woodsResult.events[0].payload as IAttackDeclaredPayload).toHitNumber,
    ).toBe(7);

    // Partial cover from adjacent level-1 hill at (0, 2) for target at (0, 3):
    // Mek gets +1 partial cover (TN = 5); tracked CombatVehicle gets +0 (TN = 4).
    const coverGrid = makeGrid(10, [{ coord: { q: 0, r: 2 }, elevation: 1 }]);
    const mekCoverSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 3 }, facing: Facing.North },
      ],
    });
    const mekCover = translateIntentToEvents(intent, mekCoverSession, {
      grid: coverGrid,
      weaponsByUnit,
    });
    expect(mekCover.ok).toBe(true);
    if (!mekCover.ok) return;
    expect(
      (mekCover.events[0].payload as IAttackDeclaredPayload).toHitNumber,
    ).toBe(5);

    const vehicleCoverSession = buildWeaponAttackSession({
      units: [
        makeVehicleUnit('host-0', 'Scorpion', GameSide.Player),
        makeMechUnit('guest-0', 'Cicada', GameSide.Opponent),
      ],
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 3 }, facing: Facing.North },
      ],
    });
    const vehicleCover = translateIntentToEvents(intent, vehicleCoverSession, {
      // The hill reaches the vehicle's top.
      grid: makeGrid(10, [
        { coord: { q: 0, r: 2 }, elevation: 1 },
        { coord: { q: 0, r: 3 }, elevation: 1 },
      ]),
      weaponsByUnit,
    });
    expect(vehicleCover.ok).toBe(true);
    if (!vehicleCover.ok) return;
    expect(
      (vehicleCover.events[0].payload as IAttackDeclaredPayload).toHitNumber,
    ).toBe(4);

    // Hull-down Mek behind level-1 hill -> MekStation v1 default +2 replaces +1 partial cover (TN = 6).
    // Hull-down Mek in open clear terrain -> +0 (TN = 4).
    const hullDownCoverSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        {
          id: 'host-0',
          position: { q: 0, r: 3 },
          facing: Facing.North,
          hullDown: true,
        },
      ],
    });
    const hullDownWithCover = translateIntentToEvents(
      intent,
      hullDownCoverSession,
      {
        grid: coverGrid,
        weaponsByUnit,
      },
    );
    expect(hullDownWithCover.ok).toBe(true);
    if (!hullDownWithCover.ok) return;
    expect(
      (hullDownWithCover.events[0].payload as IAttackDeclaredPayload)
        .toHitNumber,
    ).toBe(6);

    const hullDownOpen = translateIntentToEvents(intent, hullDownCoverSession, {
      grid: makeGrid(10),
      weaponsByUnit,
    });
    expect(hullDownOpen.ok).toBe(true);
    if (!hullDownOpen.ok) return;
    expect(
      (hullDownOpen.events[0].payload as IAttackDeclaredPayload).toHitNumber,
    ).toBe(4);
  });

  it('rejects a guest request containing a destroyed installation without silently firing the intact sibling', () => {
    const source = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 2 }, facing: Facing.North },
      ],
    });
    const session = appendEvent(
      source,
      createCriticalHitResolvedEvent({
        gameId: source.id,
        sequence: source.events.length,
        turn: source.currentState.turn,
        phase: source.currentState.phase,
        unitId: 'guest-0',
        location: 'right_arm',
        slotIndex: 0,
        componentType: 'weapon',
        componentName: 'Medium Laser',
        effect: 'Weapon destroyed',
        destroyed: true,
        weaponId: 'ml-1',
      }),
    );
    const authority = {
      grid: makeGrid(5),
      weaponsByUnit: new Map([
        ['guest-0', [mediumLaser(), mediumLaser('ml-2')]],
      ]),
    };
    const attempt = (weapons: string[]) =>
      translateIntentToEvents(
        buildDeclareAttackIntent(GUEST_PEER, {
          attackerId: 'guest-0',
          targetId: 'host-0',
          weapons,
          toHitNumber: 2,
        }),
        session,
        authority,
      );
    expect(attempt(['ml-1', 'ml-2'])).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });
    expect(attempt(['ml-2']).ok).toBe(true);
  });

  it('uses real actor/unit facts and ignores client-supplied outcomes and duplicate weapon picks', () => {
    const grid = makeGrid(12);
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['guest-0', [mediumLaser(), lrm10()]],
    ]);

    // Attacker walked (+1) + 1 pilot wound (+1 MekStation v1 default), target moved 3 hexes (+1),
    // range 5 hexes = Medium range (+2) for Medium Laser -> 4 + 1 + 1 + 1 + 2 = 9.
    const session = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        {
          id: 'guest-0',
          position: { q: 0, r: 0 },
          facing: Facing.South,
          movementType: MovementType.Walk,
          hexesMoved: 1,
          pilotWounds: 1,
        },
        {
          id: 'host-0',
          position: { q: 0, r: 5 },
          facing: Facing.North,
          movementType: MovementType.Walk,
          hexesMoved: 3,
        },
      ],
    });

    const forgedIntent = buildDeclareAttackIntent(GUEST_PEER, {
      attackerId: 'guest-0',
      targetId: 'host-0',
      weapons: ['ml-1'],
      toHitNumber: 2,
      weaponAttacks: [
        {
          weaponId: 'ml-1',
          weaponName: 'Forged Railgun',
          damage: 999,
          heat: 0,
          toHitNumber: 2,
        },
      ],
    });

    const result = translateIntentToEvents(forgedIntent, session, {
      grid,
      weaponsByUnit,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const declared = result.events[0].payload as IAttackDeclaredPayload;
    expect(declared.toHitNumber).toBe(9);
    expect(declared.range).toBe(RangeBracket.Medium);
    expect(declared.weaponAttacks?.[0]).toMatchObject({
      weaponId: 'ml-1',
      weaponName: 'Medium Laser',
      damage: 5,
      heat: 3,
      rangeBracket: RangeBracket.Medium,
      toHitNumber: 9,
    });

    // Duplicate weapon IDs in a single intent must be rejected.
    const dupIntent = buildDeclareAttackIntent(GUEST_PEER, {
      attackerId: 'guest-0',
      targetId: 'host-0',
      weapons: ['ml-1', 'ml-1'],
      toHitNumber: 4,
    });
    const dupResult = translateIntentToEvents(dupIntent, session, {
      grid,
      weaponsByUnit,
    });
    expect(dupResult).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });

    // Inoperable (destroyed) attacker cannot declare attacks.
    const destroyedAttackerSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        {
          id: 'guest-0',
          position: { q: 0, r: 0 },
          facing: Facing.South,
          destroyed: true,
        },
        { id: 'host-0', position: { q: 0, r: 3 }, facing: Facing.North },
      ],
    });
    const destroyedAttacker = translateIntentToEvents(
      buildDeclareAttackIntent(GUEST_PEER, {
        attackerId: 'guest-0',
        targetId: 'host-0',
        weapons: ['ml-1'],
        toHitNumber: 4,
      }),
      destroyedAttackerSession,
      { grid, weaponsByUnit },
    );
    expect(destroyedAttacker).toMatchObject({
      ok: false,
      reason: 'unsupported-intent',
    });
  });

  it('refuses fog-hidden targets without leaking alive/destroyed/existence/range/LOS state, while allowing visible targets', () => {
    const blockedGrid = makeGrid(14, [{ coord: { q: 0, r: 2 }, elevation: 3 }]);
    const clearGrid = makeGrid(14);
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['guest-0', [mediumLaser(), lrm10()]],
    ]);

    const aliveHiddenSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 4 }, facing: Facing.North },
      ],
      mapRadius: 14,
      fogOfWar: true,
    });
    const destroyedHiddenSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        {
          id: 'host-0',
          position: { q: 0, r: 4 },
          facing: Facing.North,
          destroyed: true,
        },
      ],
      mapRadius: 14,
      fogOfWar: true,
    });
    const beyondSensorSession = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 12 }, facing: Facing.North },
      ],
      mapRadius: 14,
      fogOfWar: true,
    });

    const attackHost = buildDeclareAttackIntent(GUEST_PEER, {
      attackerId: 'guest-0',
      targetId: 'host-0',
      weapons: ['lrm-10'],
      toHitNumber: 4,
    });
    const attackMissing = buildDeclareAttackIntent(GUEST_PEER, {
      attackerId: 'guest-0',
      targetId: 'nonexistent-enemy',
      weapons: ['lrm-10'],
      toHitNumber: 4,
    });

    const aliveHidden = translateIntentToEvents(
      attackHost,
      aliveHiddenSession,
      {
        grid: blockedGrid,
        weaponsByUnit,
      },
    );
    const destroyedHidden = translateIntentToEvents(
      attackHost,
      destroyedHiddenSession,
      { grid: blockedGrid, weaponsByUnit },
    );
    const missingUnderFog = translateIntentToEvents(
      attackMissing,
      aliveHiddenSession,
      { grid: blockedGrid, weaponsByUnit },
    );
    const beyondSensor = translateIntentToEvents(
      attackHost,
      beyondSensorSession,
      { grid: clearGrid, weaponsByUnit },
    );

    const expectedFogRejection = {
      ok: false,
      reason: 'unsupported-intent',
      detail: 'Target is not currently visible',
    };
    expect(aliveHidden).toEqual(expectedFogRejection);
    expect(destroyedHidden).toEqual(expectedFogRejection);
    expect(missingUnderFog).toEqual(expectedFogRejection);
    expect(beyondSensor).toEqual(expectedFogRejection);

    // Visible enemy (within sensor range 10 and clear LOS) under fog succeeds.
    const visibleResult = translateIntentToEvents(
      buildDeclareAttackIntent(GUEST_PEER, {
        attackerId: 'guest-0',
        targetId: 'host-0',
        weapons: ['ml-1'],
        toHitNumber: 4,
      }),
      aliveHiddenSession,
      { grid: clearGrid, weaponsByUnit },
    );
    expect(visibleResult.ok).toBe(true);
    if (!visibleResult.ok) return;
    expect(visibleResult.events.map((e) => e.type)).toEqual([
      GameEventType.AttackDeclared,
      GameEventType.AttackLocked,
    ]);
    expect(
      (visibleResult.events[0].payload as IAttackDeclaredPayload).range,
    ).toBe(RangeBracket.Medium);
  });

  it('explicitly rejects when host grid authority is absent and accepts legacy movementGrid compatibility', () => {
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['guest-0', [mediumLaser()]],
    ]);
    const session = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 5 }, facing: Facing.North },
      ],
    });
    const intent = buildDeclareAttackIntent(GUEST_PEER, {
      attackerId: 'guest-0',
      targetId: 'host-0',
      weapons: ['ml-1'],
      toHitNumber: 4,
    });

    // Missing authority entirely -> safe explicit rejection.
    expect(translateIntentToEvents(intent, session)).toEqual({
      ok: false,
      reason: 'unsupported-intent',
      detail: 'Host weapon authority is unavailable',
    });

    // Weapons provided without grid -> safe explicit rejection (no hardcoded fallback).
    expect(translateIntentToEvents(intent, session, { weaponsByUnit })).toEqual(
      {
        ok: false,
        reason: 'unsupported-intent',
        detail: 'Host grid authority is unavailable',
      },
    );

    // Legacy `movementGrid` field continues to provide host grid authority.
    const legacyAuthority: IIntentTranslationAuthorityContext = {
      movementGrid: makeGrid(12),
      weaponsByUnit,
    };
    const legacyResult = translateIntentToEvents(
      intent,
      session,
      legacyAuthority,
    );
    expect(legacyResult.ok).toBe(true);
    if (!legacyResult.ok) return;
    expect(
      (legacyResult.events[0].payload as IAttackDeclaredPayload).range,
    ).toBe(RangeBracket.Medium);
  });

  it('routes valid and rejected attack intents cleanly through createHostIntentRouter', () => {
    const grid = makeGrid(12, [{ coord: { q: 0, r: 2 }, elevation: 1 }]);
    const weaponsByUnit = new Map<string, readonly IWeapon[]>([
      ['guest-0', [mediumLaser()]],
    ]);
    let session = buildWeaponAttackSession({
      units: defaultUnits(),
      placements: [
        { id: 'guest-0', position: { q: 0, r: 0 }, facing: Facing.South },
        { id: 'host-0', position: { q: 0, r: 3 }, facing: Facing.North },
      ],
    });

    const appended: IGameEvent[] = [];
    const rejections: Array<{ reason: string; detail?: string }> = [];
    // First: invalid out-of-range attack (missing weapon or out of range) is rejected without locking.
    const blockedGrid = makeGrid(12, [{ coord: { q: 0, r: 2 }, elevation: 3 }]);
    let currentGrid = blockedGrid;
    const router = createHostIntentRouter({
      getSession: () => session,
      getTranslationAuthority: () => ({ grid: currentGrid, weaponsByUnit }),
      appendEvent: (event) => {
        appended.push(event);
        session = appendEvent(session, event);
      },
      concede: () => undefined,
      stand: () => undefined,
      goProne: () => undefined,
      changeAltitude: () => undefined,
      activateMovementEnhancement: () => undefined,
      advancePhase: () => undefined,
      broadcastRejection: (rejection) => {
        rejections.push({
          reason: String(rejection.reason),
          detail: rejection.detail,
        });
      },
    });

    const rejected = router.handleIntent(
      buildDeclareAttackIntent(GUEST_PEER, {
        attackerId: 'guest-0',
        targetId: 'host-0',
        weapons: ['ml-1'],
        toHitNumber: 2,
      }),
    );
    expect(rejected).toMatchObject({
      outcome: 'rejected',
      reason: 'unsupported-intent',
    });
    expect(appended).toEqual([]);
    expect(rejections).toHaveLength(1);
    expect(session.currentState.units['guest-0'].lockState).toBe(
      LockState.Pending,
    );

    // Next: valid attack behind level-1 hill partial cover (+1 -> TN 5) succeeds and locks.
    currentGrid = grid;
    const applied = router.handleIntent(
      buildDeclareAttackIntent(GUEST_PEER, {
        attackerId: 'guest-0',
        targetId: 'host-0',
        weapons: ['ml-1'],
        toHitNumber: 2,
      }),
    );
    expect(applied.outcome).toBe('applied');
    expect(rejections).toHaveLength(1);
    expect(appended.map((e) => e.type)).toEqual([
      GameEventType.AttackDeclared,
      GameEventType.AttackLocked,
    ]);
    expect((appended[0].payload as IAttackDeclaredPayload).toHitNumber).toBe(5);
    expect(session.currentState.units['guest-0'].lockState).toBe(
      LockState.Locked,
    );
  });
});
