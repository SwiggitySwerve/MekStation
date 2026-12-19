import type {
  IMiniatureLoadout,
  IMountStyle,
} from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { proceduralHardpointTable } from '@/components/gameplay/miniatureHierarchy/hardpointRegistry';
import { HardpointFacing } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { effectiveSection } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { moduleGeometry } from '@/components/gameplay/miniatureWorkshop/loadout/moduleGeometry';
import { STUDY } from '@/components/gameplay/miniatureWorkshop/recipe';

/**
 * Fitted hardware for each occupied Atlas seat: energy weapons, cannon and
 * missile racks. Seats and their layout live in `./seats`.
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md
 * @spec openspec/changes/preview-equipped-miniatures/specs/unit-editor/spec.md
 */
import type { IAuthoredPart } from '../surface';

import { M, Sculpt } from '../sculpt';
import { atlasFittings, type IAtlasSeat } from './seats';

export { ATLAS_SEATS, atlasFittings, type IAtlasSeat } from './seats';

/** Counterbored tube, annular lip and a back wall. */
function tube(
  f: Sculpt,
  key: string,
  x: number,
  z: number,
  end: number,
  r: number,
  length: number,
  lip: M,
  inside: M,
) {
  const pieces = f.close ? 16 : f.fine ? 12 : 8;
  f.lathe(
    key + '-lip',
    lip,
    [x, end - length, z],
    [x, end, z],
    [
      [0, r * 0.89],
      [0.15, r],
      [0.89, r],
      [1, r * 0.91],
      [1, r * 0.73],
      [0.9, r * 0.65],
      [0.28, r * 0.65],
    ],
    pieces,
  );
  f.rod(
    key + '-well',
    inside,
    [x, end - 0.78 * length, z],
    [x, end - 0.59 * length, z],
    r * 0.658,
    Math.min(0.05, 0.04 * length),
    pieces,
  );
}

function energy(f: Sculpt, style: IMountStyle, site: IAtlasSeat) {
  const [w, d, h] = site.size;
  const r =
    0.489 *
    Math.min(w, h) *
    (style.size === 1 ? 0.76 : style.size === 3 ? 1 : 0.96);
  const end = d * (style.variant === 'er' ? 1.09 : 1);
  const housing = site.id === 'arm-l';
  const base = f.map('bed', ([x, y, z]) => [
    x,
    y + z * site.rake * (site.rear ? -1 : 1),
    z,
  ]);
  if (housing)
    base.block('mantlet', M.Armor, [0, 0.68, 0], [w, 2.19, h], 0.41, 0.39);
  else base.rod('collar', M.Frame, [0, -0.56, 0], [0, d * 0.31, 0], r, 0.27);
  f.lathe(
    'jacket',
    M.Armor,
    [0, -0.23, 0],
    [0, end, 0],
    [
      [0, 0.91 * r],
      [0.22, 0.99 * r],
      [0.47, 0.96 * r],
      [0.8, 0.83 * r],
      [0.95, 0.77 * r],
      [1, 0.72 * r],
    ],
  );
  f.rod(
    'band',
    M.Frame,
    [0, end * 0.49, 0],
    [0, end * 0.59, 0],
    r * 0.94,
    r * 0.051,
  );
  if (style.family === 'pulse')
    for (let j = 0; j < 3; j++)
      f.rod(
        'inductor-' + j,
        M.Trim,
        [0, end * (0.23 + 0.09 * j), 0],
        [0, end * (0.28 + 0.09 * j), 0],
        r * 0.993,
        r * 0.03,
      );
  tube(
    f,
    'muzzle',
    0,
    0,
    end + 0.18,
    r * 0.77,
    Math.max(0.71, d * 0.27),
    M.Frame,
    M.Weapon,
  );
  f.rod(
    'shutter',
    M.Weapon,
    [0, end - 0.21, 0],
    [0, end + 0.09, 0],
    r * 0.54,
    0.07,
  );
  f.rod(
    'lens',
    M.Eye,
    [0, end - 0.02, 0],
    [0, end + 0.11, 0],
    r * (style.family === 'pulse' ? 0.41 : 0.32),
    0.06,
  );
  if (f.fine)
    f.rod(
      'reflection',
      M.Glint,
      [-0.09 * r, end + 0.07, 0.07 * r],
      [-0.09 * r, end + 0.14, 0.07 * r],
      r * 0.1,
      0.04,
      10,
    );
}

