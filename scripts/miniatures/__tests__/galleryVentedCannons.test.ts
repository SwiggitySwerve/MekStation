/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { HEEL_INSET } from '@/components/gameplay/miniatureHierarchy/hardpoints';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { matchesBarrel } from '../gallery/barrels';
import { galleryCutPlan } from '../gallery/cuts';
import { prepareBody } from '../gallery/prepare';
import { printedPart } from '../gallery/printedInsert';
import { pairedRemovals } from '../gallery/registration';
import { repairLegs } from '../gallery/repairLegs';
import { verifyGalleryResult } from '../gallery/results';
import { seatContact } from '../gallery/seats';
import { recoverStockPieces } from '../gallery/stockPieces';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';
import { tableSized } from '../gallery/tableSized';
import { pairedVentedCannons } from '../gallery/ventedCannons';
import { crosses, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 55;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'dark-crow-2';
const darkCrow = galleryPrintFixture(id, undefined, id);
// On the board print the pipeline transfers a loose eight-triangle thigh
// fragment to the lower body. Test the same body that receives the guns.
function bareBody(
  print: Awaited<ReturnType<typeof darkCrow>>,
  level: MountLevel,
) {
  const { strip, cutPlan } = print[level];
  if (level === MountLevel.Studio) return strip.surfaces;
  const { refined } = cutPlan ?? galleryCutPlan(strip.surfaces, print.geometry);
  return (
    repairLegs(strip.surfaces, refined, print.geometry.configuration)
      ?.surfaces ?? strip.surfaces
  );
}
let preparation: ReturnType<typeof prepareBody> | undefined;
function stockFit() {
  const { job, directory, recipes } = exactGalleryPrint(id, id);
  return (preparation ??= prepareBody(job, recipes, directory, false));
}
const arms = [
  [L.LEFT_ARM, S.LEFT_UPPER_ARM, 'la-front', -1],
  [L.RIGHT_ARM, S.RIGHT_UPPER_ARM, 'ra-front', 1],
] as const;

itWithModels(
  'fits both Dark Crow vented cannon rims and casts each print’s own root',
  async () => {
    const print = await darkCrow();
    const {
      record: { levels },
    } = await stockFit();
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const source = print[level];
      const roots = arms.map(
        ([arm]) => source.paired.find((r) => r.location === arm)!,
      );
      expect(roots.map((r) => r.axis?.frame.forward[2])).toEqual([
        expect.closeTo(0.087156, 4),
        expect.closeTo(0.087156, 4),
      ]);
      const record = levels[level];
      const surfaces = bareBody(print, level);
      expect(surfaceDigest(surfaces)).toBe(record.surfaceHash);
      expect(record).toMatchObject({
        registrationIssues: [],
        sectionIssues: [],
        customIssues: [],
        probeIssues: [],
        issues: [],
      });
      for (const [index, [location, section, key, sign]] of arms.entries()) {
        const seat = record.table.hardpoints.find((s) => s.id === key)!;
        const axis = roots[index].axis!;
        const rest = seat.anchor.rest;
        expect(seat.location).toBe(location);
        expect(seat.section).toBe(section);
        expect(matchesBarrel(seat, axis)).toBe(true);
        expect(rest.forward[0]).toBeCloseTo(0, 4);
        expect(rest.forward[2]).toBeCloseTo(Math.sin((5 * Math.PI) / 180), 4);
        expect(rest.up[0]).toBeCloseTo(0, 4);
        expect(rest.up[2]).toBeCloseTo(Math.cos((5 * Math.PI) / 180), 4);
        expect(axis.width).toBeCloseTo(1.47237, 4);
        expect(axis.height).toBeCloseTo(axis.width, 5);
        const tip = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
        expect(tip[0]).toBeCloseTo(sign * 14.61891, 3);
        expect(tip[1]).toBeCloseTo(18.26374, 3);
        expect(tip[2]).toBeCloseTo(34.36576, 3);
        const reach =
          level === MountLevel.Board && sign < 0 ? 8.49854 : 8.44212;
        expect((seat.barrelFit!.front - HEEL_INSET) * rest.scale).toBeCloseTo(
          reach,
          4,
        );
        const [x, y, z] = seatContact(seat);
        expect(
          frontFace(stripMesh(surfaces, seat.group), undefined, x, z, 1).depth,
        ).toBeCloseTo(y, 4);
        const [gun] = seatHardware(
          seat,
          ['autocannon.lb-x.s1.r5'],
          level,
          SIZING,
        ).weapons;
        expect(crosses(meshTree(gun), meshTree(surfaces))).toBe(true);
        expect(
          record.stockPlacements.filter((p) => p.hardpointId === key),
        ).toHaveLength(1);
      }
    }
  },
  120000,
);

