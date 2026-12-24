/**
 * The Cyclops torso: the artist's hull trimmed and split so that a lost side
 * leaves whole, the rebuilt pods and weapons, the back, the joints and the
 * waist.
 */
import {
  add as add3,
  type AddPart,
  type Mesh,
  type Point2,
  type Vec3,
} from '../mesh';
import { keepBehind } from '../printCut';
import {
  barrel,
  facePart,
  mirrorX,
  pairs,
  ring,
  turned,
  xdrum,
} from '../shapes';
import { block, lathe, place } from '../solids';
import {
  CORE_HALF,
  DECK_FRONT,
  DECK_START,
  HIP_SOCKET,
  PLUG_TOP,
  RIB,
  SHOULDER_SOCKET,
} from './layout';
import { backPack, exhaust, PACK_BACK } from './outline';
import {
  launcherRack,
  octagon,
  onPlane,
  plate,
  pocketed,
  pod,
  rect,
  SIDES,
  type Plane,
} from './parts';
import { type ISurvey } from './survey';

/** The hull is cut back to here, where the rebuilt pods start. */
const HULL_FRONT = 13.1;
/** Where the side pieces start: a hair outside the core. */
const SIDE_IN = CORE_HALF + 0.01;

/** The artist's hull behind the pod fronts, in four pieces. The gap between
 * core and sides keeps them separate shells; the bulkhead ribs bridge it. The neck post that rises inside the head is
 * trimmed to a flat plug under a collar, and the rear deck behind it stays. */
export function hullPieces(torso: Mesh, add: AddPart): void {
  const trunk = keepBehind(torso, [0, HULL_FRONT, 0], [0, 1, 0]);
  const core = keepBehind(
    keepBehind(trunk, [-CORE_HALF, 0, 0], [-1, 0, 0]),
    [CORE_HALF, 0, 0],
    [1, 0, 0],
  );
  add('hull core', keepBehind(core, [0, 0, PLUG_TOP], [0, 0, 1]));
  // Front first: at this height the cap over the whole core, front part
  // included, cannot be triangulated. Points of the hull lie so close to the
  // front plane that it cannot close the cap at its default tolerance either.
  const behind = keepBehind(core, [0, DECK_FRONT, 0], [0, 1, 0], 0.01);
  add('rear deck', keepBehind(behind, [0, 0, DECK_START], [0, 0, -1]));
  add('hull side R', keepBehind(trunk, [SIDE_IN, 0, 0], [-1, 0, 0]));
  add('hull side L', keepBehind(trunk, [-SIDE_IN, 0, 0], [1, 0, 0]));
}

/** How far outside the artist's side and roof faces the side pod's four bevels
 * stand. */
const BEVEL_OUT = 0.875;
/** How far the lower centre pod and the upper one each reach past the level
 * face that divides the artist's two. */
const POD_LAP = 0.25;
/** The same face on the other side of the body. */
const across = ([[x, y, z], d]: Plane): Plane => [[-x, y, z], d];

/** The launcher pockets, as far below and above a measured middle. The LRM one
 * is `half` wide each side of the side pod's middle, about the middle of the
 * sculpted launcher, and is cut in the right pod before it is mirrored. The
 * SRM one is about the middle of the lower pod's face. */
const LRM_POCKET = { half: 4, down: 6.7, up: 6.8, floor: 13.7 };
const SRM_POCKET = { x0: -3.9, x1: 3.9, down: 3, up: 3.15, floor: 15.4 };
/** A rack stops this short of its pocket's top and bottom, and of the sides of
 * the deeper LRM pocket, and its back is buried this far in the pocket floor. */
const RACK_GAP = 0.25;
const SIDE_GAP = 0.3;
const RACK_BURY = 0.4;

