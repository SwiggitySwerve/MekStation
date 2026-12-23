/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairedArmClusters } from '../gallery/armClusters';
import { sleeve } from '../gallery/lightCannons';
import { prepareBody } from '../gallery/prepare';
import { seatContact } from '../gallery/seats';
import { stripGalleryWeapons } from '../gallery/strip';
import { frontFace } from '../gallery/stripCandidates';
import { galleryBounds, stripMesh, StripEdits } from '../gallery/stripMesh';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';
import { expectListedGaps } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'wendigo-vp-prime';
const fixture = galleryPrintFixture(id);

itWithModels(
  'measures both Wendigo-VP pulse lenses and the outboard PPC on the actual arm',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(id);
    const { record } = await prepareBody(job, recipes, directory, false);
    expect(record.modelId).toBe(id);
    expect(record.approved).toBe(false);
    expect(record.checks).toMatchObject({
      paired: 5,
      requested: 5,
      removals: true,
      registration: true,
      sections: true,
      custom: true,
    });
    expect(record.review).toEqual([]);
    expect(record.variants).toHaveLength(2);
    await expectListedGaps(record);
    const pick = await fixture();
    for (const level of ['studio', 'board'] as const) {
      const { table, stockPlacements } = record.levels[level];
      const bare = stripMesh(pick[level].strip.surfaces, G.Upper);
      const board = level === 'board';
      const seats = table.hardpoints
        .filter((s) => s.location === L.RIGHT_ARM)
        .sort((a, b) => a.id.localeCompare(b.id));
      expect(seats).toHaveLength(3);
      const expected = board
        ? [
            [20.4463, 11.1563, 34.9104, 1.8966, 0.6631],
            [24.3434, 11.3825, 38.2491, 2.338, 11.8396],
            [19.9253, 11.1312, 40.8653, 1.8966, 0.6631],
          ]
        : [
            [20.4295, 10.9502, 34.9645, 1.8951, 0.6626],
            [24.3234, 11.3894, 38.3005, 2.336, 11.8136],
            [19.909, 10.9502, 40.9146, 1.8951, 0.6626],
          ];
      const carriers = [];
      for (const [i, seat] of seats.entries()) {
        const [x, y, z, w, d] = expected[i];
        const { rest } = seat.anchor;
        expect(seat.barrelFit).toBeDefined();
        expect(seat.barrelFit!.estimated).toBeUndefined();
        const contact = seatContact(seat);
        const { shell, depth } = frontFace(
          bare,
          undefined,
          contact[0],
          contact[2],
          1,
        );
        expect(shell).toBeDefined();
        expect(depth).toBeCloseTo(contact[1], 4);
        carriers.push(shell);
        for (const [j, v] of [x, y, z].entries())
          expect(contact[j]).toBeCloseTo(v, 3);
        expect(rest.forward[1]).toBeCloseTo(1, 6);
        expect(seat.barrelFit!.width * rest.scale).toBeCloseTo(w, 3);
        expect(seat.barrelFit!.height * rest.scale).toBeCloseTo(w, 3);
        const tip = applyFrame(rest, [0, seat.barrelFit!.front, 0]);
        expect(tip[1] - contact[1]).toBeCloseTo(d, 3);
        expect(
          stockPlacements.find((p) => p.hardpointId === seat.id)?.style,
        ).toBe(i === 1 ? 'ppc.er.s2' : 'pulse.s2');
        const fit = record.alignment.find(
          (a) => a.level === level && a.seat === seat.id,
        )!;
        expect(fit.source).toBe('Measured barrel');
        expect(fit.depth).toBeCloseTo(d, 3);
        if (board && i !== 1)
          expect(fit.issue).toContain('Recessed laser seated on board armor');
        else expect(fit.issue).toBeUndefined();
      }
      expect(carriers[0]).toBe(carriers[2]);
      expect(carriers[0]).not.toBe(carriers[1]);
    }
  },
  90000,
);

itWithModels(
  'requires the surviving board PPC ring, both original pulse axes and the retained carrier',
  async () => {
    const pick = await fixture();
    const { roster, status } = pick.stock.find((s) => s.id === id)!;
    const { geometry } = pick;
    const studio = pick.studio.original,
      board = pick.board.original;
    const input = { geometry, studio, board, status, roster, identified: true };
    const high = stripGalleryWeapons(studio, geometry, roster.loadout);
    const low = stripGalleryWeapons(board, geometry, roster.loadout);
    const pair = pairedArmClusters({ high, low }, input);
    expect(pair).toBeDefined();
    expect(pair!.high.surfaces).toBe(high.surfaces);
    expect(pair!.low.surfaces).toBe(low.surfaces);
    const arm = low.removals.filter((r) => r.location === L.RIGHT_ARM);
    const [ppc, lens] = arm;
    expect(
      pair!.low.removals.filter((r) => r.coverShift).map((r) => r.coverShift),
    ).toEqual([expect.closeTo(0.172, 3), expect.closeTo(0.1971, 3)]);
    expect(
      pairedArmClusters({ high, low }, { ...input, identified: false }),
    ).toBeUndefined();
    const missing = {
      ...low,
      removals: low.removals.map((r) =>
        r === lens ? { ...r, axis: undefined } : r,
      ),
    };
    expect(pairedArmClusters({ high, low: missing }, input)).toBeUndefined();
    const bare = stripMesh(low.surfaces, G.Upper);
    const carrier = frontFace(
      bare,
      undefined,
      lens.center[0],
      lens.center[2],
      1,
    );
    const edit = new StripEdits(bare);
    expect(edit.remove(bare.shells[carrier.shell!].triangles)).toBe(true);
    expect(
      pairedArmClusters(
        { high, low: { ...low, surfaces: edit.apply(low.surfaces) } },
        input,
      ),
    ).toBeUndefined();

    // Displace one of the five surviving ring vertices along the shaft.
    // The gross bounds, count and support still identify the same shell.
    const chipped = board.map((s) => {
      const p = s.positions.slice();
      for (let j = 0; j < p.length; j += 3) {
        if (
          Math.abs(p[j] - 23.61168) < 0.0001 &&
          Math.abs(p[j + 1] - 22.85642) < 0.0001 &&
          Math.abs(p[j + 2] - 39.16071) < 0.0001
        )
          p[j + 1] -= 0.07;
      }
      return { ...s, positions: p };
    });
    expect(
      sleeve(stripMesh(chipped, G.Upper), ppc, galleryBounds(chipped).height),
    ).toBeDefined();
    expect(
      pairedArmClusters({ high, low }, { ...input, board: chipped }) ===
        undefined,
    ).toBe(true);
  },
  90000,
);
