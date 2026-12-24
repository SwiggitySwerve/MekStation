/**
 * Shadow Hawk SHD-2H, an original MekStation design: a heavy-legged,
 * deep-chested trooper. Every surface is authored here or in the shared body
 * helpers; no outside model or picture was used. Parts named WEAPON-* are the
 * stock weapons, each its own closed shell so the gallery fitter can lift it
 * out.
 */
import { partList, type IPart } from '../mesh';
import { arms } from './arms';
import { back } from './back';
import { head } from './head';
import { hips } from './hips';
import { legs } from './legs';
import { skeleton } from './skeleton';
import { centreTorso, chestWeapons, sideTorsos } from './torso';

/** The parts in the order their triangles are written. */
export function shadowHawk(): IPart[] {
  const { parts, part } = partList();
  const joints = skeleton(part);
  head(part);
  centreTorso(part);
  sideTorsos(part);
  chestWeapons(part);
  back(part);
  arms(part);
  hips(part);
  legs(joints, part);
  return parts;
}