/** The three pod fronts, their racks, the AC/20 and the armour round them. */
export function chest({ body, gun, launcher }: ISurvey, add: AddPart): void {
  const pair = pairs(add, SIDES);
  const sideFront = body.sideFront.plane;
  const sideBrow = body.sideBrow.plane;
  const lowerFront = body.lowerFront.plane;
  const upperBrow = body.upperBrow.plane;
  /** The middle of a side pod: the rack on the left, the AC/20 on the right. */
  const sideX = body.sideFront.mid[0];
  const [x0, x1] = [sideX - LRM_POCKET.half, sideX + LRM_POCKET.half];
  const lrmMiddle = launcher.mid[2];
  const [lrmLow, lrmHigh] = [
    lrmMiddle - LRM_POCKET.down,
    lrmMiddle + LRM_POCKET.up,
  ];
  const lowerMiddle = body.lowerFront.mid[2];
  const [srmLow, srmHigh] = [
    lowerMiddle - SRM_POCKET.down,
    lowerMiddle + SRM_POCKET.up,
  ];
  const bevels = [
    body.sideInner,
    body.sideOuter,
    body.sideOuterTop,
    body.sideInnerTop,
  ].map(({ plane: [n, d] }): Plane => [n, d + BEVEL_OUT]);
  const gap = body.podGap.mid[2];
  const lowerTop: Plane = [[0, 0, 1], gap + POD_LAP];
  const upperBottom: Plane = [[0, 0, -1], POD_LAP - gap];
  const sidePod = pod(
    [sideFront, sideBrow, body.sideBottom.plane, ...bevels],
    HULL_FRONT,
    13.6,
  );
  const lowerSide = body.lowerSide.plane;
  const lowerPod = pod(
    [
      lowerFront,
      lowerSide,
      across(lowerSide),
      lowerTop,
      body.lowerBottom.plane,
    ],
    HULL_FRONT,
    13.6,
  );
  const upperSide = body.upperSide.plane;
  const upperCorner = body.upperCorner.plane;
  const upperPod = pod(
    [
      body.upperFront.plane,
      upperSide,
      across(upperSide),
      upperBottom,
      upperBrow,
      upperCorner,
      across(upperCorner),
    ],
    13,
    13.55,
  );
  add('RT pod', sidePod);
  add(
    'LT pod',
    mirrorX(
      pocketed(
        sidePod,
        sideFront[1],
        octagon(x0, x1, lrmLow, lrmHigh, 1.2),
        LRM_POCKET.floor,
      ),
    ),
  );
  add(
    'CT lower pod',
    pocketed(
      lowerPod,
      lowerFront[1],
      rect(SRM_POCKET.x0, SRM_POCKET.x1, srmLow, srmHigh),
      SRM_POCKET.floor,
    ),
  );
  add('CT upper pod', upperPod);

  // Two columns of five on the side pod and two of two on the centre pod.
  const lrm = [-2, -1, 0, 1, 2].flatMap((i) =>
    [-sideX - 1.6, -sideX + 1.6].map((x): Point2 => [x, lrmMiddle + 2.4 * i]),
  );
  add(
    'WEAPON-LRM rack',
    launcherRack(
      octagon(
        -(x1 - SIDE_GAP),
        -(x0 + SIDE_GAP),
        lrmLow + RACK_GAP,
        lrmHigh - RACK_GAP,
        1.2,
      ),
      LRM_POCKET.floor - RACK_BURY,
      sideFront[1] + 0.56,
      lrm,
      1.6,
    ),
  );
  const srmMiddle = (srmLow + srmHigh) / 2;
  const srm = [-1.75, 1.75].flatMap((x) =>
    [srmMiddle - 1.325, srmMiddle + 1.325].map((z): Point2 => [x, z]),
  );
  add(
    'WEAPON-SRM rack',
    launcherRack(
      octagon(
        SRM_POCKET.x0 + RACK_GAP,
        SRM_POCKET.x1 - RACK_GAP,
        srmLow + RACK_GAP,
        srmHigh - RACK_GAP,
        0.8,
      ),
      SRM_POCKET.floor - RACK_BURY,
      lowerFront[1] + 0.51,
      srm,
      1.5,
    ),
  );

  // AC/20: a heavy bore standing out of a collared port on the right torso,
  // on the axis of the sculpted one.
  const [gx, , gz] = gun.mid;
  add(
    'WEAPON-AC/20 barrel',
    place(barrel(3.4, 10.6, 1.12, 0.62, 20), {
      at: [gx, sideFront[1] - 0.54, gz],
    }),
  );
  add(
    'AC/20 port',
    place(ring(4.1, 5.05, 1.3, 0.35, 12), {
      at: [gx, sideFront[1] - 0.34, gz],
    }),
  );
  // Lintel above the port, stepped like the pod's own bevel.
  pair(
    'brow',
    facePart(
      onPlane(
        sideBrow,
        [body.sideBrow.mid[0] - 0.1, body.sideBrow.mid[1] - 0.25, 0],
        2,
      ),
      sideBrow[0],
      plate(octagon(-3.4, 3.4, -2, 1.9, 0.9), 0.95, 0.4),
    ),
  );
  add(
    'chest plate',
    facePart(
      onPlane(upperBrow, [0, body.upperBrow.mid[1] - 0.15, 0], 2),
      upperBrow[0],
      plate(octagon(-3.3, 3.3, -2.9, 2.6, 1.2), 1, 0.4),
    ),
  );
  add(
    'RT sill',
    facePart(
      [sideX, sideFront[1], body.sideFront.mid[2] - 0.3],
      sideFront[0],
      plate(octagon(-3.2, 3.2, -1.7, 1.7, 0.6), 0.8, 0.35),
    ),
  );
}

