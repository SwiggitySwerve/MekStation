/**
 * Machine-gun variants, built from the machine gun's parts: a receiver shoe,
 * a sleeve, a ribbed barrel and the shared muzzle. Each adds one feature
 * that tells it apart at close zoom.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import {
  M,
  type Sculpt,
} from '@/components/gameplay/miniatureWorkshop/sculpture/sculpt';

import { muzzle, plate, shaft, type IModuleOptions } from './guns';

const { Armor: blue, Frame: graphite, Weapon: steel, Eye: glass } = M;

// The steel hider and pipes are capped solids. End them inside the
// muzzle crown, behind the graphite bore face.
const CAP_INSET = 0.33;

/** Receiver shoe, shroud, spine and flange, scaled about the plug. */
function receiver(f: Sculpt, k: number, length: number): void {
  plate(f, 'shoe', graphite, 0, length, 1.71 * k, 1.53 * k, 0.26 * k, 0.095);
  plate(
    f,
    'shroud',
    steel,
    0.53 * k,
    length + 0.23,
    1.54 * k,
    1.34 * k,
    0.19 * k,
    0.04,
  );
  plate(
    f,
    'ridge',
    blue,
    0.25 * k,
    length - 0.09,
    1.065 * k,
    0.26 * k,
    0.092 * k,
    0.035,
    0.74 * k,
  );
  plate(
    f,
    'flange',
    graphite,
    length + 0.04,
    length + 0.42,
    1.274 * k,
    1.11 * k,
    0.26 * k,
    0.061,
  );
}

/** Light machine gun: a slim, short barrel with a flared flash hider and a
 * box magazine on top. */
function light(f: Sculpt): void {
  const reach = 5.4;
  receiver(f, 0.86, 1.5);
  shaft(f, 'sleeve', steel, 1.8, 2.55, 0.4, 0.04, 12);
  shaft(f, 'barrel', graphite, 2.3, 4.95, 0.22, 0.03, f.close ? 16 : 10);
  for (let i = 0; i < (f.close ? 3 : 1); i++)
    shaft(
      f,
      'rib-' + i,
      steel,
      2.65 + i * 0.22,
      2.74 + i * 0.22,
      0.3,
      0.01,
      10,
    );
  f.lathe(
    'hider',
    steel,
    [0, 4.55, 0],
    [0, reach - CAP_INSET, 0],
    [
      [0, 0.24],
      [0.7, 0.36],
      [1, 0.4],
    ],
    f.close ? 16 : 10,
  );
  muzzle(f, reach, 0.38, 0, 'machine');
  f.block('magazine', steel, [0, 0.95, 0.88], [0.62, 0.78, 0.5], 0.05, 0.12);
}

/** Heavy machine gun: a thick barrel inside a slotted cooling jacket, with a
 * belt box on one side. */
function heavy(f: Sculpt): void {
  receiver(f, 1.14, 2.0);
  shaft(f, 'sleeve', steel, 2.3, 3.4, 0.6, 0.05, 14);
  shaft(f, 'barrel', graphite, 2.9, 6.5, 0.36, 0.04, f.close ? 16 : 10);
  shaft(f, 'jacket', steel, 3.35, 5.7, 0.5, 0.045, f.close ? 18 : 10);
  if (f.close)
    for (let j = 0; j < 5; j++)
      for (const a of [0, 120, 240]) {
        const slot = f.frame('slot-' + j + '-' + a, [0, 0, 0], { roll: a });
        slot.block(
          'cut',
          graphite,
          [0, 3.6 + j * 0.42, 0.49],
          [0.2, 0.26, 0.06],
          0.01,
          0.08,
        );
      }
  else
    for (let j = 0; j < 2; j++)
      shaft(
        f,
        'band-' + j,
        graphite,
        4.1 + j * 0.8,
        4.25 + j * 0.8,
        0.52,
        0.01,
        10,
      );
  shaft(f, 'brace', steel, 5.75, 5.98, 0.46, 0.025, 12);
  muzzle(f, 6.78, 0.5, 0, 'machine');
  f.block(
    'belt-box',
    steel,
    [-1.13, 1.2, -0.12],
    [0.5, 1.25, 0.95],
    0.06,
    0.12,
  );
  if (f.close)
    f.block(
      'belt-lid',
      graphite,
      [-1.38, 1.2, -0.12],
      [0.06, 0.9, 0.6],
      0.01,
      0.05,
    );
}

