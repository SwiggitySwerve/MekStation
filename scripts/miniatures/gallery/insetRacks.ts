/**
 * Inset shell inserts outside the usual weapon windows. One stock launcher
 * may occupy a drum opposite an offset cockpit, or two stacked roof rows.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  isLauncherStyle,
  launcherOpenings,
} from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  applyFrame,
  invertFrame,
  type FrameVec3,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  isPodProfile,
  rimClearance,
} from '@/components/gameplay/miniatureHierarchy/podProfile';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import type { galleryCutPlan } from './cuts';
import type { rosterStatus } from './rosters';
import type { IGalleryGeometry, IRemoval, IStripResult } from './types';

import { insetRackPlan } from './insetRackCuts';
import { launcherOutline, type ILauncherOutline } from './launcherOutline';
import { printedShell } from './printedInsert';
import { distance } from './seats';
import { frontFace, removalShortfall, supported } from './stripCandidates';
import { onCenterRoof } from './stripCenterRoof';
import { launcherPlate } from './stripLaunchers';
import {
  galleryBounds,
  galleryEyes,
  stripMesh,
  StripEdits,
  type IStripMesh,
} from './stripMesh';
import { span } from './stripShellGeometry';
import { ShellContacts } from './stripSupports';

type Plan = ReturnType<typeof galleryCutPlan>;
type Shell = IStripMesh['shells'][number];
interface IRow {
  readonly shell: Shell;
  readonly carrier: Shell;
  readonly lip: ILauncherOutline;
}

function inspect(strip: IStripResult, location: L, openings: number) {
  const roof = location === L.HEAD;
  const { eye, headGroup } = galleryEyes(strip.surfaces, G.Upper);
  if (!eye.has || headGroup !== G.Upper) return;
  const { height } = galleryBounds(strip.surfaces);
  const mesh = stripMesh(strip.surfaces, G.Upper);
  const sign = location === L.LEFT_TORSO ? -1 : 1;
  if (!roof && Math.max(sign * eye.hi[0], sign * eye.lo[0]) >= 0) return;
  const rows: IRow[] = [];
  const contacts = new ShellContacts(mesh);
  for (const shell of mesh.shells) {
    const { id, lo, hi, triangles } = shell;
    const piece = { kind: 'shell' as const, shell: id, lo, hi };
    const width = span(shell, 0),
      rise = span(shell, 2);
    if (triangles.some((t) => mesh.protectedFaces.has(t))) continue;
    let count = openings;
    if (roof) {
      if (
        !onCenterRoof(piece, eye) ||
        width < 3 * rise ||
        width > height / 2 ||
        Math.abs(hi[0] + lo[0]) > rise / 4
      )
        continue;
      count = width > 6 * rise ? (2 * openings) / 3 : openings / 3;
    } else if (
      sign * lo[0] <= 0 ||
      sign * hi[0] <= 0 ||
      hi[2] < eye.hi[2] ||
      lo[2] > eye.hi[2] ||
      hi[1] >= eye.hi[1] ||
      !launcherPlate(mesh, piece, 1, height, count)
    )
      continue;
    const fit = supported(mesh, piece, 1, height, true);
    if (
      fit?.support === undefined ||
      !contacts.neighbors(id).includes(fit.support)
    )
      continue;
    const lip = launcherOutline(mesh, id, 1, count);
    if (
      !lip ||
      lip.ramp ||
      lip.projected ||
      !isPodProfile(lip) ||
      lip.frame.forward[2] <= 0 ||
      Math.abs(lip.frame.forward[0]) > 0.01
    )
      continue;
    rows.push({ shell, carrier: mesh.shells[fit.support], lip });
  }
  if (rows.length !== (roof ? 2 : 1)) return;
  rows.sort((a, b) => a.shell.lo[2] - b.shell.lo[2]);
  const [base, upper] = rows;
  if (
    upper &&
    (base.carrier !== upper.carrier ||
      !contacts.neighbors(base.shell.id).includes(upper.shell.id) ||
      upper.shell.lo[2] > base.shell.hi[2] ||
      Math.abs(span(base.shell, 0) / span(upper.shell, 0) - 2) > 0.1)
  )
    return;
  return { mesh, rows };
}

type Inspection = NonNullable<ReturnType<typeof inspect>>;

/** A simplified perimeter may touch a bore. Probe every original mouth on
 * both shells, not just the surviving contour or the overall case size. */
