/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { matchesBarrel } from '../gallery/barrels';
import { measureLevel } from '../gallery/measure';
import { pairPrint } from '../gallery/pairedPrint';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import list from '../mounts/missingStockGuns.json';
import { readMissingList, StockGapKind } from '../weaponSizeCheck';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'defiance-dfn-3c';
const print = galleryPrintFixture(id);
const arms = [L.LEFT_ARM, L.RIGHT_ARM];
const style = 'ppc.er.s2';

itWithModels(
  'fits the two Defiance ER PPC cores inside their original shrouds without a second barrel',
  async () => {
    const pick = await print();
    const { stockId, asset, geometry, stock } = pick;
    const { job } = exactGalleryPrint(id, asset.id);
    const loadouts = stock.map((s) => s.roster.loadout);
    const loadout = stock.find((s) => s.id === stockId)!.roster.loadout;
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const view = pick[level];
      const guns = view.paired.filter((r) => arms.includes(r.location));
      expect(guns).toHaveLength(2);
      const original = stripMesh(view.original, G.Upper);
      const bare = stripMesh(view.strip.surfaces, G.Upper);
      const { record, stockIssues, artistStock, surfaces } = await measureLevel(
        { asset, body: job.body, geometry, stockId, loadouts, views: false },
        level,
        view,
      );
      // Only the listed guns lack a place, each named by its roster entry.
      const listed = readMissingList(list).filter(
        (gap) => gap.body === asset.id,
      );
      expect(listed.every((gap) => gap.kind === StockGapKind.Missing)).toBe(
        true,
      );
      for (const [i, item] of stock.entries())
        expect(
          stockIssues[i]
            .map((issue) => {
              const mount = item.roster.loadout.find(
                (m) => issue === 'missing:' + m.instanceId,
              );
              return mount ? mount.name + ' / ' + mount.location : issue;
            })
            .sort(),
        ).toEqual(
          listed
            .filter((gap) => gap.variant === item.id)
            .map((gap) => gap.gun + ' / ' + gap.location)
            .sort(),
        );
      expect(record.registrationIssues).toEqual([]);
      expect(record.customIssues).toEqual([]);
      expect(record.sectionIssues).toEqual([]);
      const base = {
        tonnage: job.body.tonnage,
        assetId: asset.id,
        level,
        bodySurfaces: surfaces,
        table: record.table,
      };
      const fitted = assembleCustomMount(
        { ...base, loadout },
        artistStock?.hardware,
      );
      const assembled = stripMesh(fitted.surfaces, G.Upper);
      const swapped = assembleCustomMount(
        { ...base, loadout: record.customLoadout },
        artistStock?.hardware,
      );
      const changed = stripMesh(swapped.surfaces, G.Upper);
      for (const [location, x, y, dx, dz] of [
        [L.LEFT_ARM, -17.116, 20.97, 0.01133, 0.01061],
        [L.RIGHT_ARM, 16.176, 22.749, -0.00895, 0.00409],
      ] as const) {
        const gun = guns.find((r) => r.location === location)!;
        const seat = record.table.hardpoints.find(
          (s) => s.location === location,
        )!;
        expect(gun.stockPiece?.style).toBe(style);
        const axis = gun.axis!;
        expect(axis.frame.origin[0]).toBeCloseTo(x, 2);
        expect(axis.frame.origin[1]).toBeCloseTo(y, 2);
        expect(axis.frame.forward[0]).toBeCloseTo(dx, 4);
        expect(axis.frame.forward[2]).toBeCloseTo(dz, 4);
        expect(axis.reach).toBeCloseTo(0.5603, 3);
        expect(axis.width).toBeCloseTo(2.35, 2);
        expect(axis.height).toBeCloseTo(2.56, 1);
        expect(matchesBarrel(seat, axis)).toBe(true);
        expect(
          record.stockPieces?.find((p) => p.hardpointId === seat.id),
        ).toMatchObject({ style, openings: 1 });
        const empty = assembleCustomMount(
          {
            ...base,
            loadout: loadout.filter((m) => m.location !== location),
          },
          artistStock?.hardware,
        );
        const unarmed = stripMesh(empty.surfaces, G.Upper);
        const shells =
          gun.stockPiece && 'shells' in gun.stockPiece
            ? gun.stockPiece.shells
            : [];
        expect(shells).toHaveLength(2);
        // The drawn cores are the artist's two, scaled to the table.
        const sizing = {
          tonnage: job.body.tonnage,
          chassisId: record.table.chassisId,
        };
        const [drawn] = artistStock!.hardware(
          seat,
          [style],
          level,
          sizing,
        ).weapons;
        expect(surfaceDigest(drawn)).toBe(
          record.stockPieces?.find((p) => p.hardpointId === seat.id)
            ?.surfaceHash,
        );
        const { lo, hi } = groupBounds(
          transformByFrame(
            drawn,
            invertFrame({ ...seat.anchor.rest, scale: 1 }),
          ),
          G.Upper,
        );
        const table = gunExtents(style, level, sizing);
        // One factor across: the cores keep their printed shape and have
        // the table's width times height.
        const inverse = invertFrame({ ...seat.anchor.rest, scale: 1 });
        const printed = shells.flatMap((witness) =>
          witnessedShell(original, witness)!.triangles.flatMap((t) =>
            [0, 1, 2].map((j) => {
              const at = 3 * original.indices[3 * t + j];
              return applyFrame(inverse, [
                original.positions[at],
                original.positions[at + 1],
                original.positions[at + 2],
              ]);
            }),
          ),
        );
        const [wide, high] = [0, 2].map(
          (k) =>
            Math.max(...printed.map((p) => p[k])) -
            Math.min(...printed.map((p) => p[k])),
        );
        const across = Math.sqrt((table.width / wide) * (table.height / high));
        expect(hi[0] - lo[0]).toBeCloseTo(wide * across, 4);
        expect(hi[2] - lo[2]).toBeCloseTo(high * across, 4);
        expect((hi[0] - lo[0]) * (hi[2] - lo[2])).toBeCloseTo(
          table.width * table.height,
          3,
        );
        const piece = stripMesh(drawn, G.Upper);
        expect(piece.shells).toHaveLength(2);
        for (const shell of shells) {
          expect(witnessedShell(original, shell)).toBeDefined();
          for (const mesh of [bare, unarmed, changed, assembled])
            expect(witnessedShell(mesh, shell)).toBeUndefined();
        }
        for (const core of piece.shells.map(shellWitness)) {
          for (const mesh of [bare, unarmed, changed])
            expect(witnessedShell(mesh, core)).toBeUndefined();
          expect(witnessedShell(assembled, core)).toBeDefined();
        }
        // Both the scope and the shroud remain even if the gun is empty.
        const retained = original.shells.filter(
          (s) =>
            (x < 0 ? s.hi[0] < -12 : s.lo[0] > 12) &&
            s.hi[1] > y - 4 &&
            (s.lo[2] > 34 || s.lo[2] < 26),
        );
        expect(retained).toHaveLength(2);
        for (const part of retained)
          expect(witnessedShell(unarmed, shellWitness(part))).toBeDefined();
        const [, , z] = axis.frame.origin;
        expect(frontFace(unarmed, undefined, x, z, 1).depth).toBeCloseTo(
          y - axis.reach,
          1,
        );
        expect(frontFace(assembled, undefined, x, z, 1).depth).toBeCloseTo(
          frontFace(piece, undefined, x, z, 1).depth,
          4,
        );
        // Include the complete outboard geometry so a protruding second
        // barrel cannot hide behind an unchanged source-piece witness.
        const tip = (m: typeof original) =>
          Math.max(
            ...m.shells
              .filter((s) => (x < 0 ? s.hi[0] < -12 : s.lo[0] > 12))
              .map((s) => s.hi[1]),
          );
        expect(tip(assembled)).toBeCloseTo(tip(original), 4);
      }
    }
  },
  90_000,
);