function cannon(f: Sculpt, style: IMountStyle, site: IAtlasSeat) {
  const [w, d, h] = site.size;
  const r = 0.498 * Math.min(w, h);
  f.block('breech', M.Frame, [0, 0.32, 0], [w, d * 0.44, h], 0.46, 0.63);
  f.lathe(
    'mantlet',
    M.Armor,
    [0, -0.09, 0],
    [0, d, 0],
    [
      [0, r * 0.94],
      [0.22, r],
      [0.47, r],
      [0.54, r * 0.87],
      [0.58, r * 0.75],
    ],
  );
  const barrel =
    style.family === 'gauss' ? 0.63 : style.size === 3 ? 0.87 : 0.76;
  f.rod('sleeve', M.Weapon, [0, 0.4 * d, 0], [0, 0.8 * d, 0], r * barrel, 0.17);
  tube(f, 'bore', 0, 0, d, r * (barrel + 0.035), d * 0.46, M.Frame, M.Weapon);
  if (f.fine)
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      const x = r * 0.76 * Math.cos(a),
        z = r * 0.76 * Math.sin(a);
      f.rod(
        'stud-' + i,
        M.Trim,
        [x, d - 0.17, z],
        [x, d + 0.02, z],
        r * 0.04,
        0.036,
        8,
      );
    }
}

function missiles(f: Sculpt, style: IMountStyle, site: IAtlasSeat) {
  const [w, d, h] = site.size;
  const count =
    style.rating && Number.isSafeInteger(style.rating) && style.rating > 0
      ? Math.min(style.rating, 40)
      : style.size * 2;
  const cols =
    site.id === 'lower-lt' && count <= 6
      ? 1
      : Math.max(1, Math.round(Math.sqrt((count * w) / h)));
  const rows = Math.ceil(count / cols);
  const pitch = Math.min((w - 0.28) / cols, (h - 0.35) / rows);
  const rake = site.rake * (site.rear ? -1 : 1);
  const skew = site.id === 'upper-lt' ? -0.135 : 0;
  const rack = f.map('rack', ([x, y, z]) => [x + skew * z, y + rake * z, z]);
  rack.block(
    'tray',
    M.Frame,
    [0, d * 0.24, 0],
    [w, d * 0.64 + 0.44, h],
    0.22,
    0.19,
  );
  rack.panel(
    'plate',
    M.Armor,
    [
      [-0.5 * w, -0.34 * h],
      [-0.32 * w, -0.5 * h],
      [0.35 * w, -0.5 * h],
      [0.5 * w, -0.4 * h],
      [0.5 * w, 0.36 * h],
      [0.33 * w, 0.5 * h],
      [-0.35 * w, 0.5 * h],
      [-0.5 * w, 0.44 * h],
    ],
    d * 0.16,
    d * 0.77,
    0.17,
    0.28,
  );
  for (let i = 0; i < count; i++) {
    const row = Math.floor(i / cols),
      used = Math.min(cols, count - row * cols);
    const z = (0.5 * (rows - 1) - row) * pitch,
      x = ((i % cols) - 0.5 * (used - 1)) * pitch + skew * z;
    const top = d + 0.07 + rake * z;
    tube(
      f,
      'cell-' + i,
      x,
      z,
      top,
      pitch * 0.477,
      d * 0.42 + 0.29,
      M.Frame,
      M.Weapon,
    );
    // The dark circle sits below the rim and covers the closed plate.
    f.rod(
      'cell-' + i + '-floor',
      M.Weapon,
      [x, top - 0.21, z],
      [x, top - 0.093, z],
      pitch * 0.316,
      0.038,
      f.close ? 12 : 8,
    );
  }
}

export function equipment(
  parts: IAuthoredPart[],
  loadout: IMiniatureLoadout,
): void {
  const hardpoints = proceduralHardpointTable(STUDY.atlas).hardpoints;
  for (const { mount, style, site } of atlasFittings(loadout)) {
    const start = parts.length;
    const f = new Sculpt(parts, loadout.detail, site.group)
      .mount(mount, style)
      .frame(site.id, site.center, { yaw: site.rear ? 180 : 0 });
    switch (style.family) {
      case 'laser':
      case 'pulse':
        energy(f, style, site);
        break;
      case 'gauss':
      case 'autocannon':
        cannon(f, style, site);
        break;
      case 'missile':
      case 'streak':
      case 'rocket':
        missiles(f, style, site);
        break;
      default: {
        // Reuse the workshop's existing model for other equipment families.
        const [w, d, h] = site.size,
          scale = Math.min(w, h) * 0.21,
          length = style.internal ? 0.4 : d / 4;
        for (const p of moduleGeometry(style, loadout.detail)) {
          const [x, y, z] = p.center,
            [a, b, c] = p.size;
          f.block(
            p.id,
            p.material,
            [x * scale, y * length, z * scale],
            [a * scale, b * length, c * scale],
            0.11,
            0.27,
          );
        }
      }
    }
    if (mount.location) {
      const facing = site.rear ? HardpointFacing.REAR : HardpointFacing.FRONT;
      const hp =
        hardpoints.find(
          (h) => h.location === mount.location && h.facing === facing,
        ) ?? hardpoints.find((h) => h.location === mount.location);
      const section = effectiveSection(undefined, mount.location);
      for (let i = start; i < parts.length; i++) {
        parts[i] = {
          ...parts[i]!,
          ...(hp ? { hardpointId: hp.id } : {}),
          ...(section !== undefined ? { section } : {}),
        };
      }
    }
  }
}
