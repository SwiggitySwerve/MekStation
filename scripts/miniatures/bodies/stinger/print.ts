/**
 * The artist's Stinger print: the pinned file and its shells.
 */
import { type IPinnedInput } from '../../sourceFiles';
import { bounds, check, type IBounds, type IShell } from '../measure';
import { type Mesh } from '../mesh';
import { closeGaps, pickShells, upright } from '../printCut';
import { mirrorX } from '../shapes';
import { middleOf } from './faces';

/** UnrestedGuy, "Stinger Battlemech", thingiverse.com/thing:7310347,
 * CC BY-NC-SA 4.0. The file is downloaded by hand and never committed. */
export const STINGER_PRINT: IPinnedInput = {
  original: 'B-StinJaRest.stl',
  sha256: 'c1c96655d0e38b3e9f7dc8b51de088861d0eb20526710b2e9ccee5c34d47af41',
};

/** Shells of either side that the build works on. */
const LIMBS = [
  'pauldron',
  'shoulder',
  'jetInner',
  'jetOuter',
  'jetLower',
  'forearm',
  'tubeUpper',
  'tubeLower',
  'thigh',
  'shin',
] as const;

export type Limbs = Record<(typeof LIMBS)[number], Mesh>;

/** Shells of either side that parts of our own replace, top to bottom. */
const HEAD_FINS = ['upper head fin', 'middle head fin', 'lower head fin'];
const CALF_JETS = ['upper calf jet', 'middle calf jet', 'lower calf jet'];

export interface IPrintShells {
  readonly torso: Mesh;
  readonly right: Limbs;
  readonly left: Limbs;
  /** Replaced, but parts of our own take their place from these. The calf jets
   * are those of the right leg: the bank outboard of the knee and the one
   * inboard of it, top to bottom. */
  readonly noseGun: Mesh;
  readonly aerial: Mesh;
  readonly calfJets: { readonly outer: Mesh[]; readonly inner: Mesh[] };
  readonly pelvis: Mesh;
  /** The other shells that stay as they are. */
  readonly rest: readonly Mesh[];
}

const topDown = ({ hi }: IShell): number => -hi[2];

/** The artist's shells, those of the limbs closed. Those in the middle and on the right are told
 * apart by coarse rules, from the head down and each among the shells that are
 * still left; those on the left by mirroring their partner. */
export function printShells(print: Mesh): IPrintShells {
  const { take, takeRow, rest } = pickShells('Stinger', upright(print, '+x'));
  const middle = ({ lo, hi }: IBounds): boolean => lo[0] < 0 && hi[0] > 0;
  const torso = take('torso', (s) => middle(s) && s.size[0] > 30);
  const aerial = take('aerial', (s) => middle(s) && s.hi[2] > 99);
  const pelvis = take(
    'pelvis',
    (s) => middle(s) && s.size[0] > 10 && s.hi[2] < 70,
  );
  const noseGun = take(
    'nose gun',
    (s) => middle(s) && s.lo[1] > 10 && s.size[0] < 10,
  );

  const found: Array<readonly [name: string, mesh: Mesh]> = [];
  const row = (
    names: readonly string[],
    test: (s: IShell) => boolean,
    rank = topDown,
  ): Mesh[] => {
    const right = takeRow(
      names.map((name) => 'right ' + name),
      (s) => s.lo[0] > 0 && test(s),
      rank,
    );
    right.forEach((mesh, i) => found.push([names[i], mesh]));
    return right;
  };
  row(HEAD_FINS, (s) => s.lo[2] > 80);
  // Nothing else reaches out this far.
  row(['tubeUpper', 'tubeLower'], (s) => s.hi[0] > 36);
  row(['pauldron'], (s) => s.hi[2] > 80);
  row(
    ['jetInner', 'jetOuter'],
    (s) => s.lo[2] > 70,
    (s) => s.lo[0],
  );
  row(['shoulder'], (s) => s.lo[2] > 60 && s.hi[2] > 75);
  row(['jetLower'], (s) => s.lo[2] > 60);
  row(['forearm'], (s) => s.lo[2] > 40 && s.lo[2] < 50 && s.hi[2] > 55);
  row(['thigh'], (s) => s.lo[2] < 40 && s.hi[2] > 50);
  const [shin] = row(['shin'], (s) => s.lo[2] < 15 && s.hi[2] > 35);
  const [knee] = middleOf(shin);
  // Between the foot and the knee.
  const onCalf = (s: IShell): boolean => s.lo[2] > 10 && s.hi[2] < 30;
  const outer = row(CALF_JETS, (s) => onCalf(s) && s.lo[0] > knee);
  const inner = row(CALF_JETS, (s) => onCalf(s) && s.hi[0] < knee);

  const mirrored = found.map(([name, mesh]): [string, Mesh] => {
    const own = bounds(mirrorX(mesh));
    const partner = ({ lo, hi }: IShell): boolean =>
      [0, 1, 2].every(
        (j) =>
          Math.abs(lo[j] - own.lo[j]) < 0.5 &&
          Math.abs(hi[j] - own.hi[j]) < 0.5,
      );
    return [name, take('left ' + name, partner)];
  });
  const limbs = (side: ReadonlyArray<readonly [string, Mesh]>): Limbs => {
    const shells = new Map(side);
    return Object.fromEntries(
      LIMBS.map((name) => {
        const mesh = shells.get(name)!;
        return [name, check(mesh).open ? closeGaps(mesh) : mesh];
      }),
    ) as Limbs;
  };
  return {
    torso,
    right: limbs(found),
    left: limbs(mirrored),
    noseGun,
    aerial,
    pelvis,
    calfJets: { outer, inner },
    rest: rest(),
  };
}