itWithModels(
  'requires two studio recesses and both board lips, with the same pair of forward LB 5-X guns',
  async () => {
    const { studio, board, stock, stockId, geometry } = await darkCrow();
    const { status, roster } = stock.find((s) => s.id === stockId)!;
    const raw = (source: typeof studio) =>
      stripGalleryWeapons(source.original, geometry, roster.loadout).removals;
    const pairs = pairedRemovals(raw(studio), raw(board));
    const fit = (
      high = studio.original,
      low = board.original,
      row = status,
      linked = pairs,
    ) => pairedVentedCannons(high, low, linked, geometry, row);
    expect(fit()?.size).toBe(2);
    const missing = new Map(
      [...pairs].filter(([r]) => r.location !== L.RIGHT_ARM),
    );
    expect(fit(undefined, undefined, undefined, missing)).toBeUndefined();
    for (const replacement of [
      { isRearMounted: true },
      { style: 'autocannon.lb-x.s2.r10' as const },
    ]) {
      const weapons = status.weapons.map((w) =>
        w.location === L.RIGHT_ARM ? { ...w, ...replacement } : w,
      );
      expect(fit(undefined, undefined, { ...status, weapons })).toBeUndefined();
    }
    // Collapse just one studio inner lip, or dent the sparse board muzzle.
    // Both keep the original barrel length, arm location and triangle counts.
    const dent = (surfaces: typeof studio.original, inner: boolean) => {
      let changed = 0;
      const damaged = surfaces.map((s) => {
        const positions = s.positions.slice();
        for (let i = 0; i < positions.length; i += 3) {
          const [x, y, z] = positions.subarray(i, i + 3);
          if (
            Math.abs(x + 14.619) > 0.8 ||
            Math.abs(y - 18.264) > 0.1 ||
            Math.abs(z - 34.366) > 0.8
          )
            continue;
          if (inner ? Math.hypot(x + 14.619, z - 34.366) > 0.54 : x > -15)
            continue;
          positions[i + 1] -= 0.15;
          changed++;
        }
        return { ...s, positions };
      });
      expect(changed).toBeGreaterThan(0);
      return damaged;
    };
    expect(fit(dent(studio.original, true))).toBeUndefined();
    expect(fit(undefined, dent(board.original, false))).toBeUndefined();
  },
  90000,
);

