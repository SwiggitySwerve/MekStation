/**
 * Side-torso loss on every released model of the Wasp body: the original print
 * and each weapon mount built on it, cut with the runtime's own segmentation at
 * both levels of detail. PR Checks reads the meshes in `PR_MESHES`, because
 * all of them take minutes. Nightly Validation reads the rest, and it has no
 * schedule: dispatch it for a change to the Wasp's mounts or its cuts.
 * @spec openspec/changes/artist-model-hotswap-no-procedural-fallback/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 *   Requirement: Corrected damage cuts on reviewed bodies
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  type ISectionCut,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { BODY_SIDES, sideOf } from '../gallery/bodySides';
import { newlyLoose } from '../gallery/loosePieces';
import { loseSections } from '../gallery/sectionLoss';
import { type IStripMesh, stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { LEVELS, MountLevel } from '../mounts/geometry';
import { vertices } from './catapult.test-support';
import { type IReleased, releasedModels } from './preparedBody.test-support';
import {
  crossesWall,
  type IIntactBody,
  type IPiece,
  type ITop,
  type IWalls,
  TORSO_LOSSES,
  torsoLossFaults,
  volumeOf,
} from './torsoLoss.test-support';

type Mesh = readonly IMiniatureSurface[];
type Shell = IStripMesh['shells'][number];

const ID = 'wasp-wsp-1l';
const PRINT = `miniatures/${ID}`;
const MOUNT = 'miniature-mounts/trial-wasp-';
/** The reviewed walls. They are written here, not read from the cuts, so a wall
 * that moves out fails. */
const WALLS: IWalls = { left: 2.8004, right: 3.601 };
/** A shell wholly beyond this is part of an arm or a shoulder. The shoulders
 * start at |x| 6.44, and no chest gun reaches past 6.24. */
const ARM_LINE = 6.4;
/** A waist piece wholly beyond this stands on a thigh and leaves with it. The
 * pads nearer the centre stay. */
const THIGH_LINE = 3.6;

/** Shells of the chest guns, left then right. Every other model has none. A
 * rebuilt model that changes a number fails here, so that no gun drops out of
 * the checks unseen. */
const CHEST_GUNS: Record<string, Record<MountLevel, [number, number]>> = {
  [`${MOUNT}wsp-1d`]: { board: [31, 0], studio: [97, 0] },
  [`${MOUNT}wsp-1k`]: { board: [15, 0], studio: [33, 0] },
  [`${MOUNT}wsp-1s`]: { board: [21, 31], studio: [52, 97] },
  [`${MOUNT}wsp-1w`]: { board: [31, 31], studio: [97, 97] },
  [`${MOUNT}wsp-3k`]: { board: [0, 29], studio: [0, 51] },
  [`${MOUNT}wsp-3l`]: { board: [0, 17], studio: [0, 21] },
  [`${MOUNT}wsp-3m`]: { board: [0, 17], studio: [0, 39] },
  [`${MOUNT}wsp-3p`]: { board: [0, 17], studio: [0, 21] },
  [`${MOUNT}wsp-3w`]: { board: [31, 0], studio: [97, 0] },
  [`${MOUNT}wsp-4w`]: { board: [17, 0], studio: [52, 0] },
  [`${MOUNT}wsp-7maf`]: { board: [23, 0], studio: [45, 0] },
  [`${MOUNT}wsp-8t`]: { board: [0, 21], studio: [0, 43] },
};
/** The Wasp 1L: its launcher is in the leg. */
const NO_CHEST_GUN = `${MOUNT}srm`;
/** The models that take every loss in `TORSO_LOSSES` with a side torso in it:
 * the print, and one of the two mounts with guns on both sides. The others lose
 * each side torso alone. */
const EVERY_LOSS = [PRINT, `${MOUNT}wsp-1w`];

interface IIntactWasp extends IIntactBody {
  readonly mesh: IStripMesh;
  readonly guns: readonly IPiece[];
  /** The guns and the chest plate they stand on. The hull, the head and the
   * arms are far from the boxes that take a gun. */
  readonly chest: readonly { readonly piece: IPiece; readonly shell: Shell }[];
  readonly waist: readonly Shell[];
}

const nearEdge = (s: Shell) => (sideOf(s) < 0 ? -s.hi[0] : s.lo[0]);
const legsOf = (mesh: Mesh) => mesh.filter((s) => s.group === G.Lower);

/** A few meshes that between them fail for every wrong cut tried so far. The 1W
 * has the same gun on both sides, the 4W's sits closest to the edge of its box,
 * and the 3K and the 8T reach the ends of the right box. */
const PR_MESHES: Record<string, readonly MountLevel[]> = {
  [PRINT]: LEVELS,
  [`${MOUNT}wsp-1w`]: [MountLevel.Board],
  [`${MOUNT}wsp-3k`]: [MountLevel.Board],
  [`${MOUNT}wsp-4w`]: [MountLevel.Studio],
  [`${MOUNT}wsp-8t`]: [MountLevel.Board],
};

