/**
 * Commando COM-2D, an original MekStation design. The chest and forearms
 * carry pairs of closed doors. Even the stock launchers use ordinary mounts
 * so a second launcher never has to share a printed bay.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { partList, type IPart } from '../mesh';
import { eachSide } from '../shapes';
import { arm } from './arm';
import { head } from './head';
import { hips, leg } from './legs';
import { centreTorso, sideTorso } from './torso';

export function commando(): IPart[] {
  const { part, parts } = partList();
  head(part);
  centreTorso(part);
  hips(part);
  eachSide((sign) => {
    sideTorso(part, sign);
    arm(part, sign);
    leg(part, sign);
  });
  return parts;
}
