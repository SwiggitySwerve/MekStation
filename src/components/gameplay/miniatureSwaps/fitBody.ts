/**
 * Fits a loadout to a body by the model's id. This file brings the points and
 * shapes of every body, which is a lot of data, so the game only reaches it
 * through `fitter.ts`, when it draws such a body.
 * @spec docs/miniature-weapon-mounts.md
 */
import type { IMiniatureMount } from '../miniatureWorkshop/loadout/types';

import { bodySeats } from './fittings';
import { fitWeapons, type IWeaponFit, type ShapeChoices } from './fitWeapons';

export function fitBody(
  modelId: string,
  loadout: readonly IMiniatureMount[],
  tonnage: number,
  choices?: ShapeChoices,
): IWeaponFit {
  const seats = bodySeats(modelId);
  if (!seats) throw Error('No connection points for ' + modelId);
  return fitWeapons(seats, loadout, tonnage, choices);
}
