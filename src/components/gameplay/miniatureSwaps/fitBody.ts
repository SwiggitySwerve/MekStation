/**
 * Fits loadouts to one body, by the model's id. This file brings every weapon
 * shape, and then loads the points of that body. The game only reaches it
 * through `fitter.ts`, when it draws such a body.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';

import { loadBodySeats } from './fittings';
import { fitWeapons, type IWeaponFit, type ShapeChoices } from './fitWeapons';

export type FitBody = (
  loadout: readonly IMiniatureMount[],
  tonnage: number,
  choices?: ShapeChoices,
) => IWeaponFit;

export async function bodyFitter(modelId: string): Promise<FitBody> {
  const seats = await loadBodySeats(modelId);
  return (loadout, tonnage, choices) =>
    fitWeapons(seats, loadout, tonnage, choices);
}
