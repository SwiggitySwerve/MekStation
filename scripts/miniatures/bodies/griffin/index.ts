/**
 * Griffin GRF-1N, an original MekStation design. The two stock weapons lift
 * off closed faces. All versions share the cab, drum and gun housings.
 * @spec docs/miniature-weapon-mounts.md
 */
import { partList, type IPart } from '../mesh';
import { arms } from './arms';
import { landingGear } from './legs';
import { cab, chest, launchDrum } from './torso';

export function griffin(): IPart[] {
  const { part, parts } = partList();
  cab(part);
  chest(part);
  launchDrum(part);
  arms(part);
  landingGear(part);
  return parts;
}
