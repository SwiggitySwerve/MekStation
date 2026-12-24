/** To-hit modifiers for what a target's troopers are trained or built to do. */
import type { IToHitModifierDetail } from '@/types/gameplay';
import type { ITargetState } from '@/types/gameplay/CombatContextTypes';

import { TerrainType } from '@/types/gameplay/TerrainTypes';

import { hasSPA } from './canonicalize';

/** ComputeAbilityMods.java:263 (MegaMek 48fcb2f64). */
const URBAN_TERRAIN: ReadonlySet<string> = new Set([
  TerrainType.Pavement,
  TerrainType.Road,
  TerrainType.Rubble,
  TerrainType.Building,
  TerrainType.Rough,
]);

/**
 * +1 against an Urban Guerrilla in urban terrain (ComputeAbilityMods.java:
 * 260-266) and +1 against leg infantry with prosthetic MASC
 * (ComputeTargetToHitMods.java:336-339).
 */
export function calculateInfantryTargetModifiers(
  target: Pick<ITargetState, 'abilities' | 'terrainFeatures' | 'legMasc'>,
): IToHitModifierDetail[] {
  const modifiers: IToHitModifierDetail[] = [];
  if (
    hasSPA(target.abilities ?? [], 'urban_guerrilla') &&
    target.terrainFeatures?.some(({ type }) => URBAN_TERRAIN.has(type))
  ) {
    modifiers.push({
      name: 'Urban Guerrilla',
      value: 1,
      source: 'spa',
      description: 'Urban Guerrilla: target in urban terrain (+1)',
    });
  }
  if (target.legMasc) {
    modifiers.push({
      name: 'Prosthetic leg MASC',
      value: 1,
      source: 'spa',
      description: 'Prosthetic leg MASC: target on foot (+1)',
    });
  }
  return modifiers;
}
