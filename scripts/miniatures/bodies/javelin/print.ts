/** Keep the posed legs and helmet. The two six-tube launchers are fused into
 * the twisted chest. Discard that entire shell along with the raised arms. */
import type { IPinnedInput } from '../../sourceFiles';

import { type IShell } from '../measure';
import { type Mesh } from '../mesh';
import { pickShells, upright } from '../printCut';
import { eachSide, type Side } from '../shapes';
import { place } from '../solids';
import { middleOf } from '../stinger/faces';

/** "Jorvalin - American Mecha" by theFriskyWizard, CC BY-NC 4.0.
 * https://www.thingiverse.com/thing:5386911 */
export const JAVELIN_PRINT: IPinnedInput = {
  original: 'Javelin_V2_Posed_.stl',
  sha256: 'f0aef0f5f4aaed5ba23a60fe10f9ed62b32e2bceef500f0b009ee0e5e2ab8800',
};

export interface ILeg {
  readonly side: Side;
  readonly tag: string;
  readonly hip: Mesh;
  readonly thigh: Mesh;
  readonly knee: Mesh;
  readonly calf: Mesh;
  readonly ankle: Mesh;
  readonly boot: Mesh;
  readonly toe: Mesh;
  readonly jets: Mesh[];
}

export function posedParts(print: Mesh) {
  const { take } = pickShells('Javelin', upright(print, '-y'));
  const middle = (b: IShell) => b.lo[0] < 0 && b.hi[0] > 0;
  const dome = take('dome', (b) => middle(b) && b.hi[2] > 98 && b.lo[2] > 80);
  const pelvis = take(
    'pelvis',
    (b) => middle(b) && b.lo[2] > 40 && b.hi[2] < 60,
  );
  const [x, y] = middleOf(pelvis);
  const center = (mesh: Mesh) => place(mesh, { at: [-x, -y, 0] });
  const legs: ILeg[] = [];
  eachSide((side, tag) => {
    const limb = (name: string, match: (s: IShell) => boolean) =>
      center(
        take(name + tag, (b) => side * (b.hi[0] + b.lo[0]) > 0 && match(b)),
      );
    const joint = (name: string, z: number) =>
      limb(
        name,
        (b) =>
          b.lo[2] < z &&
          b.hi[2] > z &&
          b.size[2] < 10 &&
          b.size[0] >= 6 &&
          b.hi[1] < 22,
      );
    const thigh = limb('thigh', (b) => b.lo[2] < 32 && b.hi[2] > 50);
    const calf = limb('calf', (b) => b.lo[2] < 13 && b.hi[2] > 24);
    const hip = joint('hip', 52);
    const knee = joint('knee', 28);
    const ankle = joint('ankle', 10);
    const boot = joint('boot', 6);
    const toe = limb(
      'toe',
      (b) => b.lo[2] < 1 && b.hi[2] < 5 && b.size[2] > 3 && b.size[0] > 6,
    );
    const jets = [18, 37].map((z) => joint('jet', z));
    legs.push({ side, tag, hip, thigh, knee, calf, ankle, boot, toe, jets });
  });
  return { pelvis: center(pelvis), dome, legs };
}