export function describeWaspTorsoLoss(part: 'pr' | 'nightly'): void {
  const table = PREPARED_HARDPOINTS.table(ID)!;
  const cuts = table.sectionCuts!;
  const models = releasedModels(ID);
  const torsoLosses = TORSO_LOSSES.filter((lost) =>
    lost.some((s) => s === S.LEFT_TORSO || s === S.RIGHT_TORSO),
  );
  const lose = (body: Mesh, lost: readonly S[]) =>
    loseSections(body, lost, cuts, table.configuration);

  /** Every point of the bare chest at each level: what else a chest has is a
   * gun. The mounts' board body was simplified apart from the print's, so read
   * the print and the mount that puts no gun on the chest. */
  const bare = {} as Record<MountLevel, ReadonlySet<string>>;
  beforeAll(() => {
    const gunless = models.filter((m) =>
      [PRINT, NO_CHEST_GUN].includes(m.name),
    );
    expect(gunless).toHaveLength(2);
    for (const level of LEVELS)
      bare[level] = new Set(
        gunless.flatMap((m) => [
          ...vertices(stripMesh(m.mesh(level), G.Upper)),
        ]),
      );
  });

  function readIntact(model: IReleased, level: MountLevel): IIntactWasp {
    const body = model.mesh(level);
    const mesh = stripMesh(body, G.Upper);
    const split = groupBounds(body, G.Lower).hi[2];
    const guns: IPiece[] = [];
    const tops: ITop[] = [];
    const rest: IPiece[] = [];
    const waist: Shell[] = [];
    const chest: IIntactWasp['chest'][number][] = [];
    const add = (list: IPiece[], shell: Shell, piece: IPiece) => {
      list.push(piece);
      chest.push({ piece, shell });
    };
    for (const shell of mesh.shells) {
      const points = vertices(mesh, shell.triangles);
      const x = `x ${shell.lo[0].toFixed(2)}..${shell.hi[0].toFixed(2)}`;
      const side = BODY_SIDES.find(({ sign }) => sign === sideOf(shell));
      const helmet = shell.triangles.some(
        (t) => mesh.materialByTriangle[t] === M.Helmet,
      );
      if (side && shell.lo[2] === split) {
        waist.push(shell);
        const section = nearEdge(shell) > THIGH_LINE ? side.thigh : undefined;
        tops.push({
          label: `waist piece ${x}`,
          section,
          points,
          volume: volumeOf(mesh, shell.triangles),
        });
      } else if (side && nearEdge(shell) > ARM_LINE)
        rest.push({ label: `arm shell ${x}`, section: side.torso, points });
      else if ([...points].some((p) => !bare[level].has(p)))
        add(guns, shell, {
          label: `chest gun ${x}`,
          section: side?.torso,
          points,
        });
      else if (helmet) rest.push({ label: 'head', section: S.HEAD, points });
      else {
        const piece = {
          label: `torso shell ${x}`,
          points,
          crosses: crossesWall(points, WALLS),
        };
        if (shell.lo[2] === split) rest.push(piece);
        else add(rest, shell, piece);
      }
    }
    return {
      body,
      mesh,
      guns,
      chest,
      waist,
      tops,
      pieces: [...guns, ...tops, ...rest],
      newlyLoose: newlyLoose(body),
      walls: WALLS,
      headless: vertices(stripMesh(lose(body, [S.HEAD]).after, G.Upper)),
    };
  }

  /** Chest guns that a side's shell removals would leave, or other shells they
   * would take, if the boxes moved by `room` along any axis. */
  function removalFaults({ mesh, guns, chest }: IIntactWasp, room: number) {
    const surface: IMiniatureSurface = {
      group: G.Upper,
      material: M.Armor,
      positions: mesh.positions,
      normals: mesh.positions,
      indices: Uint32Array.from(
        chest.flatMap(({ shell }) =>
          shell.triangles.flatMap((t) => [
            ...mesh.indices.subarray(3 * t, 3 * t + 3),
          ]),
        ),
      ),
    };
    const moves = [0, 1, 2].flatMap((axis) =>
      [-room, room].map((d) => [0, 1, 2].map((k) => (k === axis ? d : 0))),
    );
    const faults = new Set<string>();
    for (const { torso } of BODY_SIDES)
      for (const by of moves) {
        const move = (p: readonly number[]) =>
          [p[0] + by[0], p[1] + by[1], p[2] + by[2]] as const;
        const moved: ISectionCut[] = cuts
          .filter(
            (c) =>
              c.section === torso && c.mode === SectionCutMode.REMOVE_SHELLS,
          )
          .map((c) => ({
            ...c,
            plane: { ...c.plane, point: move(c.plane.point) },
            bounds: { lo: move(c.bounds!.lo), hi: move(c.bounds!.hi) },
          }));
        const left = moved.length
          ? vertices(
              stripMesh(
                segmentBodySurfaces([surface], [torso], moved).surfaces,
                G.Upper,
              ),
            )
          : vertices(stripMesh([surface], G.Upper));
        for (const { piece } of chest) {
          const [point] = piece.points;
          const taken = guns.includes(piece) && piece.section === torso;
          if (left.has(point) === taken)
            faults.add(`${torso}: ${piece.label} ${taken ? 'left' : 'taken'}`);
        }
      }
    return [...faults];
  }

  it('covers the print and every weapon mount on the body', () => {
    expect(models).toHaveLength(22);
    expect(models.map((m) => m.name)).toEqual(
      expect.arrayContaining([
        ...Object.keys(CHEST_GUNS),
        ...EVERY_LOSS,
        ...Object.keys(PR_MESHES),
      ]),
    );
  });

  // One case per mesh: decoding costs more than any check, so read it once.
  it.each(
    models.flatMap((model) =>
      LEVELS.filter(
        (level) => !!PR_MESHES[model.name]?.includes(level) === (part === 'pr'),
      ).map((level) => ({ name: model.name, level, model })),
    ),
  )('closes $name and takes its chest guns whole at $level level', (c) => {
    const intact = readIntact(c.model, c.level);
    const guns = CHEST_GUNS[c.name]?.[c.level] ?? [0, 0];
    expect(
      BODY_SIDES.map(
        ({ torso }) => intact.guns.filter((g) => g.section === torso).length,
      ),
    ).toEqual(guns);
    expect(intact.guns).toHaveLength(guns[0] + guns[1]);
    expect(intact.waist).toHaveLength(5);
    expect(intact.chest).toHaveLength(intact.guns.length + 1);

    const legs = legsOf(intact.body);
    const faults = torsoLosses
      .filter((lost) => lost.length === 1 || EVERY_LOSS.includes(c.name))
      .flatMap((lost) => {
        const loss = lose(intact.body, lost);
        const found = torsoLossFaults(intact, loss);
        const open = countOpenSeams(intact.body, loss.after, loss.selected);
        if (open) found.push(`${open} open seams`);
        const thigh = BODY_SIDES.some((side) => lost.includes(side.thigh));
        // A cut hands the legs it leaves alone on as they were.
        const now = legsOf(loss.after);
        if (
          !thigh &&
          (now.length !== legs.length || now.some((s, i) => s !== legs[i]))
        )
          found.push('the legs changed');
        return found.map((fault) => `${lost.join(' and ')}: ${fault}`);
      });
    expect(faults).toEqual([]);

    // The tightest gun is the 4W's, about 0.04 from a box's edge. The chest
    // plate it leaves is 0.055 away. A guns-free chest is the print's own.
    if (intact.guns.length || c.name === PRINT)
      expect(removalFaults(intact, 0.03)).toEqual([]);
  });

  // The rest reads the print, as the PR part does.
  if (part !== 'pr') return;

  // This notch keeps every corner of the hip and almost all of its area.
  it('reports a notch in the face of a hip that stays', () => {
    const intact = readIntact(models[0], MountLevel.Board);
    const notch: ISectionCut = {
      section: S.RIGHT_TORSO,
      group: G.Upper,
      mode: SectionCutMode.CLIP_AND_CAP,
      plane: { point: [5.24, 0, 29], normal: [1, 0, 0] },
      bounds: { lo: [5.24, -2.79, 27.81], hi: [5.64, -1.57, 29.27] },
      clipBounds: true,
    };
    const { after, omitted } = loseSections(
      intact.body,
      [S.RIGHT_TORSO],
      [...cuts, notch],
      table.configuration,
    );
    expect(torsoLossFaults(intact, { after, omitted })).toEqual([
      expect.stringMatching(/^waist piece x .*: volume changed by -/),
    ]);
  });

  // A floor has to be under the hull it takes and over the hip it leaves. The
  // right one has 0.024 of room above the hip top. Higher, and a shelf of hull
  // stays, which the checks above report as triangles beyond the wall.
  it.each(LEVELS)(
    'keeps the torso clips clear of the hips at %s level',
    (l) => {
      const { waist } = readIntact(models[0], l);
      const clips = cuts.filter(
        (c) =>
          BODY_SIDES.some(({ torso }) => torso === c.section) &&
          c.mode === SectionCutMode.CLIP_AND_CAP,
      );
      expect(clips.length).toBeGreaterThan(1);
      const close = clips.flatMap(({ section, bounds, plane }) =>
        waist
          .filter((s) =>
            BODY_SIDES.some((b) => b.torso === section && b.sign === sideOf(s)),
          )
          // The pads reach under the wall; only a piece beyond it can be cut.
          .filter((s) => nearEdge(s) > Math.abs(plane.point[0]))
          .map((s) =>
            Math.max(
              ...[0, 1, 2].flatMap((k) => [
                bounds!.lo[k] - s.hi[k],
                s.lo[k] - bounds!.hi[k],
              ]),
            ),
          ),
      );
      expect(close.length).toBeGreaterThan(1);
      expect(Math.min(...close)).toBeGreaterThan(0.02);
    },
  );
}
