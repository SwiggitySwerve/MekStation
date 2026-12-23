/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { sectionSubtree } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { recoverStockPieces } from '../gallery/stockPieces';
import { StripEdits, stripMesh } from '../gallery/stripMesh';
import { shellWitness, witnessedShell } from '../gallery/stripShellGeometry';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 40;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

for (const [id, model, styles] of [
  ['initiate-ini-02', 'initiate-ini-04', ['ppc.light.s1', 'ppc.light.s1']],
  [
    'notos-prime',
    'notos-a',
    ['gauss.hyper.s2.r20', 'laser.er.s1', 'laser.er.s1'],
  ],
] as const) {
  itWithModels(
    'assembles the actual recessed stock barrels on ' +
      model +
      ' at both levels',
    async () => {
      const {
        jobs: [job],
        recipes,
        directory,
      } = readGalleryJobs([id]);
      const prepared = await prepareBody(job, recipes, directory, false);
      const { record } = prepared;
      expect(record.modelId).toBe(model);
      expect(record.approved).toBe(false);
      expect(record.checks.geometry).toBe(true);
      expect(record.variants.every((v) => v.clear)).toBe(true);
      verifyGalleryResult(job, prepared, false);
      const rosters = new Map(
        await Promise.all(
          job.body.variantIds.map(
            async (variant) =>
              [
                variant,
                await readGalleryRoster(variant, record.configuration),
              ] as const,
          ),
        ),
      );
      const choice = selectGalleryPrint(job, recipes, rosters, directory);
      for (const level of LEVELS) {
        const r = record.levels[level];
        expect(r.stockPieces?.map((p) => p.style).sort()).toEqual(styles);
        const { original, paired, strip } = choice[level];
        const { table, stockPlacements: placements } = r;
        const body = strip.surfaces;
        const input = {
          asset: choice.asset,
          stockId: model,
          level,
          table,
          original,
          body,
          paired,
          placements,
        };
        const stock = recoverStockPieces(input)!;
        expect(stock.pieces).toEqual(r.stockPieces);
        const request = {
          tonnage: TONNAGE,
          assetId: model,
          table,
          level,
          bodySurfaces: body,
          loadout: rosters.get(model)!.loadout,
        };
        expect(surfaceDigest(body)).toBe(r.surfaceHash);
        const emptyRequest = { ...request, loadout: [] };
        const cleared = assembleCustomMount(emptyRequest, stock.hardware);
        expect(cleared.placements).toEqual([]);
        // The Initiate's unoccupied center launcher retains its cover plate.
        expect(cleared.emptyCovers).toEqual(
          model === 'initiate-ini-04' ? ['ct-front'] : [],
        );
        expect(surfaceDigest(cleared.surfaces)).toBe(
          surfaceDigest(assembleCustomMount(emptyRequest).surfaces),
        );
        const custom = { ...request, loadout: r.customLoadout };
        expect(
          surfaceDigest(assembleCustomMount(custom, stock.hardware).surfaces),
        ).toBe(surfaceDigest(assembleCustomMount(custom).surfaces));
        const source = stripMesh(original, G.Upper);
        const empty = stripMesh(body, G.Upper);
        for (const p of stock.pieces) {
          const seat = table.hardpoints.find((s) => s.id === p.hardpointId)!;
          const part = stock.hardware(seat, [p.style], level, SIZING)
            .weapons[0];
          expect(surfaceDigest(part)).toBe(p.surfaceHash);
          const print = stripMesh(part, G.Upper);
          const hag = p.style === 'gauss.hyper.s2.r20';
          expect(print.shells).toHaveLength(hag && level === 'studio' ? 4 : 1);
          const edits = new StripEdits(source);
          for (const shell of print.shells) {
            const witness = shellWitness(shell);
            const real = witnessedShell(source, witness)!;
            expect(witnessedShell(empty, witness)).toBeUndefined();
            expect(edits.remove(real.triangles)).toBe(true);
          }
          expect(surfaceDigest(edits.removed(original))).toBe(p.surfaceHash);
          expect(seat.anchor.rest.forward[2]).toBeCloseTo(
            model === 'notos-a' ? Math.sin(-Math.PI / 36) : 0.0128,
            3,
          );
          if (p.style === 'laser.er.s1') {
            expect(seat.anchor.rest.up[0]).toBeCloseTo(
              Math.sin((35 * Math.PI) / 180),
              3,
            );
            expect(seat.barrelFit!.width * seat.anchor.rest.scale).toBeCloseTo(
              1.654,
              2,
            );
          }
          if (hag) {
            expect(p.openings).toBe(3);
            expect(p.mouths).toHaveLength(3);
            expect(new Set(p.mouths!.map((m) => m.origin.join(','))).size).toBe(
              3,
            );
            expect(Math.max(...print.shells.map((s) => s.hi[1]))).toBeLessThan(
              10.13,
            );
            const bad = { ...p, mouths: p.mouths!.slice().reverse() };
            const edited = {
              ...record,
              levels: {
                ...record.levels,
                [level]: {
                  ...r,
                  stockPieces: stock.pieces.map((x) => (x === p ? bad : x)),
                },
              },
            };
            expect(() =>
              verifyGalleryResult(job, { ...prepared, record: edited }, false),
            ).toThrow('Wrong gallery piece');
          } else if (model === 'initiate-ini-04') {
            // The original long liner is visible in a channel all the way back to the cuff.
            const [tube] = print.shells;
            expect(tube.hi[1] - tube.lo[1]).toBeGreaterThan(6.4);
          }
          const omittedSections = sectionSubtree(
            p.section,
            record.configuration,
          );
          const loss = assembleCustomMount(
            { ...request, omittedSections },
            stock.hardware,
          );
          expect(
            loss.placements.some((q) => q.instanceId === p.instanceId),
          ).toBe(false);
          expect(
            loss.placements.filter((q) =>
              stock.pieces.some((s) => s.instanceId === q.instanceId),
            ),
          ).toHaveLength(
            stock.pieces.filter((s) => !omittedSections.includes(s.section))
              .length,
          );
        }
      }
    },
    120000,
  );
}
