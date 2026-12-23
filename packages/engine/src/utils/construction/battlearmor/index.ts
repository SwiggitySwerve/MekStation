/**
 * Battle Armor Construction Utilities
 *
 * Barrel export for all BA construction modules.
 *
 * @spec openspec/changes/add-battlearmor-construction/specs/battle-armor-unit-system/spec.md
 */

export * from './antiMech';
export * from './armor';
export * from './battleArmorBV';
export * from './battleArmorBVAdapter';
export * from './chassis';
export * from './manipulators';
export * from './mass';
export * from './movement';
export { deriveBattleArmorSourceMass } from './sourceMassAdapter';
export type {
  BattleArmorSourceMassFacts,
  BattleArmorBlkSource,
} from './sourceMassAdapter';
export * from './squad';
export * from './suitMass';
export * from './validation';
export * from './weaponGates';
