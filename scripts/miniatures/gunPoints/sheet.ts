/**
 * The picture a person judges: front, both sides and rear of the most heavily
 * armed stock variants, with new or moved points in orange and the other guns
 * in sand. The guns are the ones the game assembles.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { writeFileSync } from 'node:fs';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { weaponModuleStyle } from '@/components/gameplay/miniatureAssets/weaponStyle';
import { rasterize } from '@/components/gameplay/tabletop/miniatureRendering/depthBuffer';

import type { IMech } from './mech';

import { assembleCustomMount } from '../meshMemory';
import { SheetCanvas, SHEET_INK, svgText } from '../mounts/shellSheet';
import { placementsOf } from './report';

type Color = readonly [number, number, number];

const BODY: Color = [96, 150, 196];
const PLATE: Color = [128, 140, 156];
const SAND: Color = [222, 205, 150];
const ORANGE: Color = [244, 148, 40];

const CELL = 460;
const LABEL = 26;
const HEADER = 40;
/** Rows of a sheet, unless more are needed to show every marked point. */
const USUAL_ROWS = 3;

/** Each view turns the mech so that the eye looks back along +Y. */
const VIEWS: readonly {
  readonly name: string;
  readonly turn: (x: number, y: number) => readonly [number, number];
}[] = [
  { name: 'front', turn: (x, y) => [x, y] },
  { name: "mech's left side", turn: (x, y) => [y, -x] },
  { name: "mech's right side", turn: (x, y) => [-y, x] },
  { name: 'rear', turn: (x, y) => [-x, -y] },
];

interface IPiece {
  readonly surface: IMiniatureSurface;
  readonly color: Color;
}

/** Both windings, since some shells of a print are inside out. */
function turnedPiece(
  { surface }: IPiece,
  turn: (x: number, y: number) => readonly [number, number],
): IMiniatureSurface {
  const spin = (values: Float32Array) => {
    const out = Float32Array.from(values);
    for (let i = 0; i < out.length; i += 3)
      [out[i], out[i + 1]] = turn(values[i], values[i + 1]);
    return out;
  };
  const source = surface.indices;
  const indices = new Uint32Array(2 * source.length);
  indices.set(source);
  for (let i = 0; i < source.length; i++)
    indices[indices.length - 1 - i] = source[i];
  return {
    ...surface,
    positions: spin(surface.positions),
    normals: spin(surface.normals),
    indices,
  };
}

/** The body and the guns of one stock variant, each in its color. */
function pieces(
  mech: IMech,
  row: IMech['rows'][number],
  marked: ReadonlySet<string>,
): IPiece[] {
  const found: IPiece[] = mech.surfaces.studio.map((surface) => ({
    surface,
    color: BODY,
  }));
  assembleCustomMount(
    {
      assetId: mech.printId,
      level: MountLevel.Studio,
      bodySurfaces: [],
      table: mech.tables.studio,
      loadout: row.loadout,
      tonnage: mech.tonnage,
    },
    (seat, styles, level, sizing) => {
      const hardware = seatHardware(seat, styles, level, sizing);
      const color = marked.has(seat.id) ? ORANGE : SAND;
      for (const surface of hardware.supports)
        found.push({ surface, color: PLATE });
      for (const surface of hardware.weapons.flat())
        found.push({ surface, color });
      return hardware;
    },
  );
  return found;
}

function paint(
  canvas: SheetCanvas,
  list: readonly IPiece[],
  view: (typeof VIEWS)[number],
  density: number,
  left: number,
  top: number,
): void {
  const meshes = list.map((p) => turnedPiece(p, view.turn));
  const eye = rasterize(meshes, density, [0, 1, 0]);
  const light = [0.35, 0.75, 0.56];
  const rgba = Buffer.alloc(eye.width * eye.height * 4);
  for (let y = 0; y < eye.height; y++)
    for (let x = 0; x < eye.width; x++) {
      const at = y * eye.width + x;
      if (eye.depth[at] === -Infinity) continue;
      const n = eye.normals.subarray(3 * at, 3 * at + 3);
      const facing = Math.abs(n[1]) || 0;
      const lit = Math.abs(n[0] * light[0] + n[1] * light[1] + n[2] * light[2]);
      const shade = 0.25 + 0.55 * (lit || 0) + 0.25 * facing;
      // The buffer shows +X to the right; an eye in front sees it left.
      const out = 4 * (y * eye.width + (eye.width - 1 - x));
      const { color } = list[eye.surface[at]];
      for (let i = 0; i < 3; i++)
        rgba[out + i] = Math.min(255, Math.round(color[i] * shade));
      rgba[out + 3] = 255;
    }
  canvas.blit(
    rgba,
    eye.width,
    eye.height,
    Math.round(left + (CELL - eye.width) / 2),
    Math.round(top + (CELL - eye.height) / 2),
    [left, top, CELL, CELL],
  );
}

