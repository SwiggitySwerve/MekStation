/**
 * BattleMaster BLR-1G, original MekStation design. The bridge, broadside
 * shutters and rifle are permanent. Even the default weapons are fitted
 * live so a printed barrel cannot commandeer a different variant's seat.
 * @spec docs/miniature-weapon-mounts.md
 */
import { partList, type IPart } from '../mesh';
import { arms } from './arms';
import { bridge } from './bridge';
import { legs } from './legs';
import { torso } from './torso';

export function battleMaster(): IPart[] {
  const { parts, part } = partList();
  bridge(part);
  torso(part);
  arms(part);
  legs(part);
  return parts;
}
