import type { IApplyAttackInput } from '@/engine/InteractiveSession.actions.attackTypes';
/**
 * The F3 cover and weapon category cases that read the gameplay store weapon
 * projection. The engine-only cases and the MegaMek references are in
 * the engine's `InteractiveSession.attackProjection.f3CoverAndCategory.test.ts`.
 */
import type { IWeapon } from '@/simulation/ai/types';
import type {
  IGameSession,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';

import {
  MEDIUM_LASER,
  makeGridWithCover,
  buildEventOwnedWeaponAttackSession,
  latestAttackDeclared,
} from '@/engine/__tests__/InteractiveSession.attackProjection.f3CoverAndCategory.test-helpers';
import { declareInteractiveSessionAttackGroup } from '@/engine/InteractiveSession.actions.attack';
import { deriveCommittedAttackProjection } from '@/engine/InteractiveSession.actions.attackProjection';
import { unitStateToToken } from '@/lib/battle-session/unitStateToToken';
import { setInteractiveSessionLogic } from '@/stores/useGameplayStore.session';
import { WeaponCategory } from '@/types/equipment/weapons/interfaces';
import { GameSide, TokenUnitType } from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { deriveCombatRangeHexes } from '@/utils/gameplay/combatProjection';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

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

function deriveUiUnitWeapons(
  session: IGameSession,
  weaponsByUnit: ReadonlyMap<string, readonly IWeapon[]>,
): Record<string, readonly IWeaponStatus[]> {
  let captured: Record<string, readonly IWeaponStatus[]> = {};
  const fakeInteractiveSession = {
    getSession: () => session,
    getUnitWeapons: (unitId: string) => weaponsByUnit.get(unitId) ?? [],
    hasUnitWeaponRoster: () => false,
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
          const grid = makeGridWithCover(coverKind, true);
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
          // Under a level of water a low unit is out of sight; a VTOL flies.
          const sunk = coverKind === 'water' && unitType !== UnitType.VTOL;
          expect(uiProjection.toHitNumber).toBe(
            sunk ? undefined : battleArmor ? 5 : 4,
          );
          expect(
            uiProjection.toHitModifiers?.filter(
              (m) => m.name === 'Battle Armor Target',
            ),
          ).toEqual(
            sunk
              ? undefined
              : battleArmor
                ? [expect.objectContaining({ value: 1 })]
                : [],
          );
          expect(
            uiProjection.toHitModifiers?.some(
              (m) => m.name === 'Partial Cover' || m.name === 'Hull-Down',
            ),
          ).toBe(sunk ? undefined : false);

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
    });
  });
});