/** Roofs, upper back and the joints a lost arm or leg leaves behind. */
export function backAndJoints(
  { body, shoulder, hip }: ISurvey,
  add: AddPart,
): void {
  const pair = pairs(add, SIDES);
  // The deck and the hatch are sunk a little into the artist's level faces.
  const deck = add3(body.deck.mid, [-0.1, -0.3, -0.2]);
  const deckHigh = 2.7;
  pair(
    'deck',
    place(block(7.4, 7, deckHigh, 0.6, { top: 0.86 }), { at: deck }),
  );
  for (const [i, dy] of [-1.4, 1.4].entries())
    pair(
      `deck slat ${i}`,
      place(block(5, 1.5, 1.9, 0.3), {
        at: [deck[0], deck[1] + dy, deck[2] + deckHigh / 2 - 0.2],
      }),
    );
  const hatch = add3(body.roof.mid, [-0.6, 0, -0.275]);
  const hatchHigh = 2.5;
  pair(
    'rear hatch',
    place(block(6.6, 6.2, hatchHigh, 0.55, { top: 0.84 }), { at: hatch }),
  );
  pair(
    'rear hatch cap',
    place(block(3.4, 3, 1.7, 0.3, { top: 0.8 }), {
      at: [hatch[0], hatch[1], hatch[2] + hatchHigh / 2 - 0.2],
    }),
  );
  // Paired exhaust housings on the side torsos and a peaked pack with a hatch.
  for (const [name, mesh] of exhaust(body.roof.mid[0])) pair(name, mesh);
  add('back pack', backPack());
  const back: Vec3 = [0, -1, 0];
  const hatchZ = 71.2;
  add(
    'back hatch',
    facePart(
      [0, PACK_BACK, hatchZ],
      back,
      plate(octagon(-3.6, 3.6, -4.8, 4.6, 1.2), 1, 0.45),
    ),
  );
  add(
    'back hatch boss',
    facePart(
      [0, PACK_BACK - 0.6, hatchZ - 0.2],
      back,
      plate(octagon(-1.8, 1.8, -2.6, 2.6, 0.7), 0.9, 0.35),
    ),
  );
  // The sockets stand where the artist's joint balls were.
  const [sy, sz] = [shoulder[1], shoulder[2]];
  pair(
    'shoulder collar',
    place(ring(3.4, 5.6, 1.9, 0.5, 12), {
      at: [18.7, sy, sz],
      rot: [0, 0, -90],
    }),
  );
  // A drum with a recessed hub at each shoulder and hip.
  const socket = (
    { x0, len, r }: typeof SHOULDER_SOCKET,
    y: number,
    z: number,
  ): Mesh => xdrum([x0 + len / 2, y, z], r, len, 1, 12);
  pair('shoulder socket', socket(SHOULDER_SOCKET, sy, sz));
  pair('hip socket', socket(HIP_SOCKET, hip[1], hip[2]));
  // Ribs inside each side torso, which show when it is gone: two rails, two
  // posts that reach both, and a hub between them.
  const rib = (y: number, z: number, d: number, h: number): Mesh =>
    place(block(RIB.thick, d, h, 0.3), { at: [RIB.x, y, z] });
  const [top, sill] = [79, 65.5];
  const middle = (top + sill) / 2;
  pair('bulkhead top', rib(1, top, 19, 2));
  pair('bulkhead sill', rib(2.5, sill, 16, 2));
  pair('bulkhead aft post', rib(-6.5, middle, 2.2, top - sill + 0.5));
  pair('bulkhead fore post', rib(10.3, middle, 2.2, top - sill + 0.5));
  pair('bulkhead hub', xdrum([RIB.x, 1.9, middle], 3.4, RIB.thick, 1, 8));
}