itWithModels(
  'recovers only the two original Dark Crow stock sleeves and clears them on a swap or loss',
  async () => {
    const print = await darkCrow();
    const { job } = exactGalleryPrint(id, id);
    const prepared = await stockFit();
    const { record } = prepared;
    const { loadout } = print.stock.find((s) => s.id === id)!.roster;
    expect(record.checks.geometry).toBe(true);
    expect(record.variants.filter((v) => v.clear)).toHaveLength(4);
    for (const level of [MountLevel.Studio, MountLevel.Board]) {
      const { original, strip, paired } = print[level];
      const {
        table,
        stockPlacements: placements,
        stockPieces,
        customLoadout,
      } = record.levels[level];
      expect(stockPieces?.map((p) => p.hardpointId).sort()).toEqual([
        'la-front',
        'ra-front',
      ]);
      const body = bareBody(print, level);
      const input = {
        tonnage: TONNAGE,
        asset: print.asset,
        stockId: id,
        table,
        level,
        paired,
        original,
        body,
        placements,
      };
      expect(
        recoverStockPieces({ ...input, stockId: 'dark-crow-3' }),
      ).toBeUndefined();
      const stock = recoverStockPieces(input)!;
      expect(stock.pieces).toEqual(stockPieces);
      const request = {
        tonnage: TONNAGE,
        assetId: id,
        bodySurfaces: body,
        table,
        level,
        loadout,
      };
      const mounted = assembleCustomMount(request, stock.hardware);
      const source = stripMesh(original, G.Upper);
      const bare = stripMesh(body, G.Upper);
      const assembled = stripMesh(mounted.surfaces, G.Upper);
      const custom = { ...request, loadout: customLoadout };
      const swapped = assembleCustomMount(custom, stock.hardware);
      const replacement = stripMesh(swapped.surfaces, G.Upper);
      expect(surfaceDigest(swapped.surfaces)).toBe(
        surfaceDigest(assembleCustomMount(custom).surfaces),
      );
      const empty = assembleCustomMount(
        { ...request, loadout: [] },
        stock.hardware,
      );
      expect(empty.placements).toEqual([]);
      expect(surfaceDigest(empty.surfaces)).toBe(surfaceDigest(body));
      for (const [location, section, key, sign] of arms) {
        const seat = table.hardpoints.find((s) => s.id === key)!;
        const piece = stock.pieces.find((p) => p.hardpointId === key)!;
        expect(piece).toMatchObject({
          style: 'autocannon.lb-x.s1.r5',
          assetId: id,
          section,
          level,
          openings: 1,
          sha256: print.asset[level].sha256,
        });
        const root = strip.removals.find((r) => r.location === location)!;
        const real = printedPart(source, root)!;
        expect(real.triangles).toHaveLength(
          level === MountLevel.Studio ? 2009 : sign < 0 ? 249 : 254,
        );
        const edits = new StripEdits(source);
        expect(edits.remove(real.triangles)).toBe(true);
        // The drawn sleeve is the artist's own, at the table size.
        const sized = tableSized(
          { surfaces: edits.removed(original) },
          seat,
          piece.style,
          level,
          { tonnage: TONNAGE, chassisId: table.chassisId },
        ).surfaces;
        expect(surfaceDigest(sized)).toBe(piece.surfaceHash);
        const drawn = stripMesh(sized, G.Upper).shells;
        expect(drawn).toHaveLength(1);
        const witness = shellWitness(drawn[0]);
        expect(witnessedShell(bare, shellWitness(real))).toBeUndefined();
        expect(witnessedShell(bare, witness)).toBeUndefined();
        expect(witnessedShell(assembled, witness)).toBeDefined();
        expect(witnessedShell(replacement, witness)).toBeUndefined();
        const recovered = stock.hardware(seat, [piece.style], level, SIZING);
        expect(recovered.weapons).toHaveLength(1);
        expect(recovered.supports).toEqual([]);
        expect(surfaceDigest(recovered.weapons[0])).toBe(piece.surfaceHash);
        const other =
          level === MountLevel.Board ? MountLevel.Studio : MountLevel.Board;
        expect(
          surfaceDigest(
            stock.hardware(seat, [piece.style], other, SIZING).weapons[0],
          ),
        ).toBe(
          surfaceDigest(
            seatHardware(seat, [piece.style], other, SIZING).weapons[0],
          ),
        );
        const loss = assembleCustomMount(
          {
            ...request,
            omittedSections: sectionSubtree(
              section,
              print.geometry.configuration,
            ),
          },
          stock.hardware,
        );
        expect(loss.placements).toEqual(
          placements.filter((p) => p.hardpointId !== key),
        );
        expect(
          witnessedShell(stripMesh(loss.surfaces, G.Upper), witness),
        ).toBeUndefined();
      }
    }
    verifyGalleryResult(job, prepared, false);
    const { board } = record.levels;
    const tampered = {
      ...board,
      stockPieces: board.stockPieces!.map((piece, i) =>
        i === 0 ? { ...piece, sha256: print.asset.studio.sha256 } : piece,
      ),
    };
    expect(() =>
      verifyGalleryResult(
        job,
        {
          ...prepared,
          record: { ...record, levels: { ...record.levels, board: tampered } },
        },
        false,
      ),
    ).toThrow('Wrong gallery piece');
  },
  120000,
);
