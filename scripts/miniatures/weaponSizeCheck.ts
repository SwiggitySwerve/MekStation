/**
 * The named weapon size check. Every stock variant must show each of its
 * exterior guns, one per connection point, at its table size. It reads the
 * committed prepared tables and, with `--candidates`, the records of a
 * gallery run; it needs no model files.
 *
 *   node --import tsx scripts/miniatures/weaponSizeCheck.ts [--candidates <dir>]
 *
 * A launcher in a printed bay keeps the bay, so its box is not measured.
 * Hand fits and the artist's cut-out guns are not replayed here.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';
import type {
  IChassisHardpointTable,
  ISeatHardpoint,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { isLauncherStyle } from '@/components/gameplay/miniatureAssets/weapons/layout';
import {
  artistReach,
  gunExtents,
  type IGunSizing,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import { invertFrame } from '@/components/gameplay/miniatureHierarchy/frames';

/** How far a drawn size may be from the table's. */
const TOLERANCE = 0.01;

export interface ISizedVariant {
  readonly variant: string;
  readonly table: IChassisHardpointTable;
  /** Where the board level has its own table, as a gallery record does. */
  readonly boardTable?: IChassisHardpointTable;
  readonly loadout: readonly IMiniatureMount[];
  readonly tonnage: number;
}

/** What is wrong with one gun as drawn, in its seat's axes. */
function wrongSize(
  seat: ISeatHardpoint,
  style: ModuleStyle,
  level: MountLevel,
  sizing: IGunSizing,
  hardware: ReturnType<typeof seatHardware>,
): string[] {
  // A printed bay is body armour; only its tubes are sized.
  if (isLauncherStyle(style) && seat.podFace) return [];
  const frame = hardware.slotFrames?.[0] ?? seat.anchor.rest;
  const local = transformByFrame(
    hardware.weapons[0],
    invertFrame({ ...frame, scale: 1 }),
  );
  const { lo, hi } = groupBounds(local, seat.group);
  const table = gunExtents(style, level, sizing);
  const reach = artistReach(seat, style);
  const sizes: [string, number, number][] = [
    ['width', hi[0] - lo[0], table.width],
    ['height', hi[2] - lo[2], table.height],
    reach === undefined
      ? ['length', hi[1] - lo[1], table.length]
      : // The muzzle, measured from the seat the frame may have left.
        ['muzzle', hi[1] + along(seat, frame.origin), reach],
  ];
  return sizes
    .filter(([, drawn, wanted]) => Math.abs(drawn / wanted - 1) > TOLERANCE)
    .map(
      ([axis, drawn, wanted]) =>
        `${axis} ${drawn.toFixed(2)} instead of ${wanted.toFixed(2)}`,
    );
}

/** Distance of a point in front of the seat origin. */
function along(seat: ISeatHardpoint, point: readonly number[]): number {
  const { origin, forward } = seat.anchor.rest;
  return point.reduce((sum, v, i) => sum + (v - origin[i]) * forward[i], 0);
}

/** Every failure of one stock variant, at both detail levels. */
export function weaponSizeFailures({
  variant,
  table: studio,
  boardTable,
  loadout,
  tonnage,
}: ISizedVariant): string[] {
  const failures = new Set<string>();
  const named = new Map(loadout.map((m) => [m.instanceId, m]));
  const describe = (id: string) =>
    `${named.get(id)?.name ?? id} (${named.get(id)?.location})`;
  const sizing = { tonnage, chassisId: studio.chassisId };
  for (const level of LEVELS) {
    const table = (level === MountLevel.Board && boardTable) || studio;
    const drawn = new Map<string, [ISeatHardpoint, ModuleStyle[]]>();
    const result = assembleCustomMount(
      {
        assetId: table.chassisId,
        level,
        bodySurfaces: [],
        table,
        loadout,
        tonnage,
      },
      (seat, styles, at, size) => {
        drawn.set(seat.id, [seat, [...styles]]);
        return seatHardware(seat, styles, at, size);
      },
    );
    for (const id of result.leftOff)
      failures.add(`${variant}: left off ${describe(id)}`);
    for (const [seatId, [seat, styles]] of drawn) {
      const guns = result.placements.filter((p) => p.hardpointId === seatId);
      if (styles.length > 1)
        failures.add(
          `${variant}: two guns on one point ${seatId}: ${guns.map((p) => describe(p.instanceId)).join(', ')}`,
        );
      if (styles.length !== 1) continue;
      const hardware = seatHardware(seat, styles, level, sizing);
      for (const wrong of wrongSize(seat, styles[0], level, sizing, hardware))
        failures.add(
          `${variant}: size of ${styles[0]} on ${seatId} at ${level}: ${wrong}`,
        );
    }
  }
  return [...failures];
}

async function main(): Promise<void> {
  const { values } = parseArgs({ options: { candidates: { type: 'string' } } });
  const [
    { PREPARED_HARDPOINTS },
    { readBodyRecipes },
    { readGalleryRoster },
    { checkedGalleryUnit },
  ] = await Promise.all([
    import('@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry'),
    import('./mounts/bodies'),
    import('./gallery/rosters'),
    import('./mounts/hardpoints'),
  ]);
  const manifest = JSON.parse(
    readFileSync(
      join(__dirname, '../../public/miniatures/manifest.json'),
      'utf8',
    ),
  ) as {
    bodies: { referenceId: string; variantIds: string[] }[];
  };
  const rows: (Omit<ISizedVariant, 'loadout'> & { stockId: string })[] = [];
  for (const recipe of readBodyRecipes()) {
    const table = PREPARED_HARDPOINTS.table(recipe.body.id);
    const body = manifest.bodies.find(
      (b) => b.referenceId === recipe.body.referenceId,
    );
    if (!table || !body || !recipe.approvals.length) continue;
    const { tonnage } = checkedGalleryUnit(recipe.body.referenceId);
    for (const stockId of body.variantIds)
      rows.push({
        variant: `${recipe.body.id} ${stockId}`,
        stockId,
        table,
        tonnage,
      });
  }
  if (values.candidates) {
    for (const file of readdirSync(values.candidates).sort()) {
      if (!file.endsWith('.json')) continue;
      const record = JSON.parse(
        readFileSync(join(values.candidates, file), 'utf8'),
      );
      for (const { stockId } of record.variants)
        rows.push({
          variant: `${record.modelId} ${stockId}`,
          stockId,
          table: record.levels.studio.table,
          boardTable: record.levels.board.table,
          tonnage: record.tonnage,
        });
    }
  }
  const failures: string[] = [];
  for (const { stockId, ...row } of rows) {
    const { loadout } = await readGalleryRoster(
      stockId,
      row.table.configuration,
    );
    failures.push(...weaponSizeFailures({ ...row, loadout }));
  }
  for (const failure of failures) process.stdout.write(failure + '\n');
  const variants = new Set(failures.map((f) => f.split(':')[0]));
  process.stdout.write(
    `weapon size check: ${rows.length} stock variants, ${variants.size} failing, ${failures.length} failures\n`,
  );
  if (failures.length || !rows.length) process.exitCode = 1;
}

if (require.main === module)
  main().catch((error) => {
    process.stderr.write(String(error?.stack ?? error) + '\n');
    process.exitCode = 1;
  });
