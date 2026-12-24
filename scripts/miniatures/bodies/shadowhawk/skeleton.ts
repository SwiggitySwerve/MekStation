/**
 * What lies under the Shadow Hawk's armour: pelvis and waist, the back of the
 * centre torso with the ribs a lost side torso exposes, joint hardware, struts
 * and hands.
 */
import { hand } from '../hand';
import { add, lerp, type AddPart } from '../mesh';
import {
  ball,
  beam,
  box,
  eachSide,
  mx,
  slab,
  sx,
  xdrum,
  zdrum,
  type Side,
} from '../shapes';
import {
  CENTRE_EDGE,
  CHEST_BACK_FRONT,
  CHEST_TOP,
  JOINTS,
  KNEE_SHARE,
  PLATE_BACK,
  STANCE,
  WAIST,
  WAIST_RING_R,
  type ILegJoints,
} from './layout';

function pelvisAndWaist(part: AddPart): void {
  part(
    'pelvis-core',
    slab(
      [
        [48.4, -3.6, 3.6, -4, 4.2],
        [52, -6.2, 6.2, -6, 6],
        [57.4, -5.4, 5.4, -5.4, 5.4],
      ],
      1.2,
    ),
  );
  part('waist-core', zdrum([0, 0, WAIST + 0.4], 5, 9.8));
  part('waist-ring-lower', zdrum([0, 0, WAIST - 1.6], 7.4, 2.8));
  part('waist-ring-upper', zdrum([0, 0, WAIST + 1.8], WAIST_RING_R, 2.8));
}

function torsoCore(part: AddPart): void {
  // The straight middle of the back slab: [x0, x1, y0, y1].
  const wall = [-9.3, 9.3, -7.6, CHEST_BACK_FRONT] as const;
  part(
    'chest-back',
    slab(
      [
        [64.4, -5.4, 5.4, -5.4, CHEST_BACK_FRONT],
        [69, -8, 8, -6.6, CHEST_BACK_FRONT],
        [72, ...wall],
        [80.4, ...wall],
        [CHEST_TOP, -7.8, 7.8, -5.8, PLATE_BACK],
      ],
      1.4,
    ),
  );
  eachSide((s, tag) => {
    const inner = 8.2;
    const rib = sx(s, inner, CENTRE_EDGE);
    // Fore and aft span of the top rib and the sill.
    const deep = [-6, 7.4] as const;
    part('bulkhead-front' + tag, box(...rib, 6, 10.2, 68.4, 81.8, 0.3));
    part('bulkhead-rear' + tag, box(...rib, -8.2, -5, 68.4, CHEST_TOP, 0.3));
    part('bulkhead-top' + tag, box(...rib, ...deep, 81.4, CHEST_TOP, 0.3));
    part('bulkhead-sill' + tag, box(...rib, ...deep, 68.2, 70.4, 0.3));
    part(
      'bulkhead-brace' + tag,
      box(...sx(s, inner, 9.6), -5.4, 7, 76.4, 78, 0.3),
    );
    // Closes the hairline between centre and side torso, and joins the two.
    // It crosses the cut, so its cut face shows after a side torso is lost:
    // keep it paper thin and inside the rear rib and the side torso.
    part(
      'torso-web' + tag,
      box(...sx(s, 8.6, 11.2), -5.9, -5.55, 70.4, CHEST_TOP, 0.08),
    );
  });
}

function arm(s: Side, tag: string, part: AddPart): void {
  const mirrored = mx(s);
  const n: AddPart = (name, mesh) => part(name + tag, mesh);
  // The socket stays on the torso: it is what shows after the arm is lost.
  const [, sy, sz] = JOINTS.shoulder;
  n('shoulder-socket', xdrum([17.6 * s, sy, sz], 3.6, 2.6, s, 8));
  n('shoulder-neck', xdrum([20.8 * s, sy, sz], 2.6, 4.6, s, 8));
  n('shoulder-ball', ball(mirrored(JOINTS.shoulder), 3.8));
  const shoulder = mirrored(JOINTS.shoulder);
  const elbow = mirrored(JOINTS.elbow);
  const wrist = mirrored(JOINTS.wrist);
  n(
    'upper-strut',
    beam(
      add(shoulder, [0, 0, -1]),
      add(elbow, [0, 0, 1.4]),
      [5.4, 5.6],
      [5, 5.2],
      1.2,
    ),
  );
  n('elbow', xdrum(elbow, 3.4, 8, s, 8));
  n(
    'forearm-strut',
    beam(
      lerp(elbow, wrist, 0.06),
      lerp(elbow, wrist, 0.95),
      [5, 5],
      [5, 5],
      1.2,
    ),
  );
  hand(JOINTS.wrist, s, n);
}

/** Joints and inner struts of one leg. Returns the posed joints for the armour. */
function leg(s: Side, tag: string, part: AddPart): ILegJoints {
  const mirrored = mx(s);
  const dy = s > 0 ? STANCE.right : STANCE.left;
  const hip = mirrored(JOINTS.hip);
  const knee = add(mirrored(JOINTS.knee), [0, dy * KNEE_SHARE, 0]);
  const ankle = add(mirrored(JOINTS.ankle), [0, dy, 0]);
  const n: AddPart = (name, mesh) => part(name + tag, mesh);
  const [, hy, hz] = JOINTS.hip;
  n('hip-drum', xdrum([6.4 * s, hy, hz + 0.6], 3.1, 6, s, 8));
  n(
    'thigh-strut',
    beam(lerp(hip, knee, 0.04), lerp(hip, knee, 0.96), [5, 5.4]),
  );
  n('knee-drum', xdrum(knee, 3.6, 8.4, s, 8));
  n(
    'shin-strut',
    beam(lerp(knee, ankle, 0.04), lerp(knee, ankle, 0.96), [5, 5.4]),
  );
  n('ankle-drum', xdrum(ankle, 3, 8.6, s, 8));
  return { hip, knee, ankle };
}

export function skeleton(part: AddPart): Record<Side, ILegJoints> {
  pelvisAndWaist(part);
  torsoCore(part);
  const posed = {} as Record<Side, ILegJoints>;
  eachSide((s, tag) => {
    arm(s, tag, part);
    posed[s] = leg(s, tag, part);
  });
  return posed;
}
