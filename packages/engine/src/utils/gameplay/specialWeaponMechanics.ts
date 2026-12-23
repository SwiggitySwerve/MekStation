/**
 * Special Weapon Mechanics Module (Facade)
 *
 * Implements BattleTech special weapon resolution:
 * - LB-X: slug (standard) vs cluster (cluster table, -1 to-hit) modes
 * - AMS: Reduce incoming missile cluster hits
 * - Artemis IV/V: +2/+3 cluster table roll bonus
 * - Narc/iNarc: +2 cluster table roll bonus for missiles vs marked target
 * - TAG: Designate target for semi-guided LRM
 * - MRM with an Apollo: -1 to the cluster roll
 * - Streak SRM: All-or-nothing (verification)
 *
 * This module re-exports from focused subdirectory modules for better organization.
 *
 * @spec openspec/changes/full-combat-parity/specs/weapon-system/spec.md
 */

export { type DiceRoller } from './diceTypes';

export * from './specialWeaponMechanics/types';
export * from './specialWeaponMechanics/autocannonMechanics';
export * from './specialWeaponMechanics/missileMechanics';
export * from './specialWeaponMechanics/defensiveSystems';
export * from './specialWeaponMechanics/iNarcPodLifecycle';
