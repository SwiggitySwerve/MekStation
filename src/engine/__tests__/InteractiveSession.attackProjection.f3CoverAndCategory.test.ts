/**
 * F3 regression suite: cover eligibility and weaponCategory projection parity
 * between UI projections (`unitStateToToken`, `useGameplayStore` weapon
 * projection, `deriveTargetCoverState`, `deriveCombatRangeHexes`) and
 * authoritative `InteractiveSession` `AttackDeclared` commits.
 *
 * Pinned MegaMek reference (`config/reference-policy/derivation.json`
 * `goalPins.megamek = 48fcb2f64a1b3f2d575707ce5653dad64927b587`):
 * - `megamek/src/megamek/common/PartialCover.java:62-64` (`canReceive`: `target instanceof Mek`)
 * - `megamek/src/megamek/common/PartialCover.java:83-93` (`isInPartialWater`: gated on `canReceive`)
 * - `megamek/src/megamek/common/LosEffects.java:717,1771-1780` (horizontal cover gated on `ai.targetIsMek`)
 * - `megamek/src/megamek/common/LosEffects.java:1142-1157` &
 *   `megamek/src/megamek/common/actions/compute/ComputeTerrainMods.java:154-155,283-291`
 *   (MekStation v1 intentionally preserves hull-down `+2` replacing `+1` partial
 *   cover and BattleMech `+1`/pilot wound defaults)
 * - `megamek/src/megamek/common/actions/compute/ComputeAbilityMods.java:127`
 *   & `megamek/src/megamek/common/weapons/missiles/MissileWeapon.java`
 *   (Gunnery Specialist weapon category `-1`/`+1`)
 */