/** Anti-missile system: a squat drum mount with a short four-barrel
 * cluster and a sensor dome. */
/** The anti-missile turret: base plate and drum. */
export function amsMount(f: Sculpt): void {
  plate(f, 'base', graphite, 0, 1.05, 1.95, 1.85, 0.3, 0.09);
  shaft(f, 'drum', blue, 0.85, 2.35, 0.98, 0.09, f.close ? 24 : 12);
  shaft(f, 'ring', steel, 1.95, 2.25, 1.02, 0.03, f.close ? 24 : 12);
}

/** The anti-missile sensor dome on top of the drum. */
export function amsSensor(f: Sculpt): void {
  const dome = f.frame('sensor', [0, 1.45, 0.95]);
  dome.lathe(
    'dome',
    steel,
    [0, 0, -0.05],
    [0, 0, 0.5],
    f.close
      ? [
          [0, 0.42],
          [0.4, 0.4],
          [0.8, 0.27],
          [1, 0.08],
        ]
      : [
          [0, 0.42],
          [1, 0.12],
        ],
    f.close ? 16 : 8,
  );
  shaft(dome, 'eye', glass, 0.3, 0.45, 0.14, 0.01, 10, [0, 0.2]);
}

function ams(f: Sculpt): void {
  const reach = 4.85;
  amsMount(f);
  shaft(f, 'hub', graphite, 2.2, 4.5, 0.2, 0.02, 10);
  for (const [i, y] of [2.7, 3.95].entries())
    shaft(f, 'clamp' + i, steel, y, y + 0.22, 0.44, 0.03, f.close ? 16 : 10);
  for (let i = 0; i < 4; i++) {
    const phi = (i * Math.PI) / 2 + Math.PI / 4;
    const sub = f.frame('barrel-' + i, [
      Math.cos(phi) * 0.26,
      0,
      Math.sin(phi) * 0.26,
    ]);
    shaft(
      sub,
      'pipe',
      steel,
      2.3,
      reach - CAP_INSET,
      0.12,
      0.015,
      f.close ? 10 : 6,
    );
    muzzle(sub, reach, 0.15, 0, 'rotary');
  }
  amsSensor(f);
}

/** Machine-gun array: four linked guns on one receiver, braced together
 * at the front. */
function array(f: Sculpt): void {
  plate(f, 'shoe', graphite, 0, 2.0, 3.1, 2.15, 0.32, 0.095);
  plate(f, 'shroud', steel, 0.55, 2.25, 2.85, 1.9, 0.24, 0.04);
  plate(f, 'ridge', blue, 0.3, 1.9, 2.2, 0.28, 0.1, 0.035, 1.05);
  plate(f, 'flange', graphite, 2.05, 2.45, 2.55, 1.72, 0.3, 0.061);
  plate(f, 'brace', steel, 4.95, 5.2, 2.3, 1.55, 0.3, 0.03);
  for (const [i, [x, z]] of (
    [
      [-0.6, 0.42],
      [0.6, 0.42],
      [-0.6, -0.42],
      [0.6, -0.42],
    ] as const
  ).entries()) {
    const gun = f.frame('gun-' + i, [x, 0, z]);
    shaft(gun, 'sleeve', steel, 2.3, 3.0, 0.3, 0.03, 12);
    shaft(gun, 'barrel', graphite, 2.6, 5.9, 0.19, 0.025, f.close ? 12 : 8);
    if (f.close)
      for (let j = 0; j < 3; j++)
        shaft(
          gun,
          'rib-' + j,
          steel,
          3.2 + j * 0.24,
          3.3 + j * 0.24,
          0.25,
          0.01,
          10,
        );
    muzzle(gun, 6.15, 0.27, 0, 'machine');
  }
  for (const s of [-1, 1])
    f.block(
      'feed-' + s,
      steel,
      [s * 1.62, 1.1, 0],
      [0.2, 1.1, 1.0],
      0.05,
      0.12,
    );
}

export const MACHINE_GUN_VARIANTS: Readonly<
  Record<string, (f: Sculpt, options: IModuleOptions) => void>
> = { light, heavy, ams, array };