/** Neck and waist rings and the pelvis armour. */
export function waist({ body }: ISurvey, add: AddPart): void {
  const standing = (mesh: Mesh, at: Vec3, turn = 0): Mesh =>
    place(place(mesh, { rot: [90, 0, 0] }), { rot: [0, 0, turn], at });
  const neck = body.neckTop.mid[1] - 0.1;
  add(
    'neck collar',
    standing(ring(4.7, 6.9, 1.5, 0.4, 12), [0, neck, PLUG_TOP - 0.75]),
  );
  // The stub rises into the head and leaves with it; the collar below stays.
  add(
    'neck stub',
    turned(
      [0, neck, PLUG_TOP - 0.4],
      [
        [0, 0],
        [4.3, 0],
        [4.3, 5.9],
        [0, 5.9],
      ],
      12,
    ),
  );
  // Just inside the front and back of the pelvis top, which it wraps.
  const [front, rear] = [body.waistFront.plane[1], body.waistBack.plane[1]];
  const belt = {
    y: (front - rear) / 2,
    z: body.waistFront.lo[2] - 0.05,
    r: (front + rear) / 2 - 0.13,
    h: 3.3,
  };
  add(
    'waist ring',
    standing(
      lathe(
        [
          [0, 0],
          [belt.r - 0.65, 0],
          [belt.r, 0.6],
          [belt.r, belt.h - 0.6],
          [belt.r - 0.65, belt.h],
          [0, belt.h],
        ],
        16,
      ),
      [0, belt.y, belt.z],
      11.25,
    ),
  );
  for (const [i, a] of [-56.25, -33.75, 33.75, 56.25].entries()) {
    const t = (a * Math.PI) / 180;
    add(
      `waist lug ${i}`,
      place(block(1.5, 1.2, 2.2, 0.3), {
        at: [
          (belt.r - 0.1) * Math.sin(t),
          belt.y + (belt.r - 0.1) * Math.cos(t),
          belt.z + belt.h / 2,
        ],
        rot: [0, 0, -a],
      }),
    );
  }
  const cod = body.codFront.plane;
  const codZ = body.codFront.mid[2];
  const onCod = (x: number, z: number, lift: number): Vec3 =>
    add3(onPlane(cod, [x, 0, z], 1), [0, lift, 0]);
  pairs(add, SIDES)(
    'codpiece',
    facePart(
      onCod(2.55, codZ + 0.05, 0),
      cod[0],
      plate(octagon(-2.25, 2.25, -4.1, 3.9, 0.9), 1.25, 0.45),
    ),
  );
  add(
    'codpiece tongue',
    facePart(
      onCod(0, codZ - 3.15, 0.5),
      cod[0],
      plate(
        [
          [-2.6, 1.6],
          [2.6, 1.6],
          [1.4, -2.4],
          [-1.4, -2.4],
        ],
        1.2,
        0.4,
      ),
    ),
  );
  add(
    'rear skirt',
    facePart(
      [0, -body.codBack.plane[1], body.codBack.mid[2] - 0.25],
      [0, -1, 0],
      plate(octagon(-4.9, 4.9, -4.6, 4.4, 1.5), 1.1, 0.45),
    ),
  );
}
