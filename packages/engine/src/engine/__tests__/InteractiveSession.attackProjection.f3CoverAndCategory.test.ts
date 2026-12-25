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

import type { IGameSession } from '@/types/gameplay';

import {
  Facing,
  GameEventType,
  GameSide,
  TokenUnitType,
} from '@/types/gameplay';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import { deriveTargetCoverState } from '@/utils/gameplay/combatProjection.rangeHexState';
import { SAMPLE_GROUNDED_DROPSHIP } from '@/utils/gameplay/gameState/__tests__/initialization.combatState.fixtures';
import { createVehicleCombatState } from '@/utils/gameplay/vehicleDamage';
import { buildWeaponAttacks } from '@/utils/gameplay/weaponAttackBuilder';

import type { IApplyAttackInput } from '../InteractiveSession.actions.attackTypes';

import { declareInteractiveSessionAttackGroup } from '../InteractiveSession.actions.attack';
import { deriveCommittedAttackProjection } from '../InteractiveSession.actions.attackProjection';
import {
  LEGACY_VEHICLE,
  makeVehicleInit,
} from './attackProjectionOpening.test-helpers';
import {
  MEDIUM_LASER,
  makeGridWithCover,
  buildEventOwnedWeaponAttackSession,
  latestAttackDeclared,
} from './InteractiveSession.attackProjection.f3CoverAndCategory.test-helpers';

describe('F3 cover eligibility and weaponCategory projection parity', () => {
  describe('non-Mek targets with and without native combat state', () => {
    it.each([
      {
        label: 'legacy vehicle',
        targetOverrides: { unitType: LEGACY_VEHICLE },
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
          const grid = makeGridWithCover(coverKind, true);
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
          if (coverKind === 'water' && !('aerospaceInit' in targetOverrides)) {
            // A vehicle under a level of water is out of sight of the laser.
            expect(committedProjection?.toHitNumber).toBeUndefined();
            expect(
              after.events.slice(session.events.length).map(({ type }) => type),
            ).toEqual([GameEventType.AttackInvalid]);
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
        }
      },
    );

    it('denies cover in deriveTargetCoverState via projectedTargetUnit even if caller supplies a stale Mech token', () => {
      const grid = makeGridWithCover('hill');
      const session = buildEventOwnedWeaponAttackSession({
        targetOverrides: {
          unitType: LEGACY_VEHICLE,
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
      const grid = makeGridWithCover('hill', true);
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
});