itWithModels(
  'keeps both Defiance arms unpaired when one board core loses its rear fitting',
  async () => {
    const pick = await print();
    const { stockId, stock, geometry, studio, board } = pick;
    const { roster, status } = stock.find((s) => s.id === stockId)!;
    const m = stripMesh(board.original, G.Upper);
    const tail = m.shells.filter(
      (s) =>
        s.hi[0] < -14 &&
        s.lo[1] > 2 &&
        s.hi[1] < 10 &&
        s.lo[2] > 28 &&
        s.hi[2] < 34,
    );
    expect(tail).toHaveLength(1);
    const edits = new StripEdits(m);
    expect(edits.remove(tail[0].triangles)).toBe(true);
    const result = pairPrint({
      studio: studio.original,
      board: edits.apply(board.original),
      geometry,
      identified: true,
      roster,
      status,
      variants: stock.map((s) => s.status.weapons),
    });
    expect(studio.paired.filter((r) => arms.includes(r.location))).toHaveLength(
      2,
    );
    for (const view of [result.studio, result.board]) {
      expect(view.paired.filter((r) => arms.includes(r.location))).toEqual([]);
      expect(
        view.strip.removals.filter((r) => arms.includes(r.location)),
      ).toEqual([]);
      expect(view.paired.filter((r) => r.openings === 6)).toHaveLength(2);
    }
  },
  60_000,
);