import type { IWeapon } from '@/simulation/ai/types';
import type {
  IAttackDeclaredPayload,
  IGameSession,
  IGameUnit,
  IHex,
  IHexGrid,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';

import { unitStateToToken } from '@/lib/gameplay/unitStateToToken';
import { setInteractiveSessionLogic } from '@/stores/useGameplayStore.session';
import { VehicleLocation } from '@/types/construction/UnitLocation';
import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import {
  Facing,
  GameEventType,
  GamePhase,
  GameSide,
  MovementType,
  TerrainType,
  TokenUnitType,
} from '@/types/gameplay';
import { GroundMotionType } from '@/types/unit/BaseUnitInterfaces';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { deriveTargetCoverState } from '@/utils/gameplay/combatProjection.rangeHexState';
import {
  createMovementDeclaredEvent,
  createMovementLockedEvent,
  createPilotHitEvent,
} from '@/utils/gameplay/gameEvents';
import {
  advancePhase,
  createGameSession,
  rollInitiative,
  startGame,
} from '@/utils/gameplay/gameSession';
import { appendEvent } from '@/utils/gameplay/gameSessionEvents';
import { SAMPLE_GROUNDED_DROPSHIP } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { terrainStringFromFeatures } from '@/utils/gameplay/terrainEncoding';
import { auditRangedAttackCalculation } from '@/utils/gameplay/toHit/calculationAudit';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import type { IApplyAttackInput } from '../InteractiveSession.actions.attackTypes';

import { declareInteractiveSessionAttackGroup } from '../InteractiveSession.actions.attack';
import { deriveCommittedAttackProjection } from '../InteractiveSession.actions.attackProjection';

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
  id: 'lrm-1',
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

function makeGridWithCover(
  kind: 'none' | 'hill' | 'building' | 'water',
): IHexGrid {
  const hexes = new Map<string, IHex>();
  for (let q = -2; q <= 4; q += 1) {
    for (let r = -2; r <= 4; r += 1) {
      hexes.set(`${q},${r}`, makeHex(q, r));
    }
  }
  if (kind === 'hill') {
    hexes.set('1,0', makeHex(1, 0, TerrainType.Clear, 1));
  } else if (kind === 'building') {
    hexes.set(
      '1,0',
      makeHex(
        1,
        0,
        terrainStringFromFeatures([{ type: TerrainType.Building, level: 1 }]),
      ),
    );
  } else if (kind === 'water') {
    hexes.set(
      '2,0',
      makeHex(
        2,
        0,
        terrainStringFromFeatures([{ type: TerrainType.Water, level: 1 }]),
      ),
    );
  }
  return { config: { radius: 4 }, hexes };
}

function makeVehicleInit(): NonNullable<IGameUnit['vehicleInit']> {
  const armor: Partial<Record<VehicleLocation, number>> = {
    [VehicleLocation.FRONT]: 20,
  };
  const structure: Partial<Record<VehicleLocation, number>> = {
    [VehicleLocation.FRONT]: 10,
  };
  return {
    motionType: GroundMotionType.TRACKED,
    originalCruiseMP: 4,
    armor,
    structure,
  };
}

function placeAndLockUnit(
  session: IGameSession,
  unitId: string,
  to: { readonly q: number; readonly r: number },
  facing: Facing,
  hullDownEntryAttempt?: boolean,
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
      {
        hexesMoved: 0,
        ...(hullDownEntryAttempt ? { hullDownEntryAttempt: true } : {}),
      },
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

function buildEventOwnedWeaponAttackSession(options?: {
  readonly attackerOverrides?: Partial<IGameUnit>;
  readonly targetOverrides?: Partial<IGameUnit>;
  readonly attackerWounds?: number;
  readonly targetHullDown?: boolean;
}): IGameSession {
  const units: readonly IGameUnit[] = [
    {
      id: 'a1',
      name: 'Attacker',
      side: GameSide.Player,
      unitRef: 'attacker-mech',
      pilotRef: 'p1',
      gunnery: 4,
      piloting: 5,
      unitType: UnitType.BATTLEMECH,
      ...options?.attackerOverrides,
    } as IGameUnit,
    {
      id: 't1',
      name: 'Target',
      side: GameSide.Opponent,
      unitRef: 'target-unit',
      pilotRef: 'p2',
      gunnery: 4,
      piloting: 5,
      ...options?.targetOverrides,
    } as IGameUnit,
  ];
  let session = createGameSession(
    {
      mapRadius: 4,
      turnLimit: 0,
      victoryConditions: ['elimination'],
      optionalRules: [],
    } as never,
    units,
  );
  session = startGame(session, GameSide.Player);
  session = rollInitiative(session);
  session = advancePhase(session); // Initiative -> Movement
  session = placeAndLockUnit(session, 'a1', { q: 0, r: 0 }, Facing.Southeast);
  session = placeAndLockUnit(
    session,
    't1',
    { q: 2, r: 0 },
    Facing.North,
    options?.targetHullDown,
  );
  if ((options?.attackerWounds ?? 0) > 0) {
    session = appendEvent(
      session,
      createPilotHitEvent(
        session.id,
        session.events.length,
        session.currentState.turn,
        GamePhase.Movement,
        'a1',
        options!.attackerWounds!,
        options!.attackerWounds!,
        'head_hit',
        true,
        true,
      ),
    );
  }
  session = advancePhase(session); // Movement -> WeaponAttack
  return session;
}

function deriveUiUnitWeapons(
  session: IGameSession,
  weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]>,
): Record<string, readonly IWeaponStatus[]> {
  let captured: Record<string, readonly IWeaponStatus[]> = {};
  const fakeInteractiveSession = {
    getSession: () => session,
    getUnitWeapons: (unitId: string) => weaponsByUnit.get(unitId) ?? [],
  };
  setInteractiveSessionLogic(fakeInteractiveSession as never, (partial) => {
    const patch =
      typeof partial === 'function' ? partial({} as never) : partial;
    if (patch && 'unitWeapons' in patch && patch.unitWeapons) {
      captured = patch.unitWeapons;
    }
  });
  return captured;
}

function buildUiTokens(session: IGameSession) {
  const unitsById = new Map(session.units.map((unit) => [unit.id, unit]));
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

describe('F3 cover eligibility and weaponCategory projection parity', () => {
  describe('non-Mek targets with and without native combat state', () => {
    it.each([
      {
        label: 'CombatVehicle string',
        unitType: 'CombatVehicle',
        expectedTokenType: TokenUnitType.Vehicle,
      },
      {
        label: 'UnitType.VEHICLE',
        unitType: UnitType.VEHICLE,
        expectedTokenType: TokenUnitType.Vehicle,
      },
      {
        label: 'UnitType.VTOL',
        unitType: UnitType.VTOL,
        expectedTokenType: TokenUnitType.Vehicle,
      },
      {
        label: 'UnitType.SUPPORT_VEHICLE',
        unitType: UnitType.SUPPORT_VEHICLE,
        expectedTokenType: TokenUnitType.Vehicle,
      },
      {
        label: 'UnitType.BATTLE_ARMOR',
        unitType: UnitType.BATTLE_ARMOR,
        expectedTokenType: TokenUnitType.BattleArmor,
      },
      {
        label: 'UnitType.INFANTRY',
        unitType: UnitType.INFANTRY,
        expectedTokenType: TokenUnitType.Infantry,
      },
      {
        label: 'UnitType.PROTOMECH',
        unitType: UnitType.PROTOMECH,
        expectedTokenType: TokenUnitType.ProtoMech,
      },
      {
        label: 'UnitType.AEROSPACE',
        unitType: UnitType.AEROSPACE,
        expectedTokenType: TokenUnitType.Aerospace,
      },
    ])(
      'projects non-Mek token and denies hill/building/water partial cover in UI projection for $label when combatState is undefined',
      ({ unitType, expectedTokenType }) => {
        const baseSession = buildEventOwnedWeaponAttackSession();
        const targetState: IUnitGameState = {
          ...baseSession.currentState.units.t1,
          unitType,
          combatState: undefined,
        };
        const combatState: IGameSession['currentState'] = {
          ...baseSession.currentState,
          units: {
            ...baseSession.currentState.units,
            t1: targetState,
          },
        };

        const visibleToken = unitStateToToken('t1', targetState, {
          name: 'Target',
          side: GameSide.Opponent,
        });
        expect(visibleToken.unitType).toBe(expectedTokenType);

        // Fog redaction must still hide unit class behind TokenUnitType.Mech.
        const hiddenToken = unitStateToToken(
          't1',
          targetState,
          { name: 'Target', side: GameSide.Opponent },
          {},
          { fogStatus: 'lastKnown', lastKnownPosition: { q: 2, r: 0 } },
          true,
        );
        expect(hiddenToken.unitType).toBe(TokenUnitType.Mech);

        const attackerToken = unitStateToToken(
          'a1',
          combatState.units.a1,
          { name: 'Attacker', side: GameSide.Player },
          { isSelected: true },
        );
        const uiWeapons = deriveUiUnitWeapons(
          baseSession,
          new Map([['a1', [MEDIUM_LASER]]]),
        ).a1;

        // MegaMek 48fcb2f64, ComputeTargetToHitMods.java:321-324.
        // A visible Battle Armor target costs this Mek +1 even in the open.
        const battleArmor = unitType === UnitType.BATTLE_ARMOR;
        for (const coverKind of [
          'none',
          'hill',
          'building',
          'water',
        ] as const) {
          const grid = makeGridWithCover(coverKind);
          const uiProjection = deriveCombatRangeHexes({
            attacker: attackerToken,
            targetUnitId: 't1',
            hexes: [{ q: 2, r: 0 }],
            grid,
            tokens: [attackerToken, visibleToken],
            weapons: uiWeapons,
            combatState,
          })[0];
          expect(uiProjection.targetPartialCover).toBe(false);
          expect(uiProjection.targetCoverModifier).toBe(0);
          expect(uiProjection.toHitNumber).toBe(battleArmor ? 5 : 4);
          expect(
            uiProjection.toHitModifiers?.filter(
              (m) => m.name === 'Battle Armor Target',
            ),
          ).toEqual(battleArmor ? [expect.objectContaining({ value: 1 })] : []);
          expect(
            uiProjection.toHitModifiers?.some(
              (m) => m.name === 'Partial Cover' || m.name === 'Hull-Down',
            ),
          ).toBe(false);

          // Token-only projection (omitted combatState) must also deny Mek cover.
          const tokenOnlyProjection = deriveCombatRangeHexes({
            attacker: attackerToken,
            targetUnitId: 't1',
            hexes: [{ q: 2, r: 0 }],
            grid,
            tokens: [attackerToken, visibleToken],
            weapons: uiWeapons,
          })[0];
          expect(tokenOnlyProjection.targetPartialCover).toBe(false);
          expect(tokenOnlyProjection.targetCoverModifier).toBe(0);
        }
      },
    );

    it.each([
      {
        label: 'legacy vehicle',
        targetOverrides: { unitType: 'CombatVehicle' as UnitType },
        incompleteShip: false,
      },
      {
        label: 'grounded DropShip',
        targetOverrides: SAMPLE_GROUNDED_DROPSHIP,
        incompleteShip: false,
      },
      {
        label: 'DropShip missing native damage data',
        targetOverrides: { unitType: UnitType.DROPSHIP },
        incompleteShip: true,
      },
    ])(
      'agrees on cover and declaration eligibility for a $label',
      ({ targetOverrides, incompleteShip }) => {
        const session = buildEventOwnedWeaponAttackSession({
          targetOverrides,
        });
        expect(session.currentState.units.t1.combatState?.kind).toBe(
          'aerospaceInit' in targetOverrides ? 'aero' : undefined,
        );

        for (const coverKind of ['hill', 'building', 'water'] as const) {
          const grid = makeGridWithCover(coverKind);
          const weaponsByUnit = new Map([['a1', [MEDIUM_LASER]]]);
          const input: IApplyAttackInput = {
            session,
            weaponsByUnit,
            attackerId: 'a1',
            targetId: 't1',
            weaponIds: ['ml-1'],
            grid,
            targetHex: { q: 2, r: 0 },
          };

          const committedProjection = deriveCommittedAttackProjection({
            input,
            weaponAttacks: buildWeaponAttacks(['ml-1'], [MEDIUM_LASER], 'a1'),
            targetHex: { q: 2, r: 0 },
          });
          expect(committedProjection?.targetPartialCover).toBe(false);
          expect(committedProjection?.targetCoverModifier).toBe(0);
          const after = declareInteractiveSessionAttackGroup(input);
          if (incompleteShip) {
            expect(committedProjection?.attackInvalidReason).toBe(
              'InvalidTarget',
            );
            expect(committedProjection?.toHitNumber).toBeUndefined();
            expect(after.events.slice(session.events.length)).toEqual([
              expect.objectContaining({
                type: GameEventType.AttackInvalid,
                payload: expect.objectContaining({
                  reason: 'InvalidTarget',
                  details: committedProjection?.attackInvalidDetails,
                }),
              }),
            ]);
            continue;
          }
          expect(committedProjection?.toHitNumber).toBe(4);
          const declared = latestAttackDeclared(after);
          expect(declared.toHitNumber).toBe(4);
          expect(
            declared.modifiers.some(
              (m) => m.name === 'Partial Cover' || m.name === 'Hull-Down',
            ),
          ).toBe(false);

          const audit = auditRangedAttackCalculation({
            projection: committedProjection,
            declared,
          });
          expect(audit.summary.findings).toBe(0);
        }
      },
    );

    it('denies cover in deriveTargetCoverState via projectedTargetUnit even if caller supplies a stale Mech token', () => {
      const grid = makeGridWithCover('hill');
      const session = buildEventOwnedWeaponAttackSession({
        targetOverrides: {
          unitType: 'CombatVehicle' as unknown as UnitType,
        },
      });
      const staleMechToken = {
        unitId: 't1',
        name: 'Stale Token',
        unitType: TokenUnitType.Mech as const,
        side: GameSide.Opponent,
        position: { q: 2, r: 0 },
        facing: Facing.North,
        isSelected: false,
        isValidTarget: true,
        isDestroyed: false,
        designation: 'ST',
      };

      const coverState = deriveTargetCoverState({
        grid,
        attackerPosition: { q: 0, r: 0 },
        targetPosition: { q: 2, r: 0 },
        visibleTargetToken: staleMechToken,
        projectedTargetUnit: session.currentState.units.t1,
      });

      expect(coverState.targetCover.partialCover).toBe(false);
      expect(coverState.targetCover.modifier).toBe(0);
    });
  });

  describe('converse case: vehicle combatState with omitted IGameUnit.unitType', () => {
    it('keeps declareAttack and deriveCommittedAttackProjection aligned on no partial cover (including compact AI path)', () => {
      const grid = makeGridWithCover('hill');
      const baseSession = buildEventOwnedWeaponAttackSession({
        targetOverrides: {
          unitType: UnitType.VEHICLE,
          vehicleInit: makeVehicleInit(),
        },
      });
      // Strip IGameUnit.unitType on the session unit definition while keeping
      // the event-owned combatState.kind === 'vehicle' envelope intact.
      const session: IGameSession = {
        ...baseSession,
        units: baseSession.units.map((unit) =>
          unit.id === 't1' ? { ...unit, unitType: undefined } : unit,
        ),
        currentState: {
          ...baseSession.currentState,
          units: {
            ...baseSession.currentState.units,
            t1: {
              ...baseSession.currentState.units.t1,
              unitType: undefined,
              combatState: {
                kind: 'vehicle',
                state: createVehicleCombatState({
                  unitId: 't1',
                  ...makeVehicleInit(),
                }),
              },
            },
          },
        },
      };
      // Verify via pure deriveCommittedAttackProjection + deriveTargetCoverState
      const weaponsByUnit = new Map([['a1', [MEDIUM_LASER]]]);
      const input: IApplyAttackInput = {
        session,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['ml-1'],
        grid,
        targetHex: { q: 2, r: 0 },
      };

      const committedProjection = deriveCommittedAttackProjection({
        input,
        weaponAttacks: buildWeaponAttacks(['ml-1'], [MEDIUM_LASER], 'a1'),
        targetHex: { q: 2, r: 0 },
      });
      expect(committedProjection?.targetPartialCover).toBe(false);
      expect(committedProjection?.toHitNumber).toBe(4);

      // And verify full authoritative commit with an event-owned vehicle session
      // whose session.units metadata omits unitType (no currentState patch).
      const eventOwnedStrippedMeta: IGameSession = {
        ...baseSession,
        units: baseSession.units.map((unit) =>
          unit.id === 't1' ? { ...unit, unitType: undefined } : unit,
        ),
      };
      const compactAfter = declareInteractiveSessionAttackGroup(
        { ...input, session: eventOwnedStrippedMeta },
        { compactRedundantEnrichment: true },
      );
      const compactDeclared = latestAttackDeclared(compactAfter);
      // Compact path preserves declareAttack's payload only when declareAttack
      // and committedProjection agree identically (same TN 4, no Partial Cover).
      expect(compactDeclared.toHitNumber).toBe(4);
      expect(compactDeclared.range).toBeUndefined();
      expect(
        compactDeclared.modifiers.some((m) => m.name === 'Partial Cover'),
      ).toBe(false);
    });
  });

  describe('intended MekStation v1 defaults preserved (controls)', () => {
    it('preserves BattleMech hull-down (+2 replacing +1 partial cover) and pilot wounds (+1/wound) across UI and AttackDeclared', () => {
      const grid = makeGridWithCover('hill');
      const session = buildEventOwnedWeaponAttackSession({
        attackerWounds: 2,
        targetOverrides: {
          unitType: UnitType.BATTLEMECH,
        },
        targetHullDown: true,
      });
      const weaponsByUnit = new Map([['a1', [MEDIUM_LASER]]]);
      const uiWeapons = deriveUiUnitWeapons(session, weaponsByUnit).a1;
      const uiTokens = buildUiTokens(session);
      const attackerToken = uiTokens.find((t) => t.unitId === 'a1')!;

      const uiProjection = deriveCombatRangeHexes({
        attacker: attackerToken,
        targetUnitId: 't1',
        hexes: [{ q: 2, r: 0 }],
        grid,
        tokens: uiTokens,
        weapons: uiWeapons,
        combatState: session.currentState,
      })[0];

      expect(uiProjection.targetPartialCover).toBe(true);
      expect(uiProjection.targetCoverModifier).toBe(0);
      expect(uiProjection.targetHullDownModifier).toBe(2);
      expect(uiProjection.toHitNumber).toBe(8);

      const input: IApplyAttackInput = {
        session,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['ml-1'],
        grid,
        targetHex: { q: 2, r: 0 },
      };
      const after = declareInteractiveSessionAttackGroup(input);
      const declared = latestAttackDeclared(after);
      expect(declared.toHitNumber).toBe(8);
      expect(declared.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Hull-Down', value: 2 }),
          expect.objectContaining({ name: 'Pilot Wounds', value: 2 }),
        ]),
      );
      expect(declared.modifiers.some((m) => m.name === 'Partial Cover')).toBe(
        false,
      );

      const audit = auditRangedAttackCalculation({
        projection: uiProjection,
        declared,
      });
      expect(audit.summary.findings).toBe(0);
    });
  });

  describe('weaponCategory propagation for Gunnery Specialist SPAs', () => {
    it('propagates category from engine weapons into UI store statuses, UI projection, and authoritative AttackDeclared', () => {
      const grid = makeGridWithCover('none');
      const session = buildEventOwnedWeaponAttackSession({
        attackerOverrides: {
          abilities: ['specialist'],
          designatedWeaponCategory: 'energy',
        },
        targetOverrides: {
          unitType: UnitType.BATTLEMECH,
        },
      });
      const weaponsByUnit = new Map([['a1', [MEDIUM_LASER, LRM_10]]]);

      // UI store weapon status projection carries single-owner inferred category
      const uiWeapons = deriveUiUnitWeapons(session, weaponsByUnit).a1;
      expect(uiWeapons.find((w) => w.id === 'ml-1')?.category).toBe(
        WeaponCategory.ENERGY,
      );
      expect(uiWeapons.find((w) => w.id === 'lrm-1')?.category).toBe(
        WeaponCategory.MISSILE,
      );

      const uiTokens = buildUiTokens(session);
      const attackerToken = uiTokens.find((t) => t.unitId === 'a1')!;

      // Single-category Energy volley: -1 specialist bonus -> TN 3
      const energyUi = deriveCombatRangeHexes({
        attacker: attackerToken,
        targetUnitId: 't1',
        hexes: [{ q: 2, r: 0 }],
        grid,
        tokens: uiTokens,
        weapons: [uiWeapons[0]],
        combatState: session.currentState,
      })[0];
      expect(energyUi.toHitNumber).toBe(3);
      expect(energyUi.toHitModifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Gunnery Specialist', value: -1 }),
        ]),
      );

      const energyInput: IApplyAttackInput = {
        session,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['ml-1'],
        grid,
        targetHex: { q: 2, r: 0 },
      };
      const energyDeclared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup(energyInput),
      );
      expect(energyDeclared.toHitNumber).toBe(3);
      expect(energyDeclared.modifiers).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Gunnery Specialist', value: -1 }),
        ]),
      );

      // Mixed-category volley (Medium Laser [Energy] + LRM 10 [Missile]):
      // Volley summary keeps primary Energy (-1 -> TN 3), per-weapon options
      // and committed AttackDeclared.weaponAttacks give ML TN 3 and LRM TN 5.
      const mixedUi = deriveCombatRangeHexes({
        attacker: attackerToken,
        targetUnitId: 't1',
        hexes: [{ q: 2, r: 0 }],
        grid,
        tokens: uiTokens,
        weapons: uiWeapons,
        combatState: session.currentState,
      })[0];
      expect(mixedUi.toHitNumber).toBe(3);
      expect(
        mixedUi.weaponRangeOptions.find((w) => w.weaponId === 'ml-1')
          ?.toHitNumber,
      ).toBe(3);
      expect(
        mixedUi.weaponRangeOptions.find((w) => w.weaponId === 'lrm-1')
          ?.toHitNumber,
      ).toBe(5);
      expect(
        mixedUi.weaponRangeOptions.find((w) => w.weaponId === 'lrm-1')
          ?.toHitModifiers,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Gunnery Specialist', value: 1 }),
        ]),
      );

      const mixedInput: IApplyAttackInput = {
        session,
        weaponsByUnit,
        attackerId: 'a1',
        targetId: 't1',
        weaponIds: ['ml-1', 'lrm-1'],
        grid,
        targetHex: { q: 2, r: 0 },
      };
      const mixedProjection = deriveCommittedAttackProjection({
        input: mixedInput,
        weaponAttacks: buildWeaponAttacks(
          ['ml-1', 'lrm-1'],
          [MEDIUM_LASER, LRM_10],
          'a1',
        ),
        targetHex: { q: 2, r: 0 },
      });
      const mixedDeclared = latestAttackDeclared(
        declareInteractiveSessionAttackGroup(mixedInput),
      );
      expect(mixedDeclared.toHitNumber).toBe(3);
      expect(
        mixedDeclared.weaponAttacks?.find((w) => w.weaponId === 'ml-1')
          ?.toHitNumber,
      ).toBe(3);
      expect(
        mixedDeclared.weaponAttacks?.find((w) => w.weaponId === 'lrm-1')
          ?.toHitNumber,
      ).toBe(5);
      expect(
        mixedDeclared.weaponAttacks?.find((w) => w.weaponId === 'lrm-1')
          ?.modifiers,
      ).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ name: 'Gunnery Specialist', value: 1 }),
        ]),
      );

      const audit = auditRangedAttackCalculation({
        projection: mixedProjection,
        declared: mixedDeclared,
      });
      expect(audit.summary.findings).toBe(0);
    });
  });
});
