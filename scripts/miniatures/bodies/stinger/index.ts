/**
 * The Stinger STG-3R: UnrestedGuy's print (CC BY-NC-SA) with a head, a jump
 * pack, gun housings, stock guns, plates, panels, sockets and jets of our own,
 * split and joined so that a lost section leaves whole. Parts named WEAPON-*
 * are the stock guns, each its own closed shell.
 */
import { SIDE_CUT_SHARE } from '../galleryCuts';
import { bounds } from '../measure';
import { partList, type IPart, type Mesh } from '../mesh';
import { back } from './back';
import { forearms } from './forearms';
import { head } from './head';
import { CORE_HALF, FLANK_IN } from './layout';
import { legs } from './legs';
import { neck } from './neck';
import { printShells, STINGER_PRINT } from './print';
import { shoulders } from './shoulders';
import { torso } from './torso';

export { STINGER_PRINT };

/** A lost side torso leaves whole only while the gallery's cut falls into the
 * split of the chest, and that cut follows the body's widest parts. */
function checkSideCut(parts: readonly IPart[]): void {
  const { size } = bounds(parts.flatMap(({ mesh }) => mesh));
  const cut = SIDE_CUT_SHARE * size[0];
  if (!(cut > CORE_HALF && cut < FLANK_IN))
    throw Error(
      `Stinger: the side torso cut at ${cut.toFixed(3)} misses the split from ${CORE_HALF} to ${FLANK_IN}`,
    );
}

/** The body, from the artist's print as downloaded. */
export function stinger(print: Mesh): IPart[] {
  const artist = printShells(print);
  const { parts, part } = partList();
  torso(artist, part);
  artist.rest.forEach((mesh, i) => part('print' + i, mesh));
  shoulders(artist, part);
  forearms(artist, part);
  legs(artist, part);
  head(artist, part);
  neck(part);
  back(part);
  checkSideCut(parts);
  return parts;
}
