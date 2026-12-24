import { describe, expect, it } from '@jest/globals';

import {
  Facing,
  GameSide,
  LockState,
  MovementType,
  type IMovementCapability,
  type IUnitGameState,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { InfantryArmorKit } from '@/types/unit/PersonnelInterfaces';
import { ProtoChassis } from '@/types/unit/ProtoMechInterfaces';
import { createAerospaceCombatState } from '@/utils/gameplay/aerospace/state';
import {
  createBattleArmorCombatState,
  killTrooper,
} from '@/utils/gameplay/battlearmor/state';
import { createInfantryCombatState } from '@/utils/gameplay/infantry/state';
import {
  isGroundedDropShipOccupant,
  isMovementOccupant,
  movementStackingDecision,
  type IMovementStackingUnit,
} from '@/utils/gameplay/movement/stacking';
import { createProtoMechCombatState } from '@/utils/gameplay/protomech/state';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';

function unitState(overrides: Partial<IUnitGameState> = {}): IUnitGameState {
  return {
    id: 'unit-1',
    side: GameSide.Player,
    position: { q: 0, r: 0 },
    facing: Facing.North,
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

function stackingUnit(
  overrides: Partial<IUnitGameState> = {},
  capability?: IMovementCapability,
): IMovementStackingUnit {
  return {
    unit: unitState(overrides),
    ...(capability ? { capability } : {}),
  };
}

function vtolState(
  id: string,
  side: GameSide,
  altitude: number | undefined,
  extra: Partial<IUnitGameState> = {},
): IUnitGameState {
  return unitState({
    id,
    side,
    unitType: UnitType.VTOL,
    combatState: {
      kind: 'vehicle',
      state: createVehicleCombatState({
        unitId: id,
        motionType: GroundMotionType.VTOL,
        originalCruiseMP: 6,
        armor: {},
        structure: {},
        ...(altitude !== undefined ? { altitude } : {}),
      }),
    },
    ...extra,
  });
}

function aeroState(
  id: string,
  side: GameSide,
  unitType: string,
  params: Parameters<typeof createAerospaceCombatState>[0],
  extra: Partial<IUnitGameState> = {},
): IUnitGameState {
  return unitState({
    id,
    side,
    unitType,
    combatState: {
      kind: 'aero',
      state: createAerospaceCombatState(params),
    },
    ...extra,
  });
}

const DEFAULT_AERO_BASE = {
  maxSI: 10,
  armorByArc: { nose: 10, aft: 10 },
  heatSinks: 10,
  fuelPoints: 20,
  safeThrust: 4,
  maxThrust: 6,
} as const;

describe('movement stacking pure rule owner', () => {
  describe('isMovementOccupant', () => {
    it('accepts active on-field ground units including legacy undefined unitType', () => {
      expect(isMovementOccupant(unitState({ id: 'legacy-mek' }))).toBe(true);
      expect(
        isMovementOccupant(
          unitState({ id: 'explicit-mek', unitType: UnitType.BATTLEMECH }),
        ),
      ).toBe(true);
    });

    it('excludes destroyed, retreated, ejected, passenger, and DFA-in-flight units', () => {
      expect(isMovementOccupant(unitState({ destroyed: true }))).toBe(false);
      expect(isMovementOccupant(unitState({ hasRetreated: true }))).toBe(false);
      expect(isMovementOccupant(unitState({ hasEjected: true }))).toBe(false);
      expect(isMovementOccupant(unitState({ isPassenger: true }))).toBe(false);
      expect(isMovementOccupant(unitState({ isMakingDFA: true }))).toBe(false);
    });

    it('excludes units whose per-type combatState is destroyed, off-map, routed, or eliminated', () => {
      const destroyedAero = aeroState(
        'a-1',
        GameSide.Player,
        UnitType.AEROSPACE,
        {
          ...DEFAULT_AERO_BASE,
          altitude: 0,
          airborneState: 'grounded',
        },
      );
      if (destroyedAero.combatState?.kind === 'aero') {
        destroyedAero.combatState.state.destroyed = true;
      }
      expect(isMovementOccupant(destroyedAero)).toBe(false);

      const offMapAero = aeroState('a-2', GameSide.Player, UnitType.AEROSPACE, {
        ...DEFAULT_AERO_BASE,
        altitude: 0,
        airborneState: 'grounded',
      });
      if (offMapAero.combatState?.kind === 'aero') {
        offMapAero.combatState.state.offMap = true;
      }
      expect(isMovementOccupant(offMapAero)).toBe(false);

      const routedInfantry = unitState({
        id: 'inf-routed',
        unitType: UnitType.INFANTRY,
        combatState: {
          kind: 'platoon',
          state: {
            ...createInfantryCombatState({
              startingTroopers: 28,
              armorKit: InfantryArmorKit.NONE,
              hasAntiMechTraining: false,
            }),
            routed: true,
          },
        },
      });
      expect(isMovementOccupant(routedInfantry)).toBe(false);

      const deadBaState = killTrooper(
        createBattleArmorCombatState({
          unitId: 'ba-dead',
          squadSize: 1,
          armorPointsPerTrooper: 10,
        }),
        0,
      );
      expect(
        isMovementOccupant(
          unitState({
            id: 'ba-dead',
            unitType: UnitType.BATTLE_ARMOR,
            combatState: { kind: 'squad', state: deadBaState },
          }),
        ),
      ).toBe(false);

      expect(
        isMovementOccupant(
          unitState({
            id: 'veh-dead',
            unitType: UnitType.VEHICLE,
            combatState: {
              kind: 'vehicle',
              state: {
                ...createVehicleCombatState({
                  unitId: 'veh-dead',
                  motionType: GroundMotionType.TRACKED,
                  originalCruiseMP: 4,
                  armor: {},
                  structure: {},
                }),
                destroyed: true,
              },
            },
          }),
        ),
      ).toBe(false);

      expect(
        isMovementOccupant(
          unitState({
            id: 'proto-dead',
            unitType: UnitType.PROTOMECH,
            combatState: {
              kind: 'proto',
              state: {
                ...createProtoMechCombatState({
                  unitId: 'proto-dead',
                  chassisType: ProtoChassis.BIPED,
                  hasMainGun: false,
                  armorByLocation: {},
                  structureByLocation: {},
                }),
                destroyed: true,
              },
            },
          }),
        ),
      ).toBe(false);
    });

    it('distinguishes airborne aerospace and space-only craft from grounded aero and elevated ground-board units', () => {
      expect(
        isMovementOccupant(
          aeroState('asf-air', GameSide.Opponent, UnitType.AEROSPACE, {
            ...DEFAULT_AERO_BASE,
            altitude: 3,
            airborneState: 'airborne',
          }),
        ),
      ).toBe(false);

      expect(
        isMovementOccupant(
          aeroState('asf-takeoff', GameSide.Opponent, UnitType.AEROSPACE, {
            ...DEFAULT_AERO_BASE,
            altitude: 0,
            airborneState: 'taking-off',
          }),
        ),
      ).toBe(false);

      expect(
        isMovementOccupant(
          aeroState('asf-landing', GameSide.Opponent, UnitType.AEROSPACE, {
            ...DEFAULT_AERO_BASE,
            altitude: 0,
            airborneState: 'landing',
          }),
        ),
      ).toBe(false);

      // Grounded aero combatState overrides a stale top-level isAirborne flag.
      expect(
        isMovementOccupant(
          aeroState(
            'asf-grounded',
            GameSide.Opponent,
            UnitType.AEROSPACE,
            {
              ...DEFAULT_AERO_BASE,
              altitude: 0,
              airborneState: 'grounded',
            },
            { isAirborne: true },
          ),
        ),
      ).toBe(true);

      // Without combatState, explicit isAirborne excludes the unit from ground occupancy.
      expect(
        isMovementOccupant(
          unitState({
            id: 'asf-flag',
            unitType: UnitType.AEROSPACE,
            isAirborne: true,
          }),
        ),
      ).toBe(false);
      expect(
        isMovementOccupant(
          unitState({
            id: 'vtol-flag-no-alt',
            motionType: 'vtol',
            isAirborne: true,
          }),
        ),
      ).toBe(false);

      // Space-only craft cannot occupy a ground map hex.
      expect(
        isMovementOccupant(
          unitState({ id: 'js-1', unitType: UnitType.JUMPSHIP }),
        ),
      ).toBe(false);
      expect(
        isMovementOccupant(
          unitState({ id: 'ws-1', unitType: UnitType.WARSHIP }),
        ),
      ).toBe(false);
      expect(
        isMovementOccupant(
          unitState({ id: 'ss-1', unitType: UnitType.SPACE_STATION }),
        ),
      ).toBe(false);

      // Ground-board elevated VTOL and LAM AirMek remain occupants with explicit relative elevation.
      expect(
        isMovementOccupant(
          vtolState('vtol-1', GameSide.Opponent, 1, { isAirborne: true }),
        ),
      ).toBe(true);
      expect(
        isMovementOccupant(
          unitState({
            id: 'lam-airmek',
            unitType: 'LAM',
            conversionMode: 'airmek',
            lamAirMekAltitude: 2,
          }),
        ),
      ).toBe(true);
    });
  });

  describe('isGroundedDropShipOccupant', () => {
    it('identifies only active grounded DropShips', () => {
      expect(
        isGroundedDropShipOccupant(
          aeroState('ds-grounded', GameSide.Player, UnitType.DROPSHIP, {
            ...DEFAULT_AERO_BASE,
            altitude: 0,
            airborneState: 'grounded',
          }),
        ),
      ).toBe(true);

      expect(
        isGroundedDropShipOccupant(
          unitState({ id: 'ds-plain', unitType: UnitType.DROPSHIP }),
        ),
      ).toBe(true);

      expect(
        isGroundedDropShipOccupant(
          aeroState('ds-air', GameSide.Player, UnitType.DROPSHIP, {
            ...DEFAULT_AERO_BASE,
            altitude: 2,
            airborneState: 'airborne',
          }),
        ),
      ).toBe(false);

      expect(
        isGroundedDropShipOccupant(
          unitState({
            id: 'ds-flag-air',
            unitType: UnitType.DROPSHIP,
            isAirborne: true,
          }),
        ),
      ).toBe(false);

      expect(
        isGroundedDropShipOccupant(
          unitState({
            id: 'ds-dead',
            unitType: UnitType.DROPSHIP,
            destroyed: true,
          }),
        ),
      ).toBe(false);

      expect(
        isGroundedDropShipOccupant(
          unitState({
            id: 'sc-grounded',
            unitType: UnitType.SMALL_CRAFT,
          }),
        ),
      ).toBe(false);
    });
  });

  describe('Mek, SmallCraft, LAM, QuadVee, and legacy identity stacking', () => {
    it('ignores self (including duplicate entries) and allows empty hexes', () => {
      const mover = stackingUnit({ id: 'm1', side: GameSide.Player });
      expect(movementStackingDecision(mover, [])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(mover, [mover, mover])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });

    it('distinguishes friendly Mek pass-through from enemy Mek entry block and shared start exit', () => {
      const mover = stackingUnit({ id: 'p-mek', side: GameSide.Player });
      const friendlyMek = stackingUnit({
        id: 'p-mek-2',
        side: GameSide.Player,
      });
      const enemyMek = stackingUnit({ id: 'o-mek', side: GameSide.Opponent });

      // Friendly Mek: cannot end ground/jump, CAN pass through and leave start.
      expect(movementStackingDecision(mover, [friendlyMek])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: true,
        canLeaveStart: true,
      });

      // Enemy Mek: cannot end ground/jump or pass through, CAN leave start hex.
      expect(movementStackingDecision(mover, [mover, enemyMek])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: true,
      });
    });

    it('treats grounded SmallCraft as stacking Meks without LargeSupport start-exit lock', () => {
      const mover = stackingUnit({ id: 'p-mek', side: GameSide.Player });
      const friendlySmallCraft = stackingUnit({
        id: 'p-sc',
        side: GameSide.Player,
        unitType: UnitType.SMALL_CRAFT,
      });
      const enemySmallCraft = stackingUnit({
        id: 'o-sc',
        side: GameSide.Opponent,
        unitType: UnitType.SMALL_CRAFT,
      });

      expect(movementStackingDecision(mover, [friendlySmallCraft])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: true,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(mover, [enemySmallCraft])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: true,
      });
    });

    it('exempts grounded LAM in fighter mode from Mek-on-Mek stacking symmetrically', () => {
      const mek = stackingUnit({
        id: 'p-mek',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
      });
      const fighterLam = stackingUnit(
        {
          id: 'p-lam',
          side: GameSide.Player,
          unitType: 'LAM',
          conversionMode: 'fighter',
        },
        {
          walkMP: 4,
          runMP: 6,
          jumpMP: 4,
          unitHeight: 1,
          unitHeightProfile: { kind: 'lam', standingHeight: 1 },
        },
      );

      expect(movementStackingDecision(mek, [fighterLam])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(fighterLam, [mek])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });

    it('keeps QuadVee in vehicle mode as a Mek for stacking while dropping its height to 0', () => {
      const quadVee = stackingUnit(
        {
          id: 'qv-1',
          side: GameSide.Player,
          unitType: 'QuadVee',
          conversionMode: 1,
        },
        {
          walkMP: 4,
          runMP: 6,
          jumpMP: 0,
          movementMode: 'tracked',
          unitHeight: 1,
          unitHeightProfile: { kind: 'quadvee', standingHeight: 1 },
        },
      );
      const friendlyMek = stackingUnit({
        id: 'p-mek',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
      });
      const enemyVtolElev1: IMovementStackingUnit = {
        unit: vtolState('o-vtol', GameSide.Opponent, 1),
      };

      // Still a Mek for Mek-on-Mek stacking at elevation 0.
      expect(movementStackingDecision(quadVee, [friendlyMek])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: true,
        canLeaveStart: true,
      });
      // Height is 0 in vehicle mode, so [0,0] does not overlap VTOL at elevation 1 [1,1].
      expect(movementStackingDecision(quadVee, [enemyVtolElev1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });
  });

  describe('enemy vs friendly pass-through and mixed unit types', () => {
    it('lets a Mek pass through enemy Infantry and BattleArmor, but stops on enemy Tank', () => {
      const mek = stackingUnit({
        id: 'p-mek',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
      });
      const enemyInfantry = stackingUnit({
        id: 'o-inf',
        side: GameSide.Opponent,
        unitType: UnitType.INFANTRY,
      });
      const enemyBa = stackingUnit({
        id: 'o-ba',
        side: GameSide.Opponent,
        unitType: UnitType.BATTLE_ARMOR,
      });
      const enemyTank = stackingUnit({
        id: 'o-tank',
        side: GameSide.Opponent,
        unitType: UnitType.VEHICLE,
      });

      expect(movementStackingDecision(mek, [enemyInfantry])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(mek, [enemyBa])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(mek, [enemyTank])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
    });

    it('blocks non-Meks from passing through enemy Infantry while allowing them to end on enemy units', () => {
      const tank = stackingUnit({
        id: 'p-tank',
        side: GameSide.Player,
        unitType: UnitType.VEHICLE,
      });
      const proto = stackingUnit({
        id: 'p-proto',
        side: GameSide.Player,
        unitType: UnitType.PROTOMECH,
      });
      const enemyInfantry = stackingUnit({
        id: 'o-inf',
        side: GameSide.Opponent,
        unitType: UnitType.INFANTRY,
      });
      const enemyMek = stackingUnit({
        id: 'o-mek',
        side: GameSide.Opponent,
        unitType: UnitType.BATTLEMECH,
      });

      // Tank vs enemy Infantry: cannot pass through (ignoreInfantry is false for non-Mek).
      expect(movementStackingDecision(tank, [enemyInfantry])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
      // Tank vs enemy Mek: CAN enter & end ground move, CANNOT pass through, CAN leave start.
      expect(movementStackingDecision(tank, [enemyMek])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
      // ProtoMek is not a Mek: can end with enemy Mek, cannot pass through enemy Infantry.
      expect(movementStackingDecision(proto, [enemyMek])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(proto, [enemyInfantry])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
    });
  });

  describe('maximum total (4) and friendly (2) unit counts', () => {
    it('enforces max 2 friendly units per hex while allowing ground pass-through', () => {
      const mover = stackingUnit({
        id: 'p-inf-3',
        side: GameSide.Player,
        unitType: UnitType.INFANTRY,
      });
      const p1 = stackingUnit({
        id: 'p-inf-1',
        side: GameSide.Player,
        unitType: UnitType.INFANTRY,
      });
      const p2 = stackingUnit({
        id: 'p-inf-2',
        side: GameSide.Player,
        unitType: UnitType.INFANTRY,
      });

      // 2 total friendly (mover + p1) is legal.
      expect(movementStackingDecision(mover, [p1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      // 3 total friendly (mover + p1 + p2) violates friendly limit, but pass-through remains legal.
      expect(movementStackingDecision(mover, [p1, p2])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: true,
        canLeaveStart: true,
      });
      // Deduplicates accidental duplicate occupant entries.
      expect(movementStackingDecision(mover, [p1, p1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });

    it('enforces max 4 total overlapping units per hex (2 friendly + 2 enemy legal, 5th total illegal)', () => {
      const moverMek = stackingUnit({
        id: 'p-mek',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
      });
      const pInf = stackingUnit({
        id: 'p-inf',
        side: GameSide.Player,
        unitType: UnitType.INFANTRY,
      });
      const oInf1 = stackingUnit({
        id: 'o-inf-1',
        side: GameSide.Opponent,
        unitType: UnitType.INFANTRY,
      });
      const oInf2 = stackingUnit({
        id: 'o-inf-2',
        side: GameSide.Opponent,
        unitType: UnitType.INFANTRY,
      });
      const oInf3 = stackingUnit({
        id: 'o-inf-3',
        side: GameSide.Opponent,
        unitType: UnitType.INFANTRY,
      });

      // 4 total (mover + pInf + 2 enemy infantry), 2 friendly -> legal!
      expect(movementStackingDecision(moverMek, [pInf, oInf1, oInf2])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // 5 total (mover + pInf + 3 enemy infantry) -> illegal to end, Mek still passes through infantry!
      expect(
        movementStackingDecision(moverMek, [pInf, oInf1, oInf2, oInf3]),
      ).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: true,
        canLeaveStart: true,
      });
    });
  });

  describe('grapple and chain-whip grapple exemption', () => {
    it('exempts non-chain-whip grappled Meks from stacking violation while preserving enemy ground entry restriction', () => {
      const mover = stackingUnit({
        id: 'p-mek',
        side: GameSide.Player,
        grappledUnitId: 'o-mek',
        grappleSide: 'both',
      });
      const grappledEnemy = stackingUnit({
        id: 'o-mek',
        side: GameSide.Opponent,
        grappledUnitId: 'p-mek',
        grappleSide: 'both',
      });

      // Compute.stackingViolation exempts non-chain-whip grapple (canEndJump: true),
      // while MoveStep.java:4109 still forbids ground Mek entry into an enemy Mek hex.
      expect(movementStackingDecision(mover, [grappledEnemy])).toEqual({
        canEndGround: false,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });

      const friendlyGrappled = stackingUnit({
        id: 'p-mek-2',
        side: GameSide.Player,
        grappledUnitId: 'p-mek',
        grappleSide: 'both',
      });
      expect(movementStackingDecision(mover, [friendlyGrappled])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });

    it('rejects chain-whip grapples (explicit flag or single-arm grappleSide) and mismatched grapple ids', () => {
      const mover = stackingUnit({ id: 'p-mek', side: GameSide.Player });

      const explicitChainWhip = stackingUnit({
        id: 'o-mek-cw',
        side: GameSide.Opponent,
        grappledUnitId: 'p-mek',
        isChainWhipGrappled: true,
      });
      expect(movementStackingDecision(mover, [explicitChainWhip])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: true,
      });

      const leftSideChainWhip = stackingUnit({
        id: 'o-mek-left',
        side: GameSide.Opponent,
        grappledUnitId: 'p-mek',
        grappleSide: 'left',
      });
      expect(movementStackingDecision(mover, [leftSideChainWhip])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: true,
      });

      const wrongTargetGrapple = stackingUnit({
        id: 'o-mek-other',
        side: GameSide.Opponent,
        grappledUnitId: 'someone-else',
        grappleSide: 'both',
      });
      expect(movementStackingDecision(mover, [wrongTargetGrapple])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: true,
      });
    });
  });

  describe('SuperHeavy Mek, LargeSupportTank, and grounded DropShip', () => {
    it('restricts SuperHeavy Mek stacking to Infantry only without blocking friendly ground pass-through', () => {
      const shMek = stackingUnit({
        id: 'p-sh-mek',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
        tonnage: 150,
      });
      const friendlyTank = stackingUnit({
        id: 'p-tank',
        side: GameSide.Player,
        unitType: UnitType.VEHICLE,
      });
      const friendlyInf = stackingUnit({
        id: 'p-inf',
        side: GameSide.Player,
        unitType: UnitType.INFANTRY,
      });

      // Friendly Tank cannot end with SuperHeavy Mek, but CAN pass through / leave start.
      expect(movementStackingDecision(friendlyTank, [shMek])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: true,
        canLeaveStart: true,
      });
      // SuperHeavy Mek cannot end with friendly Tank, CAN pass through.
      expect(movementStackingDecision(shMek, [friendlyTank])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: true,
        canLeaveStart: true,
      });
      // Infantry CAN stack with SuperHeavy Mek.
      expect(movementStackingDecision(friendlyInf, [shMek])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });

    it('blocks non-Infantry pass-through and start exit on LargeSupportTank unless elevated above height 1', () => {
      const largeSupportExplicit = stackingUnit({
        id: 'p-lst-1',
        side: GameSide.Player,
        unitType: 'LargeSupportTank',
      });
      const largeSupportByTonnage = stackingUnit({
        id: 'p-lst-2',
        side: GameSide.Player,
        unitType: UnitType.SUPPORT_VEHICLE,
        tonnage: 120,
        motionType: 'Tracked',
      });
      const mediumSupport = stackingUnit({
        id: 'p-mst',
        side: GameSide.Player,
        unitType: UnitType.SUPPORT_VEHICLE,
        tonnage: 80,
        motionType: 'Tracked',
      });
      const superHeavySupportVtol = stackingUnit({
        id: 'p-svtol',
        side: GameSide.Player,
        unitType: 'SupportVTOL',
        tonnage: 40,
        motionType: 'VTOL',
      });

      const friendlyMek = stackingUnit({ id: 'p-mek', side: GameSide.Player });
      const friendlyInf = stackingUnit({
        id: 'p-inf',
        side: GameSide.Player,
        unitType: UnitType.INFANTRY,
      });
      const vtolElev1: IMovementStackingUnit = {
        unit: vtolState('p-vtol-1', GameSide.Player, 1),
      };
      const vtolElev2: IMovementStackingUnit = {
        unit: vtolState('p-vtol-2', GameSide.Player, 2),
      };

      for (const lst of [largeSupportExplicit, largeSupportByTonnage]) {
        expect(movementStackingDecision(friendlyMek, [lst])).toEqual({
          canEndGround: false,
          canEndJump: false,
          canPassGround: false,
          canLeaveStart: false,
        });
        expect(movementStackingDecision(friendlyInf, [lst])).toEqual({
          canEndGround: true,
          canEndJump: true,
          canPassGround: true,
          canLeaveStart: true,
        });
        // VTOL at elev 1 <= LargeSupportTank.height() (1): blocked.
        expect(movementStackingDecision(vtolElev1, [lst])).toEqual({
          canEndGround: false,
          canEndJump: false,
          canPassGround: false,
          canLeaveStart: false,
        });
        // VTOL at elev 2 > LargeSupportTank.height() (1): clear!
        expect(movementStackingDecision(vtolElev2, [lst])).toEqual({
          canEndGround: true,
          canEndJump: true,
          canPassGround: true,
          canLeaveStart: true,
        });
      }

      // Symmetric LargeSupportTank mover: blocked by non-Infantry, allowed with Infantry.
      expect(
        movementStackingDecision(largeSupportExplicit, [friendlyMek]),
      ).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: false,
      });
      expect(
        movementStackingDecision(largeSupportExplicit, [friendlyInf]),
      ).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // Medium support tank and SupportVTOL are NOT LargeSupportTank.
      expect(movementStackingDecision(friendlyMek, [mediumSupport])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      expect(
        movementStackingDecision(friendlyMek, [superHeavySupportVtol]),
      ).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });

    it('enforces grounded DropShip height clearance (4 aerodyne / 9 spheroid) and ignores airborne DropShips', () => {
      const aerodyneDs: IMovementStackingUnit = {
        unit: aeroState('p-ds-aero', GameSide.Player, UnitType.DROPSHIP, {
          ...DEFAULT_AERO_BASE,
          altitude: 0,
          airborneState: 'grounded',
        }),
      };
      const spheroidDs: IMovementStackingUnit = {
        unit: aeroState(
          'p-ds-sph',
          GameSide.Player,
          UnitType.DROPSHIP,
          {
            ...DEFAULT_AERO_BASE,
            altitude: 0,
            airborneState: 'grounded',
          },
          { motionType: 'spheroid' },
        ),
      };
      const airborneDs: IMovementStackingUnit = {
        unit: aeroState('o-ds-air', GameSide.Opponent, UnitType.DROPSHIP, {
          ...DEFAULT_AERO_BASE,
          altitude: 3,
          airborneState: 'airborne',
        }),
      };
      const friendlyMek = stackingUnit({ id: 'p-mek', side: GameSide.Player });
      const friendlyInf = stackingUnit({
        id: 'p-inf',
        side: GameSide.Player,
        unitType: UnitType.INFANTRY,
      });

      expect(movementStackingDecision(friendlyMek, [aerodyneDs])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: false,
      });
      expect(movementStackingDecision(friendlyInf, [aerodyneDs])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      // VTOL elevation 4 <= 4 blocked; elevation 5 > 4 clear for Aerodyne DropShip.
      expect(
        movementStackingDecision(
          { unit: vtolState('p-vtol-4', GameSide.Player, 4) },
          [aerodyneDs],
        ),
      ).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: false,
      });
      expect(
        movementStackingDecision(
          { unit: vtolState('p-vtol-5', GameSide.Player, 5) },
          [aerodyneDs],
        ),
      ).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      // Spheroid DropShip height 9: elevation 9 blocked, elevation 10 clear.
      expect(
        movementStackingDecision(
          { unit: vtolState('p-vtol-9', GameSide.Player, 9) },
          [spheroidDs],
        ),
      ).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: false,
      });
      expect(
        movementStackingDecision(
          { unit: vtolState('p-vtol-10', GameSide.Player, 10) },
          [spheroidDs],
        ),
      ).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      // Airborne DropShip does not interfere with ground movement.
      expect(movementStackingDecision(friendlyMek, [airborneDs])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });
  });

  describe('relative elevation, runtime height, prone, and building occupancy', () => {
    it('respects standing vs prone Mek height and SuperHeavy Mek height 2 against elevated VTOLs', () => {
      const standingMek = stackingUnit(
        { id: 'p-mek', side: GameSide.Player, unitType: UnitType.BATTLEMECH },
        { walkMP: 4, runMP: 6, jumpMP: 0, unitHeight: 1 },
      );
      const proneMek = stackingUnit(
        {
          id: 'p-mek-prone',
          side: GameSide.Player,
          unitType: UnitType.BATTLEMECH,
          prone: true,
        },
        { walkMP: 4, runMP: 6, jumpMP: 0, unitHeight: 1 },
      );
      const standingShMek = stackingUnit({
        id: 'p-sh-mek',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
        tonnage: 150,
      });
      const proneShMek = stackingUnit({
        id: 'p-sh-prone',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
        tonnage: 150,
        prone: true,
      });

      const enemyVtol1: IMovementStackingUnit = {
        unit: vtolState('o-vtol-1', GameSide.Opponent, 1),
      };
      const enemyVtol2: IMovementStackingUnit = {
        unit: vtolState('o-vtol-2', GameSide.Opponent, 2),
      };
      const enemyVtol3: IMovementStackingUnit = {
        unit: vtolState('o-vtol-3', GameSide.Opponent, 3),
      };

      // Standing Mek [0,1] overlaps VTOL elev 1 [1,1] (blocks pass-through), clears elev 2 [2,2].
      expect(movementStackingDecision(standingMek, [enemyVtol1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(standingMek, [enemyVtol2])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // Prone Mek [0,0] clears VTOL elev 1 [1,1] despite capability.unitHeight === 1.
      expect(movementStackingDecision(proneMek, [enemyVtol1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // Standing SuperHeavy Mek [0,2] overlaps VTOL elev 2 [2,2] (blocks end & pass), clears elev 3 [3,3].
      expect(movementStackingDecision(standingShMek, [enemyVtol2])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(standingShMek, [enemyVtol3])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // Prone SuperHeavy Mek [0,0] clears VTOL elev 1 [1,1].
      expect(movementStackingDecision(proneShMek, [enemyVtol1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });

    it('uses runtime LAM AirMek elevation, Glider ProtoMek altitude, and mounted infantry height', () => {
      const standingMek = stackingUnit({
        id: 'p-mek',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
      });
      const enemyAirMekElev1 = stackingUnit({
        id: 'o-lam-1',
        side: GameSide.Opponent,
        unitType: 'LAM',
        conversionMode: 'airmek',
        lamAirMekAltitude: 1,
      });
      const enemyAirMekElev2 = stackingUnit({
        id: 'o-lam-2',
        side: GameSide.Opponent,
        unitType: 'LAM',
        conversionMode: 'airmek',
        lamAirMekAltitude: 2,
      });
      const staleAirMekInMekMode = stackingUnit({
        id: 'o-lam-stale',
        side: GameSide.Opponent,
        unitType: 'LAM',
        conversionMode: 'mek',
        lamAirMekAltitude: 3,
      });

      // AirMek elev 1 [1,1] overlaps standing Mek [0,1].
      expect(movementStackingDecision(standingMek, [enemyAirMekElev1])).toEqual(
        {
          canEndGround: false,
          canEndJump: false,
          canPassGround: false,
          canLeaveStart: true,
        },
      );
      // AirMek elev 2 [2,2] clears standing Mek [0,1].
      expect(movementStackingDecision(standingMek, [enemyAirMekElev2])).toEqual(
        {
          canEndGround: true,
          canEndJump: true,
          canPassGround: true,
          canLeaveStart: true,
        },
      );
      // Stale lamAirMekAltitude in Mek mode is ignored (stays at elevation 0).
      expect(
        movementStackingDecision(standingMek, [staleAirMekInMekMode]),
      ).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: true,
      });

      // Glider ProtoMek at altitude 2 clears standing Mek [0,1].
      const enemyGlider2 = stackingUnit({
        id: 'o-glider',
        side: GameSide.Opponent,
        unitType: UnitType.PROTOMECH,
        combatState: {
          kind: 'proto',
          state: createProtoMechCombatState({
            unitId: 'o-glider',
            chassisType: ProtoChassis.GLIDER,
            hasMainGun: false,
            armorByLocation: {},
            structureByLocation: {},
            altitude: 2,
          }),
        },
      });
      expect(movementStackingDecision(standingMek, [enemyGlider2])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // Mounted infantry (height 1 via capability profile) overlaps VTOL elev 1; dismounted (height 0) clears it.
      const mountCap: IMovementCapability = {
        walkMP: 3,
        runMP: 5,
        jumpMP: 0,
        movementTerrainProfile: 'infantry',
        unitHeightProfile: { kind: 'infantry_mount', mountedHeight: 1 },
      };
      const mountedInf = stackingUnit(
        {
          id: 'p-inf-mounted',
          side: GameSide.Player,
          unitType: UnitType.INFANTRY,
          infantryMounted: true,
        },
        mountCap,
      );
      const dismountedInf = stackingUnit(
        {
          id: 'p-inf-dismounted',
          side: GameSide.Player,
          unitType: UnitType.INFANTRY,
          infantryMounted: false,
        },
        mountCap,
      );
      const enemyVtol1: IMovementStackingUnit = {
        unit: vtolState('o-vtol-1', GameSide.Opponent, 1),
      };

      expect(movementStackingDecision(mountedInf, [enemyVtol1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(dismountedInf, [enemyVtol1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });

    it('collapses vertical stacking band to 1 level inside buildings per Compute.java:609,652', () => {
      const mekInBuilding = stackingUnit({
        id: 'p-mek-bldg',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
        occupiedBuildingId: 'bldg-1',
      });
      const mekOutdoors = stackingUnit({
        id: 'p-mek-out',
        side: GameSide.Player,
        unitType: UnitType.BATTLEMECH,
      });
      const friendlyVtol1a: IMovementStackingUnit = {
        unit: vtolState('p-vtol-a', GameSide.Player, 1),
      };
      const friendlyVtol1b: IMovementStackingUnit = {
        unit: vtolState('p-vtol-b', GameSide.Player, 1),
      };

      // Outdoors Mek [0,1] overlaps both friendly VTOLs [1,1] -> 3 friendly > 2 -> stacking violation.
      expect(
        movementStackingDecision(mekOutdoors, [friendlyVtol1a, friendlyVtol1b]),
      ).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: true,
        canLeaveStart: true,
      });

      // Building Mek [0,0] does NOT overlap VTOLs [1,1] -> no stacking violation!
      expect(
        movementStackingDecision(mekInBuilding, [
          friendlyVtol1a,
          friendlyVtol1b,
        ]),
      ).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // Friendly LAM AirMek at elev 1 [1,1] also clears a Mek inside a building [0,0].
      const friendlyAirMek1 = stackingUnit({
        id: 'p-lam-1',
        side: GameSide.Player,
        unitType: 'LAM',
        conversionMode: 'airmek',
        lamAirMekAltitude: 1,
      });
      expect(
        movementStackingDecision(mekInBuilding, [friendlyAirMek1]),
      ).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // Symmetrically, a friendly VTOL at elev 1 clears a Mek occupant inside a building [0,0],
      // while an enemy VTOL at elev 1 still triggers Compute.isEnemyIn (uses getHeight(), [0,1] vs [1,1]).
      const enemyVtol1: IMovementStackingUnit = {
        unit: vtolState('o-vtol-1', GameSide.Opponent, 1),
      };
      expect(movementStackingDecision(friendlyVtol1a, [mekInBuilding])).toEqual(
        {
          canEndGround: true,
          canEndJump: true,
          canPassGround: true,
          canLeaveStart: true,
        },
      );
      expect(movementStackingDecision(mekInBuilding, [enemyVtol1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
    });

    it('distinguishes SuperHeavy VTOL height 1 (>30t), WiGE vehicle elevation, and high VTOL above LargeSupportTank', () => {
      const standardVtolGround: IMovementStackingUnit = {
        unit: vtolState('p-vtol-std', GameSide.Player, 0, { tonnage: 20 }),
      };
      const superHeavyVtolGround: IMovementStackingUnit = {
        unit: vtolState('p-vtol-sh', GameSide.Player, 0, { tonnage: 35 }),
      };
      const enemyVtol1: IMovementStackingUnit = {
        unit: vtolState('o-vtol-1', GameSide.Opponent, 1),
      };
      const enemyVtol2: IMovementStackingUnit = {
        unit: vtolState('o-vtol-2', GameSide.Opponent, 2),
      };

      // Standard VTOL [0,0] clears enemy VTOL at elev 1 [1,1].
      expect(
        movementStackingDecision(standardVtolGround, [enemyVtol1]),
      ).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      // SuperHeavy VTOL (>30t) has height 1 ([0,1]), so it overlaps elev 1 [1,1] and clears elev 2 [2,2].
      expect(
        movementStackingDecision(superHeavyVtolGround, [enemyVtol1]),
      ).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
      expect(
        movementStackingDecision(superHeavyVtolGround, [enemyVtol2]),
      ).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // WiGE vehicle at relative elevation 2 clears standing Mek [0,1]; elev 1 overlaps.
      const standingMek = stackingUnit({ id: 'p-mek', side: GameSide.Player });
      const enemyWige1 = stackingUnit({
        id: 'o-wige-1',
        side: GameSide.Opponent,
        unitType: UnitType.VEHICLE,
        combatState: {
          kind: 'vehicle',
          state: createVehicleCombatState({
            unitId: 'o-wige-1',
            motionType: GroundMotionType.WIGE,
            originalCruiseMP: 5,
            armor: {},
            structure: {},
            altitude: 1,
          }),
        },
      });
      const enemyWige2 = stackingUnit({
        id: 'o-wige-2',
        side: GameSide.Opponent,
        unitType: UnitType.VEHICLE,
        combatState: {
          kind: 'vehicle',
          state: createVehicleCombatState({
            unitId: 'o-wige-2',
            motionType: GroundMotionType.WIGE,
            originalCruiseMP: 5,
            armor: {},
            structure: {},
            altitude: 2,
          }),
        },
      });
      expect(movementStackingDecision(standingMek, [enemyWige1])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(standingMek, [enemyWige2])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      // LargeSupportTank (height 1) cannot stop under a VTOL at elev 1 but can
      // under one at elev 2; it may move on from neither (MoveStep.java:4142-4146).
      const largeSupport = stackingUnit({
        id: 'p-lst',
        side: GameSide.Player,
        unitType: 'LargeSupportTank',
      });
      const friendlyVtol1: IMovementStackingUnit = {
        unit: vtolState('p-vtol-1', GameSide.Player, 1),
      };
      const friendlyVtol2: IMovementStackingUnit = {
        unit: vtolState('p-vtol-2', GameSide.Player, 2),
      };
      expect(movementStackingDecision(largeSupport, [friendlyVtol1])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: false,
      });
      expect(movementStackingDecision(largeSupport, [friendlyVtol2])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: false,
        canLeaveStart: false,
      });
    });
  });

  describe('board identity, airborne movers, non-occupants, and immutability', () => {
    it('isolates units on different explicit boardIds while matching unspecified boards', () => {
      const moverBoardA = stackingUnit({
        id: 'p-mek',
        side: GameSide.Player,
        boardId: 'board-a',
      });
      const enemyBoardB = stackingUnit({
        id: 'o-mek-b',
        side: GameSide.Opponent,
        boardId: 'board-b',
      });
      const enemyBoardA = stackingUnit({
        id: 'o-mek-a',
        side: GameSide.Opponent,
        boardId: 'board-a',
      });
      const enemyNoBoard = stackingUnit({
        id: 'o-mek-any',
        side: GameSide.Opponent,
      });

      expect(movementStackingDecision(moverBoardA, [enemyBoardB])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(moverBoardA, [enemyBoardA])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: true,
      });
      expect(movementStackingDecision(moverBoardA, [enemyNoBoard])).toEqual({
        canEndGround: false,
        canEndJump: false,
        canPassGround: false,
        canLeaveStart: true,
      });
    });

    it('exempts airborne aerospace movers and ignores non-occupants in the occupants list', () => {
      const airborneMover: IMovementStackingUnit = {
        unit: aeroState('p-asf', GameSide.Player, UnitType.AEROSPACE, {
          ...DEFAULT_AERO_BASE,
          altitude: 2,
          airborneState: 'airborne',
        }),
      };
      const enemyDs = stackingUnit({
        id: 'o-ds',
        side: GameSide.Opponent,
        unitType: UnitType.DROPSHIP,
      });
      expect(movementStackingDecision(airborneMover, [enemyDs])).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });

      const groundMek = stackingUnit({ id: 'p-mek', side: GameSide.Player });
      const ghosts: readonly IMovementStackingUnit[] = [
        stackingUnit({ id: 'g-1', side: GameSide.Opponent, destroyed: true }),
        stackingUnit({
          id: 'g-2',
          side: GameSide.Opponent,
          hasRetreated: true,
        }),
        stackingUnit({ id: 'g-3', side: GameSide.Opponent, hasEjected: true }),
        stackingUnit({ id: 'g-4', side: GameSide.Opponent, isPassenger: true }),
        stackingUnit({ id: 'g-5', side: GameSide.Opponent, isMakingDFA: true }),
        {
          unit: aeroState('g-6', GameSide.Opponent, UnitType.AEROSPACE, {
            ...DEFAULT_AERO_BASE,
            altitude: 2,
            airborneState: 'airborne',
          }),
        },
      ];

      expect(movementStackingDecision(groundMek, ghosts)).toEqual({
        canEndGround: true,
        canEndJump: true,
        canPassGround: true,
        canLeaveStart: true,
      });
    });

    it('does not mutate mover or occupant inputs', () => {
      const mover = Object.freeze(
        stackingUnit({ id: 'p-mek', side: GameSide.Player }),
      );
      const enemy = Object.freeze(
        stackingUnit({ id: 'o-mek', side: GameSide.Opponent }),
      );
      const occupants = Object.freeze([mover, enemy]);

      expect(() => movementStackingDecision(mover, occupants)).not.toThrow();
    });
  });
});
