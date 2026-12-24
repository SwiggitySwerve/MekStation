/**
 * The artist's Cyclops print: the pinned file and its shells.
 */
import { type IPinnedInput } from '../../sourceFiles';
import { type IShell } from '../measure';
import { type Mesh } from '../mesh';
import { pickShells } from '../printCut';

/** JamesJuniper, "Battletech Cyclops", thingiverse.com/thing:7352896,
 * CC BY-NC-SA. The file is downloaded by hand and never committed. */
export const CYCLOPS_PRINT: IPinnedInput = {
  original: 'Battletech_Cyclops.stl',
  sha256: 'e86f564badca3c86eeb056a19389f27bedad00f947785516b79a5affb1239310',
};

export interface IPrintShells {
  readonly armR: Mesh;
  readonly armL: Mesh;
  readonly torso: Mesh;
  readonly head: Mesh;
  readonly legR: Mesh;
  readonly legL: Mesh;
  readonly pelvis: Mesh;
  /** The right side's joint balls. */
  readonly shoulderBall: Mesh;
  readonly hipBall: Mesh;
}

/** The shells the body is built on. The print's four joint balls, at the
 * shoulders and hips, are left out of the body: our sockets replace them,
 * standing where the right side's balls are. */
export function printShells(mesh: Mesh): IPrintShells {
  const { take } = pickShells('Cyclops', mesh);
  const mid = (s: IShell, axis: number): number =>
    (s.lo[axis] + s.hi[axis]) / 2;
  const arm = (s: IShell): boolean => s.mesh.length > 10000;
  const leg = (s: IShell): boolean => s.lo[2] < 1;
  // A small round shell, as wide as it is deep and high.
  const ball = (s: IShell): boolean =>
    s.mesh.length > 1000 &&
    Math.max(...s.size) - Math.min(...s.size) < 0.5 &&
    s.size[0] < 14;
  return {
    armR: take('right arm', (s) => arm(s) && mid(s, 0) > 0),
    armL: take('left arm', (s) => arm(s) && mid(s, 0) < 0),
    torso: take('torso', (s) => s.size[0] > 40 && s.hi[2] > 99),
    head: take('head', (s) => s.lo[2] > 80 && s.size[0] < 20 && s.size[0] > 15),
    legR: take('right leg', (s) => leg(s) && mid(s, 0) > 0),
    legL: take('left leg', (s) => leg(s) && mid(s, 0) < 0),
    pelvis: take(
      'pelvis',
      (s) =>
        s.lo[2] > 40 &&
        s.hi[2] < 70 &&
        s.size[0] > 15 &&
        Math.abs(mid(s, 0)) < 1,
    ),
    shoulderBall: take(
      'right shoulder ball',
      (s) => ball(s) && mid(s, 0) > 0 && mid(s, 2) > 65,
    ),
    hipBall: take(
      'right hip ball',
      (s) => ball(s) && mid(s, 0) > 0 && mid(s, 2) < 65,
    ),
  };
}