const guns = ({ loadout }: IMech['rows'][number]) =>
  loadout.filter((m) => m.location && weaponModuleStyle(m));

/**
 * The variants to draw: enough of them to show every marked seat which any
 * variant uses, then more until there are three. Those with a solved gun and
 * those with most guns come first.
 */
export function sheetRows(
  mech: Pick<IMech, 'rows'>,
  solved: ReadonlySet<string>,
  marked: ReadonlySet<string>,
  seatsOf: (row: IMech['rows'][number]) => readonly string[],
): IMech['rows'][number][] {
  const ranked = [...mech.rows].sort(
    (a, b) =>
      Number(solved.has(b.stockId)) - Number(solved.has(a.stockId)) ||
      guns(b).length - guns(a).length ||
      a.stockId.localeCompare(b.stockId),
  );
  const chosen = new Set<IMech['rows'][number]>();
  const unseen = new Set(marked);
  const shows = (row: IMech['rows'][number]) =>
    new Set(seatsOf(row).filter((id) => unseen.has(id)));
  while (unseen.size) {
    let best: IMech['rows'][number] | undefined;
    let most = new Set<string>();
    for (const row of ranked) {
      const own = shows(row);
      if (own.size > most.size) [best, most] = [row, own];
    }
    if (!best) break;
    chosen.add(best);
    for (const id of most) unseen.delete(id);
  }
  const key = (row: IMech['rows'][number]) =>
    guns(row)
      .map((m) => m.location + m.name + !!m.isRearMounted)
      .join();
  const drawn = new Set(Array.from(chosen, key));
  for (const row of ranked) {
    if (chosen.size >= USUAL_ROWS) break;
    if (drawn.has(key(row))) continue;
    drawn.add(key(row));
    chosen.add(row);
  }
  return ranked.filter((row) => chosen.has(row));
}

export async function drawSheet(
  mech: IMech,
  marked: ReadonlySet<string>,
  solved: ReadonlySet<string>,
  file: string,
): Promise<void> {
  const seatsOf = (row: IMech['rows'][number]) =>
    placementsOf(mech, row).map((p) => p.hardpointId);
  const rows = sheetRows(mech, solved, marked, seatsOf);
  const shown = new Set(rows.flatMap(seatsOf));
  const unused = [...marked].filter((id) => !shown.has(id));
  const width = CELL * VIEWS.length;
  const canvas = new SheetCanvas(
    width,
    HEADER + rows.length * (CELL + LABEL),
    SHEET_INK.page,
  );
  const built = rows.map((row) => pieces(mech, row, marked));
  // One scale for every picture, from the widest turn of the largest build.
  let extent = 1;
  for (const list of built)
    for (let axis = 0; axis < 3; axis++) {
      let lo = Infinity,
        hi = -Infinity;
      for (const { surface } of list)
        for (let i = axis; i < surface.positions.length; i += 3) {
          lo = Math.min(lo, surface.positions[i]);
          hi = Math.max(hi, surface.positions[i]);
        }
      extent = Math.max(extent, hi - lo);
    }
  const density = (CELL - 12) / extent;
  let labels = svgText(
    12,
    26,
    `${mech.printId}  ${mech.tonnage} t    orange: new or moved point    sand: other guns` +
      (unused.length
        ? `    in no picture, no stock variant uses it: ${unused.join(', ')}`
        : ''),
    18,
    SHEET_INK.text,
    { bold: true },
  );
  rows.forEach((row, r) => {
    const top = HEADER + r * (CELL + LABEL);
    const listed = guns(row).map(
      (m) => m.name + ' ' + m.location!.replace(/[a-z ]/g, ''),
    );
    VIEWS.forEach((view, v) => {
      canvas.fill(v * CELL + 2, top, CELL - 4, CELL, SHEET_INK.panel);
      paint(canvas, built[r], view, density, v * CELL, top);
      labels += svgText(v * CELL + 8, top + 18, view.name, 13, SHEET_INK.muted);
    });
    labels += svgText(
      8,
      top + CELL + 18,
      `${row.stockId}: ${listed.join(', ')}`.slice(0, 220),
      13,
      SHEET_INK.text,
    );
  });
  writeFileSync(file, await canvas.png(labels));
}
