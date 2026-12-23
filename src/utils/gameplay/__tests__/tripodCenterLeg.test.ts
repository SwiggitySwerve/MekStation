/**
 * Tripod BattleMech center-leg hit location, internal structure, damage transfer,
 * criticals, PSR, and movement parity tests.
 *
 * Rules oracle: pinned MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587
 * - `TripodMek.java:63-68` (9 locations including Center Leg, 6 crit slots)
 * - `TripodMek.java:101-103` (`locationIsLeg` includes LOC_CENTER_LEG)
 * - `TripodMek.java:263-273` (`setInternal` sets center leg IS = leg IS)
 * - `TripodMek.java:294-315` (center-leg actuator PSRs)
 * - `TripodMek.java:354-374` (`canGoHullDown` / `cannotStandUpFromHullDown` check CL)
 * - `TripodMek.java:396-591` (normal hit location tables: Front/Rear 1d6, Left 1d6+1, Right 1d6-1)
 * - `TripodMek.java:673-722` (kick hit location tables)
 * - `Mek.java:491`, `Mek.java:3155` (`LOC_CENTER_LEG` transfers damage to `LOC_CENTER_TORSO`)
 * - `Mek.java:1410-1432` (`hasHipCrit` / `legHasHipCrit` over all intact legs)
 * - `Entity.java:9083-9089` (1-leg + 2-arms stand-up block is BipedMek-only)
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  CombatLocation,
  CombatLocationValues,
  IAttackDeclaredPayload,
  IGameEvent,
  IGameState,
  IUnitGameState,
  IWeaponAttack,
} from '@/types/gameplay';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';
import { resolveWeaponHit as resolveRunnerWeaponHit } from '@/simulation/runner/phases/weaponAttackHitResolution';
import { runnerConstruction } from '@/simulation/runner/SimulationRunner.nativeUnits';
import {
  ActuatorType,
  MechLocation,
} from '@/types/construction/MechConfigurationSystem';
import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import {
  combatLocationToMechLocation,
  Facing,
  FiringArc,
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
  getTransferCombatLocation,
  getTransferLocation,
  isLimbLocation,
  LockState,
  MovementType,
  PSRTrigger,
  RangeBracket,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  applyActuatorHit,
  asCombatLocation,
} from '@/utils/gameplay/criticalHitResolution/actuatorEffects';
import { rollCriticalHits } from '@/utils/gameplay/criticalHitResolution/selection';
import {
  applyDamageWithTransfer,
  createDamageState,
} from '@/utils/gameplay/damage';
import { resolveWeaponHit as resolveSessionWeaponHit } from '@/utils/gameplay/gameSessionAttackResolution.hit';
import {
  advancePhase,
  createGameSession,
  declareAttack,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSessionCore';
import { baseGameUnit } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import {
  createDiceRoll,
  determineHitLocation,
  determineHitLocationFromRoll,
  determineKickLocation,
  getLocationDisplayName,
  isLegLocation,
} from '@/utils/gameplay/hitLocation';
import {
  getProneHullDownEntryCost,
  HULL_DOWN_DESTROYED_SUPPORT_LOCATION_MP_PENALTY,
  hullDownSupportDestroyedReason,
} from '@/utils/gameplay/movement/hullDownExit';
import { planRunningWithDamagePSR } from '@/utils/gameplay/movement/runningDamagePsr';
import { determinePhysicalHitLocation } from '@/utils/gameplay/physicalAttacks/resolution';
import { destroyedLegAndArmsStandBlock } from '@/utils/gameplay/standUpRules';

const catalog = getNodeCanonicalUnitService();

function loadCatalogUnit(id: string) {
  const unit = catalog.getByIdSync(id);
  if (!unit) throw new Error(`Missing catalog fixture: ${id}`);
  return unit;
}

function scriptedD6(values: readonly number[]): () => number {
  let index = 0;
  return () => {
    if (index >= values.length) {
      throw new Error(`Scripted roller exhausted after ${values.length} rolls`);
    }
    return values[index++];
  };
}

describe('Tripod center-leg location metadata and transfer', () => {
  it('recognizes center_leg as a leg, limb, and MechLocation.CENTER_LEG', () => {
    expect(isLegLocation('center_leg')).toBe(true);
    expect(isLimbLocation(MechLocation.CENTER_LEG)).toBe(true);
    expect(combatLocationToMechLocation('center_leg')).toBe(
      MechLocation.CENTER_LEG,
    );
    expect(getLocationDisplayName('center_leg')).toBe('Center Leg');
    expect(asCombatLocation('center_leg')).toBe('center_leg');
  });

  it('transfers center_leg overflow damage to center_torso (Mek.java:491,3155)', () => {
    expect(getTransferCombatLocation('center_leg')).toBe('center_torso');
    expect(getTransferLocation(MechLocation.CENTER_LEG)).toBe(
      MechLocation.CENTER_TORSO,
    );
  });
});

describe('Tripod hit location tables (TripodMek.java:396-722)', () => {
  it.each([
    [1, 'right_leg'],
    [2, 'right_leg'],
    [3, 'center_leg'],
    [4, 'center_leg'],
    [5, 'left_leg'],
    [6, 'left_leg'],
  ] as const)(
    'Front and Rear arcs map leg-slot rolls (5 and 9) with 1d6=%i -> %s',
    (legDie, expected) => {
      for (const arc of [FiringArc.Front, FiringArc.Rear]) {
        for (const [d1, d2] of [
          [2, 3], // 5
          [4, 5], // 9
        ] as const) {
          const res = determineHitLocation(arc, scriptedD6([d1, d2, legDie]), {
            isTripod: true,
          });
          expect(res.location).toBe(expected);
        }
      }
    },
  );

  it.each([
    [1, 'right_leg'],
    [2, 'center_leg'],
    [3, 'center_leg'],
    [4, 'left_leg'],
    [5, 'left_leg'],
    [6, 'left_leg'],
  ] as const)(
    'Left arc maps leg-slot rolls (3, 6, 11) with 1d6+1 (d6=%i -> %s)',
    (legDie, expected) => {
      for (const [d1, d2] of [
        [1, 2], // 3
        [3, 3], // 6
        [5, 6], // 11
      ] as const) {
        const res = determineHitLocation(
          FiringArc.Left,
          scriptedD6([d1, d2, legDie]),
          { isTripod: true },
        );
        expect(res.location).toBe(expected);
      }
    },
  );

  it.each([
    [1, 'right_leg'],
    [2, 'right_leg'],
    [3, 'right_leg'],
    [4, 'center_leg'],
    [5, 'center_leg'],
    [6, 'left_leg'],
  ] as const)(
    'Right arc maps leg-slot rolls (3, 6, 11) with 1d6-1 (d6=%i -> %s)',
    (legDie, expected) => {
      for (const [d1, d2] of [
        [1, 2], // 3
        [3, 3], // 6
        [5, 6], // 11
      ] as const) {
        const res = determineHitLocation(
          FiringArc.Right,
          scriptedD6([d1, d2, legDie]),
          { isTripod: true },
        );
        expect(res.location).toBe(expected);
      }
    },
  );

  it('produces exact analytic leg-hit distributions across all 216 (d1,d2,legDie) triples per arc', () => {
    const countArc = (arc: FiringArc) => {
      const counts = new Map<CombatLocation, number>();
      for (let d1 = 1; d1 <= 6; d1++) {
        for (let d2 = 1; d2 <= 6; d2++) {
          for (let legDie = 1; legDie <= 6; legDie++) {
            const res = determineHitLocationFromRoll(
              arc,
              createDiceRoll(d1, d2),
              { isTripod: true, tripodLegRoll: legDie },
            );
            counts.set(res.location, (counts.get(res.location) ?? 0) + 1);
          }
        }
      }
      return counts;
    };

    // Front & Rear: 5 (4/36) + 9 (4/36) = 8/36 leg slots -> 48/216 total, split 16/16/16.
    for (const arc of [FiringArc.Front, FiringArc.Rear]) {
      const counts = countArc(arc);
      expect(counts.get('right_leg')).toBe(16);
      expect(counts.get('center_leg')).toBe(16);
      expect(counts.get('left_leg')).toBe(16);
    }

    // Left: 3 (2/36) + 6 (5/36) + 11 (2/36) = 9/36 leg slots -> 54/216 total, split 9 RL / 18 CL / 27 LL.
    const leftCounts = countArc(FiringArc.Left);
    expect(leftCounts.get('right_leg')).toBe(9);
    expect(leftCounts.get('center_leg')).toBe(18);
    expect(leftCounts.get('left_leg')).toBe(27);

    // Right: 9/36 leg slots -> 54/216 total, split 27 RL / 18 CL / 9 LL.
    const rightCounts = countArc(FiringArc.Right);
    expect(rightCounts.get('right_leg')).toBe(27);
    expect(rightCounts.get('center_leg')).toBe(18);
    expect(rightCounts.get('left_leg')).toBe(9);
  });

  it('does not consume an extra die for non-leg tripod rolls or for biped leg rolls', () => {
    // Tripod non-leg roll (Front 7 -> CT) consumes exactly 2 dice.
    let tripodRolls = 0;
    const tripodRes = determineHitLocation(
      FiringArc.Front,
      () => {
        tripodRolls++;
        return tripodRolls === 1 ? 3 : 4;
      },
      { isTripod: true },
    );
    expect(tripodRes.location).toBe('center_torso');
    expect(tripodRolls).toBe(2);

    // Biped leg roll (Front 5 -> RL) consumes exactly 2 dice.
    let bipedRolls = 0;
    const bipedRes = determineHitLocation(FiringArc.Front, () => {
      bipedRolls++;
      return bipedRolls === 1 ? 2 : 3;
    });
    expect(bipedRes.location).toBe('right_leg');
    expect(bipedRolls).toBe(2);
  });

  it('redirects hull-down front-arc tripod leg hits to center_torso', () => {
    const res = determineHitLocation(FiringArc.Front, scriptedD6([2, 3]), {
      isTripod: true,
      hullDown: true,
    });
    expect(res.location).toBe('center_torso');
  });

  it('resolves tripod kick hit locations per arc (TripodMek.java:673-722)', () => {
    expect(
      determineKickLocation(scriptedD6([3]), {
        isTripod: true,
        arc: FiringArc.Front,
      }).location,
    ).toBe('center_leg');
    expect(
      determineKickLocation(scriptedD6([2]), {
        isTripod: true,
        arc: FiringArc.Left,
      }).location,
    ).toBe('center_leg');
    expect(
      determineKickLocation(scriptedD6([5]), {
        isTripod: true,
        arc: FiringArc.Right,
      }).location,
    ).toBe('center_leg');
    expect(
      determinePhysicalHitLocation('kick', scriptedD6([4]), {
        isTripod: true,
        arc: FiringArc.Front,
      }),
    ).toBe('center_leg');
  });
});

describe('Tripod hydration, center-leg internal structure, and combat damage', () => {
  it('sets isTripod=true and gives center_leg IS equal to leg IS on both engine paths', () => {
    const ares = loadCatalogUnit('ares-ars-v1-zeus'); // 135t Tripod
    const battleTripod = loadCatalogUnit('battle-tripod-r-h3l-2x'); // 60t Tripod
    const goliath = loadCatalogUnit('goliath-gol-1h'); // 80t Quad (control)

    for (const unit of [ares, battleTripod]) {
      const adapted = adaptUnitFromData(unit);
      expect(adapted.isTripod).toBe(true);
      expect(adapted.structure.center_leg).toBeGreaterThan(0);
      expect(adapted.structure.center_leg).toBe(adapted.structure.left_leg);
      expect(adapted.structure.center_leg).toBe(adapted.structure.right_leg);

      const hydrated = runnerConstruction({
        runnerUnitId: 'tripod-1',
        side: GameSide.Opponent,
        position: { q: 1, r: 0 },
        fullUnit: unit,
        aiWeapons: [],
      }).state;
      expect(hydrated.isTripod).toBe(true);
      expect(hydrated.structure.center_leg).toBeGreaterThan(0);
      expect(hydrated.structure.center_leg).toBe(hydrated.structure.left_leg);
      expect(hydrated.structure.center_leg).toBe(hydrated.structure.right_leg);
    }

    // Control: non-tripod must not get isTripod or center_leg structure.
    const adaptedQuad = adaptUnitFromData(goliath);
    expect(adaptedQuad.isTripod).toBeUndefined();
    expect(adaptedQuad.structure.center_leg).toBeUndefined();

    const hydratedQuad = runnerConstruction({
      runnerUnitId: 'quad-1',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      fullUnit: goliath,
      aiWeapons: [],
    }).state;
    expect(hydratedQuad.isTripod).toBeUndefined();
    expect(hydratedQuad.structure.center_leg).toBeUndefined();
  });

  // Leg IS per tonnage from the structure table (TripodMek.java:263-273 uses
  // the leg value for the center leg), including the superheavy 125t/135t rows.
  it.each([
    ['scout-tripod-r-h3l-1x', 30, 7],
    ['battle-tripod-r-h3l-2x', 60, 14],
    ['triskelion-trk-4v', 75, 16],
    ['harvester-tripod-r-h3l-3x', 90, 19],
    ['poseidon-psd-v2', 125, 26],
    ['ares-ars-v1-zeus', 135, 28],
  ])(
    '%s (%it) gets center_leg IS %i through the structure owner on every path',
    (id, tonnage, legStructure) => {
      const unit = loadCatalogUnit(id);
      expect(unit.tonnage).toBe(tonnage);

      expect(adaptUnitFromData(unit).structure.center_leg).toBe(legStructure);
      const hydrated = runnerConstruction({
        runnerUnitId: 'tripod-1',
        side: GameSide.Opponent,
        position: { q: 1, r: 0 },
        fullUnit: unit,
        aiWeapons: [],
      }).state;
      expect(hydrated.structure.center_leg).toBe(legStructure);
      expect(
        createDamageState(tonnage, {} as CombatLocationValues, {} as never, {
          isTripod: true,
        }).structure.center_leg,
      ).toBe(legStructure);
    },
  );

  it('tripod takes a center-leg weapon hit in simulation runner, losing CL armor then structure, triggering LegDamage PSR, and transferring excess to CT', () => {
    const battleTripod = loadCatalogUnit('battle-tripod-r-h3l-2x'); // 60t Tripod
    const hydrated = runnerConstruction({
      runnerUnitId: 'target',
      side: GameSide.Opponent,
      position: { q: 1, r: 0 },
      fullUnit: battleTripod,
      aiWeapons: [],
    }).state;
    const clArmor = hydrated.armor.center_leg;
    const clStructure = hydrated.structure.center_leg;
    const ctArmorBefore = hydrated.armor.center_torso;
    expect(clArmor).toBeGreaterThan(0);
    expect(clStructure).toBe(14); // 60t leg IS

    const attacker: IUnitGameState = {
      ...hydrated,
      id: 'attacker',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      isTripod: undefined,
    };

    const initialState: IGameState = {
      gameId: 'tripod-runner-test',
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      activationIndex: 0,
      units: { attacker, target: hydrated },
      turnEvents: [],
    };

    // Hit 1 strips the CL armor and deals 4 IS to CL (triggers LegDamage PSR).
    // Ferro-Lamellor takes a fifth off the hit, rounded in the target's favour
    // (TWDamageManager.java:3492), so clArmor + 4 = 23 needs a 29-point shot.
    expect(battleTripod.armor?.type).toBe('FERRO_LAMELLOR');
    const weapon1: IWeapon = {
      id: 'heavy-gauss',
      name: 'Test Gun',
      damage: Math.ceil(((clArmor + 4) * 5) / 4),
      heat: 0,
      minRange: 0,
      shortRange: 5,
      mediumRange: 10,
      longRange: 15,
      ammoPerTon: -1,
      destroyed: false,
    };
    const events1: IGameEvent[] = [];
    // 2d6 = [2, 3] (5 -> leg slot), leg d6 = 3 (-> center_leg), crit trigger 2d6 = [2, 2] (4 -> no crit)
    const stateAfterHit1 = resolveRunnerWeaponHit({
      currentState: initialState,
      events: events1,
      gameId: 'tripod-runner-test',
      unitId: 'attacker',
      targetId: 'target',
      weaponId: weapon1.id,
      weapon: weapon1,
      attackRoll: 9,
      toHitNumber: 7,
      firingArc: 'front',
      partialCover: false,
      d6Roller: scriptedD6([2, 3, 3, 2, 2]),
      getOrSeedManifest: () => ({}),
    });

    const targetAfter1 = stateAfterHit1.units.target;
    expect(targetAfter1.armor.center_leg).toBe(0);
    expect(targetAfter1.structure.center_leg).toBe(clStructure - 4);
    expect(targetAfter1.destroyedLocations).not.toContain('center_leg');
    expect(
      targetAfter1.pendingPSRs?.some(
        (psr) => psr.reasonCode === PSRTrigger.LegDamage,
      ),
    ).toBe(true);

    // Hit 2: destroys remaining CL structure (clStructure - 4) + 5 overflow -> transfers 5 to center_torso!
    const weapon2: IWeapon = { ...weapon1, damage: clStructure - 4 + 5 };
    const events2: IGameEvent[] = [];
    const stateAfterHit2 = resolveRunnerWeaponHit({
      currentState: stateAfterHit1,
      events: events2,
      gameId: 'tripod-runner-test',
      unitId: 'attacker',
      targetId: 'target',
      weaponId: weapon2.id,
      weapon: weapon2,
      attackRoll: 9,
      toHitNumber: 7,
      firingArc: 'front',
      partialCover: false,
      d6Roller: scriptedD6([4, 5, 4]), // 2d6=9 -> leg slot, leg d6=4 -> center_leg
      getOrSeedManifest: () => ({}),
    });

    const targetAfter2 = stateAfterHit2.units.target;
    expect(targetAfter2.structure.center_leg).toBe(0);
    expect(targetAfter2.destroyedLocations).toContain('center_leg');
    // The torso's Ferro-Lamellor reduces the 5 transferred points to 4.
    expect(targetAfter2.armor.center_torso).toBe(ctArmorBefore - 4);
    expect(
      events2.some(
        (e) =>
          e.type === GameEventType.TransferDamage &&
          (e.payload as { fromLocation?: string; toLocation?: string })
            .fromLocation === 'center_leg' &&
          (e.payload as { toLocation?: string }).toLocation === 'center_torso',
      ),
    ).toBe(true);
  });

  it('tripod takes a center-leg weapon hit in interactive session path with combat seeds', () => {
    const ares = loadCatalogUnit('ares-ars-v1-zeus');
    const adaptedTarget = adaptUnitFromData(ares, { side: GameSide.Opponent });
    const [seededTarget] = gameUnitsWithAdaptedCombatSeeds(
      [
        baseGameUnit({
          id: 'target',
          side: GameSide.Opponent,
          unitType: UnitType.BATTLEMECH,
        }),
      ],
      [],
      [{ ...adaptedTarget, id: 'target' }],
    );

    const clArmor = seededTarget.armorByLocation?.center_leg ?? 0;
    const clStructure = seededTarget.structureByLocation?.center_leg ?? 0;
    expect(seededTarget.isTripod).toBe(true);
    expect(clArmor).toBe(56);
    expect(clStructure).toBeGreaterThan(0);

    const testWeapon: IWeaponAttack = {
      weaponId: 'test-cannon',
      weaponName: 'Test Cannon',
      damage: clArmor + 3,
      heat: 0,
      category: WeaponCategory.ENERGY,
      minRange: 0,
      shortRange: 3,
      mediumRange: 6,
      longRange: 9,
      isCluster: false,
    };

    let session = createGameSession(
      {
        mapRadius: 10,
        turnLimit: 0,
        victoryConditions: ['elimination'],
        optionalRules: [],
      },
      [
        baseGameUnit({ id: 'attacker', unitType: UnitType.BATTLEMECH }),
        seededTarget,
      ],
    );
    session = startGame(session, GameSide.Player);
    session = rollInitiative(session, GameSide.Player, () => 3);
    session = advancePhase(advancePhase(session));
    session = declareAttack(
      session,
      'attacker',
      'target',
      [testWeapon],
      3,
      RangeBracket.Short,
    );

    const attackDeclared = session.events.find(
      (e) => e.type === GameEventType.AttackDeclared,
    );
    const payload = attackDeclared?.payload as IAttackDeclaredPayload;

    // 1st call: locationRoll = 2+3=5 (leg slot). 2nd call (tripodLegRoll): d6=3 -> center_leg.
    // Remaining rolls for crit check: [2, 2] -> no crit.
    const rolls = [
      createDiceRoll(2, 3),
      createDiceRoll(3, 1),
      createDiceRoll(2, 2),
      createDiceRoll(2, 2),
    ];
    let idx = 0;
    const nextSession = resolveSessionWeaponHit({
      session,
      payload,
      attackerId: 'attacker',
      targetId: 'target',
      weaponId: testWeapon.weaponId,
      weaponName: testWeapon.weaponName,
      weaponData: {
        weaponId: testWeapon.weaponId,
        weaponName: testWeapon.weaponName,
        damage: testWeapon.damage,
        heat: testWeapon.heat,
      },
      attackRollTotal: 9,
      weaponToHitNumber: 7,
      firingArc: FiringArc.Front,
      arcString: 'front',
      ammoBinIdForResolved: null,
      targetState: session.currentState.units.target,
      turn: session.currentState.turn,
      diceRoller: () => rolls[idx++] ?? createDiceRoll(2, 2),
    });

    const targetAfter = nextSession.currentState.units.target;
    expect(targetAfter.armor.center_leg).toBe(0);
    expect(targetAfter.structure.center_leg).toBe(clStructure - 3);
    expect(
      nextSession.events.some(
        (e) =>
          e.type === GameEventType.PSRTriggered &&
          (e.payload as { reasonCode?: string }).reasonCode ===
            PSRTrigger.LegDamage,
      ),
    ).toBe(true);
  });

  it('partial cover absorbs a tripod center-leg hit as a miss', () => {
    const battleTripod = loadCatalogUnit('battle-tripod-r-h3l-2x');
    const hydrated = runnerConstruction({
      runnerUnitId: 'target',
      side: GameSide.Opponent,
      position: { q: 1, r: 0 },
      fullUnit: battleTripod,
      aiWeapons: [],
    }).state;
    const attacker: IUnitGameState = {
      ...hydrated,
      id: 'attacker',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      isTripod: undefined,
    };
    const state: IGameState = {
      gameId: 'tripod-cover-test',
      status: GameStatus.Active,
      turn: 1,
      phase: GamePhase.WeaponAttack,
      activationIndex: 0,
      units: { attacker, target: hydrated },
      turnEvents: [],
    };
    const events: IGameEvent[] = [];
    let rollsConsumed = 0;
    const dice = [2, 3, 3];
    const next = resolveRunnerWeaponHit({
      currentState: state,
      events,
      gameId: 'tripod-cover-test',
      unitId: 'attacker',
      targetId: 'target',
      weaponId: 'ml',
      weapon: {
        id: 'ml',
        name: 'Medium Laser',
        damage: 5,
        heat: 3,
        minRange: 0,
        shortRange: 3,
        mediumRange: 6,
        longRange: 9,
        ammoPerTon: -1,
        destroyed: false,
      },
      attackRoll: 9,
      toHitNumber: 7,
      firingArc: 'front',
      partialCover: true,
      d6Roller: () => dice[rollsConsumed++] ?? 1, // 5 -> leg slot, 3 -> center_leg -> absorbed by partial cover
      getOrSeedManifest: () => ({}),
    });
    expect(rollsConsumed).toBe(3);
    expect(next.units.target.armor.center_leg).toBe(hydrated.armor.center_leg);
    expect(
      events.some(
        (e) =>
          e.type === GameEventType.AttackResolved &&
          (e.payload as { hit?: boolean }).hit === false,
      ),
    ).toBe(true);
  });

  it('subsequent damage to an already-destroyed center_leg transfers directly to center_torso', () => {
    const { results } = applyDamageWithTransfer(
      {
        armor: {
          head: 9,
          center_torso: 20,
          center_torso_rear: 10,
          left_torso: 15,
          left_torso_rear: 8,
          right_torso: 15,
          right_torso_rear: 8,
          left_arm: 12,
          right_arm: 12,
          left_leg: 15,
          right_leg: 15,
          center_leg: 0,
        },
        rearArmor: { center_torso: 10, left_torso: 8, right_torso: 8 },
        structure: {
          head: 3,
          center_torso: 20,
          center_torso_rear: 20,
          left_torso: 14,
          left_torso_rear: 14,
          right_torso: 14,
          right_torso_rear: 14,
          left_arm: 10,
          right_arm: 10,
          left_leg: 14,
          right_leg: 14,
          center_leg: 0,
        },
        destroyedLocations: ['center_leg'],
        pilotWounds: 0,
        pilotConscious: true,
        destroyed: false,
      },
      'center_leg',
      10,
    );
    expect(results[0].transferLocation).toBe('center_torso');
    expect(results[1].location).toBe('center_torso');
    expect(results[1].armorDamage).toBe(10);
  });
});

describe('Tripod center-leg criticals, PSRs, and movement', () => {
  it('records center_leg actuator crits in actuatorsByLocation and emits PSR trigger', () => {
    const events: Parameters<typeof applyActuatorHit>[4] = [];
    const { updatedDamage } = applyActuatorHit(
      {
        slotIndex: 0,
        componentType: 'actuator',
        componentName: 'Hip',
        actuatorType: ActuatorType.HIP,
        destroyed: false,
      },
      'tripod-1',
      'center_leg',
      {
        engineHits: 0,
        gyroHits: 0,
        sensorHits: 0,
        lifeSupport: 0,
        cockpitHit: false,
        actuators: {},
        weaponsDestroyed: [],
        heatSinksDestroyed: 0,
        jumpJetsDestroyed: 0,
      },
      events,
    );

    expect(
      updatedDamage.actuatorsByLocation?.center_leg?.[ActuatorType.HIP],
    ).toBe(true);
    expect(events).toHaveLength(1);
    expect(events[0].type).toBe('psr_triggered');
  });

  it('blows off center_leg on a critical roll of 12', () => {
    const res = rollCriticalHits('center_leg', scriptedD6([6, 6]));
    expect(res.limbBlownOff).toBe(true);
    expect(res.criticalHits).toBe(0);
  });

  it('triggers RunningDamagedHip PSR when intact center_leg has a hip crit, and suppresses once center_leg is destroyed (Mek.java:1410-1432)', () => {
    const componentDamage = {
      engineHits: 0,
      gyroHits: 0,
      sensorHits: 0,
      lifeSupport: 0,
      cockpitHit: false,
      actuators: { [ActuatorType.HIP]: true },
      actuatorsByLocation: {
        center_leg: { [ActuatorType.HIP]: true },
      },
      weaponsDestroyed: [],
      heatSinksDestroyed: 0,
      jumpJetsDestroyed: 0,
    };

    const psrWhenIntact = planRunningWithDamagePSR({
      unitId: 'tripod-1',
      unit: { componentDamage, destroyedLocations: [] },
      movementType: MovementType.Run,
      steps: [{ kind: 'step', index: 0 }],
    });
    expect(psrWhenIntact?.reasonCode).toBe(PSRTrigger.RunningDamagedHip);

    const psrWhenDestroyed = planRunningWithDamagePSR({
      unitId: 'tripod-1',
      unit: { componentDamage, destroyedLocations: ['center_leg'] },
      movementType: MovementType.Run,
      steps: [{ kind: 'step', index: 0 }],
    });
    expect(psrWhenDestroyed).toBeUndefined();
  });

  it('counts center_leg damage and destruction for tripod prone hull-down entry (TripodMek.java:354-374)', () => {
    const capability = {
      walkMP: 4,
      runMP: 6,
      jumpMP: 0,
      standUpCapability: { standUpLegProfile: 'tripod' as const },
    };

    const damagedUnit = {
      prone: true,
      hullDown: false,
      destroyedLocations: [],
      componentDamage: {
        engineHits: 0,
        gyroHits: 0,
        sensorHits: 0,
        lifeSupport: 0,
        cockpitHit: false,
        actuators: { [ActuatorType.HIP]: true },
        actuatorsByLocation: {
          center_leg: {
            [ActuatorType.HIP]: true,
            [ActuatorType.FOOT]: true,
          },
        },
        weaponsDestroyed: [],
        heatSinksDestroyed: 0,
        jumpJetsDestroyed: 0,
      },
    };
    // Base 1 + 1 (hip) + 1 (foot) = 3 MP
    expect(getProneHullDownEntryCost(damagedUnit, capability)).toBe(3);

    const destroyedCLUnit = {
      prone: true,
      hullDown: false,
      destroyedLocations: ['center_leg'],
    };
    expect(getProneHullDownEntryCost(destroyedCLUnit, capability)).toBe(
      1 + HULL_DOWN_DESTROYED_SUPPORT_LOCATION_MP_PENALTY,
    );
    expect(
      hullDownSupportDestroyedReason(destroyedCLUnit, capability),
    ).not.toBeNull();
  });

  it('does not apply the biped-only 1-leg + 2-arms stand-up block to a tripod (Entity.java:9083-9089)', () => {
    const ares = loadCatalogUnit('ares-ars-v1-zeus');
    const tripod = runnerConstruction({
      runnerUnitId: 'tripod-1',
      side: GameSide.Player,
      position: { q: 0, r: 0 },
      fullUnit: ares,
      aiWeapons: [],
    }).state;
    const oneLegAndArmsDestroyed: IUnitGameState = {
      ...tripod,
      prone: true,
      destroyedLocations: ['left_leg', 'left_arm', 'right_arm'],
    };
    expect(
      destroyedLegAndArmsStandBlock(
        oneLegAndArmsDestroyed,
        UnitType.BATTLEMECH,
      ),
    ).toBeUndefined();
    expect(
      destroyedLegAndArmsStandBlock(
        {
          ...oneLegAndArmsDestroyed,
          destroyedLocations: ['center_leg', 'left_arm', 'right_arm'],
        },
        UnitType.BATTLEMECH,
      ),
    ).toBeUndefined();
  });
});