function agrees(
  a: Inspection,
  b: Inspection,
  roof: boolean,
  openings: number,
): boolean {
  return a.rows.every(({ shell, lip }, index) => {
    const low = b.rows[index];
    const expected = roof ? ((index ? 1 : 2) * openings) / 3 : openings;
    if (
      lip.wells?.length !== expected ||
      (low.lip.wells && low.lip.wells.length !== expected) ||
      distance(lip.frame.forward, low.lip.frame.forward) > 0.002
    )
      return false;
    const radius = Math.min(...lip.wells.map((w) => w.radius));
    if (
      [0, 1, 2].some(
        (k) =>
          Math.abs(shell.lo[k] - low.shell.lo[k]) > radius / 3 ||
          Math.abs(shell.hi[k] - low.shell.hi[k]) > radius / 3,
      )
    )
      return false;
    const high = printedShell(a.mesh, shell.id, lip);
    const coarse = printedShell(b.mesh, low.shell.id, lip);
    if (!roof && coarse.corners.length !== lip.outline.length) return false;
    return lip.wells.every((w) => {
      if (
        w.extension ||
        !high.open(w) ||
        Math.abs(high.depth(w.x, w.z) - coarse.depth(w.x, w.z)) >= w.radius / 2
      )
        return false;
      if (!roof) return coarse.open(w);
      if (Math.abs(w.z) > w.radius / 4 || !coarse.shallow(w)) return false;
      // An open channel through adjacent wells is not a row of blind bores.
      return [-1, 1].some(
        (sign) =>
          Math.abs(coarse.depth(w.x + sign * w.radius * 1.15, w.z)) <
          w.radius / 4,
      );
    });
  });
}

/** Decimation can slope the carrier inward behind the outer edge. A
 * replacement can put a well there even though every stock hole is clear.
 * Probe each edge halfway into the narrowest strip of metal around the
 * original bores. Keep the shallower clearance shared by both inserts. */
function drumLip(a: Inspection, b: Inspection): ILauncherOutline {
  const { lip } = a.rows[0];
  const { outline, wells } = lip;
  if (!wells?.length) return lip;
  const web = Math.min(
    ...wells.map((w) => rimClearance(outline, w.x, w.z) - w.radius),
  );
  if (!(web > 0)) return lip;
  let shieldClearance = Infinity;
  let backing = Infinity;
  for (const { mesh, rows } of [a, b]) {
    const carrier = printedShell(mesh, rows[0].carrier.id, lip);
    for (const w of wells) backing = Math.min(backing, carrier.depth(w.x, w.z));
    for (const [i, [x, z]] of outline.entries()) {
      const [u, v] = outline[(i + 1) % outline.length];
      const inset = web / (2 * Math.hypot(u - x, v - z));
      // Outlines run counterclockwise. The inward normal points left.
      const gap = carrier.depth(
        (x + u) / 2 - inset * (v - z),
        (z + v) / 2 + inset * (u - x),
      );
      if (!Number.isFinite(gap) || gap <= 0) return lip;
      shieldClearance = Math.min(shieldClearance, gap);
    }
  }
  return Number.isFinite(backing) &&
    shieldClearance < backing - lip.width * 1e-5
    ? { ...lip, shieldClearance }
    : lip;
}

/** Express the two facing rows in the lower plate's frame. Raised tube
 * extensions preserve all measured 3D mouth positions. The casing is
 * centered on its bounding box, its support on the actual area centroid. */
function stack(base: ILauncherOutline, upper: ILauncherOutline) {
  if (distance(base.frame.forward, upper.frame.forward) > 0.1) return;
  const local = invertFrame(base.frame);
  const [offset, , rise] = applyFrame(local, upper.frame.origin);
  const l = base.width / 2,
    u = upper.width / 2,
    d = base.height / 2;
  const top = rise + upper.height / 2;
  if (
    Math.abs(offset) > d / 4 ||
    u >= l ||
    rise < d ||
    rise > base.height + upper.height / 2
  )
    return;
  const center = (top - d) / 2;
  const frame = {
    ...base.frame,
    origin: applyFrame(base.frame, [0, 0, center]),
  };
  const raised = upper.wells!.map((w) => {
    const [x, extension, z] = applyFrame(
      local,
      applyFrame(upper.frame, [w.x, 0, w.z]),
    );
    return { x, extension, z: z - center, radius: w.radius };
  });
  if (raised.some((w) => w.extension <= 0 || w.extension > 2 * w.radius))
    return;
  const outline = [
    [-l, -d],
    [l, -d],
    [l, d],
    [u, d],
    [u, top],
    [-u, top],
    [-u, d],
    [-l, d],
  ].map(([x, z]) => [x, z - center] as const);
  const wells = [
    ...base.wells!.map((w) => ({ ...w, z: w.z - center })),
    ...raised,
  ];
  const face = { frame, outline, width: base.width, height: top + d, wells };
  if (!isPodProfile(face)) return;
  const cap = u * (top - d);
  const bearing = (cap * (d + top)) / 2 / (base.height * l + cap);
  return { face, at: applyFrame(base.frame, [0, 0, bearing]), upper };
}

interface IFit {
  readonly face: ILauncherOutline;
  readonly at: FrameVec3;
  readonly upper?: ILauncherOutline;
}

/** Both rows must leave together and expose the same mounting shell.
 * Probe each mesh independently after removing its own triangles. */
function remove(
  source: IStripResult,
  geometry: IGalleryGeometry,
  { mesh, rows }: Inspection,
  { face, at, upper }: IFit,
  location: L,
  missing: string,
) {
  const edits = new StripEdits(mesh);
  const triangles = rows.flatMap((r) => r.shell.triangles);
  if (!edits.remove(triangles)) return;
  const surfaces = edits.apply(source.surfaces);
  const bare = stripMesh(surfaces, G.Upper);
  const [x, , z] = at;
  const { shell: base, carrier } = rows[0];
  const behind = frontFace(
    mesh,
    {
      kind: 'shell',
      shell: base.id,
      insert: rows[1]?.shell.id,
      lo: base.lo,
      hi: base.hi,
    },
    x,
    z,
    1,
  );
  const { depth } = frontFace(bare, undefined, x, z, 1);
  if (
    behind.shell !== carrier.id ||
    Math.abs(behind.depth - depth) > face.height * 1e-5
  )
    return;
  const reach = Math.max(...rows.map((r) => r.shell.hi[1])) - depth;
  if (!(reach > 0 && reach < face.height)) return;
  const root: IRemoval = {
    kind: 'shell',
    location,
    rear: false,
    openings: face.wells!.length,
    width: face.width,
    height: face.height,
    reach,
    center: [x, depth, z],
    removedTriangles: triangles.length,
    capTriangles: 0,
    face,
  };
  const plan = insetRackPlan(surfaces, geometry, bare, root, upper);
  if (!plan) return;
  const strip = {
    surfaces,
    removals: [...source.removals, root],
    warnings: source.warnings.filter((w) => w !== missing),
  };
  return { strip, plan };
}

export function pairedInsetRacks(
  high: IStripResult,
  low: IStripResult,
  geometry: IGalleryGeometry,
  status: ReturnType<typeof rosterStatus>,
):
  | { high: IStripResult; low: IStripResult; studio: Plan; board: Plan }
  | undefined {
  if (geometry.configuration !== C.BIPED || geometry.rigid || status.issues)
    return;
  const racks = status.weapons.filter((w) => isLauncherStyle(w.style));
  if (racks.length !== 1) return;
  const [{ style, location, isRearMounted }] = racks;
  const roof = location === L.HEAD;
  if (
    isRearMounted !== false ||
    (!roof && location !== L.LEFT_TORSO && location !== L.RIGHT_TORSO) ||
    status.weapons.some(
      (w) =>
        w !== racks[0] &&
        (w.location === location || w.location === L.CENTER_TORSO),
    )
  )
    return;
  const openings = launcherOpenings(style);
  if (roof ? openings < 12 || openings % 3 : openings < 4) return;
  const missing = removalShortfall({ location, rear: false, openings }, 0, 1);
  if (
    [high, low].some(
      (s) =>
        !s.warnings.includes(missing) ||
        s.removals.some((r) => r.location === location),
    )
  )
    return;
  const a = inspect(high, location, openings),
    b = a && inspect(low, location, openings);
  if (!a || !b || !agrees(a, b, roof, openings)) return;
  const [base, upper] = a.rows;
  const fit = upper
    ? stack(base.lip, upper.lip)
    : { face: drumLip(a, b), at: base.lip.frame.origin };
  if (!fit) return;
  const studio = remove(high, geometry, a, fit, location, missing);
  const board = studio && remove(low, geometry, b, fit, location, missing);
  if (studio && board)
    return {
      high: studio.strip,
      low: board.strip,
      studio: studio.plan,
      board: board.plan,
    };
}
