/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { pairPrint } from '../gallery/pairedPrint';
import { rosterStatus } from '../gallery/rosters';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';
import { galleryPrintFixture } from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const titan = galleryPrintFixture('titan-ti-1a', undefined, 'titan-ti-1aj');

itWithModels(
  'clears the measured board armor at all four Titan launcher lips without moving the sockets',
  async () => {
    const { studio, board } = await titan();
    const plates = studio.paired.filter((r) => r.face);
    expect(plates).toHaveLength(5);
    expect(plates.filter((r) => r.kind === 'wells')).toHaveLength(1);
    for (const high of plates) {
      const low = board.paired[studio.paired.indexOf(high)];
      expect(low.face).toEqual(high.face);
      if (high.kind === 'wells') {
        // This plate already has a raised lip on the retained casting.
        expect(high.launcherLift).toBeUndefined();
        expect(low.launcherLift).toBeUndefined();
        continue;
      }
      const raw = studio.strip.removals.find(
        (r) =>
          r.location === high.location &&
          r.center.every((x, i) => x === high.center[i]),
      )!;
      // Deepest observed contact in a stock SRM4 or a custom LRM20 bore.
      const depth =
        raw.location === L.CENTER_TORSO
          ? 0.0000724
          : raw.location === L.LEFT_TORSO
            ? 0.03206
            : raw.center[0] < 5.5
              ? 0.02376
              : 0;
      const lift = high.launcherLift ?? 0;
      expect(lift).toBeGreaterThan(depth);
      expect(lift).toBeLessThan(0.07);
      expect(low.launcherLift).toBe(lift);
      expect(raw.launcherLift).toBeUndefined();
      const { frame } = raw.face!;
      const expected = applyFrame(frame, [0, lift, 0]);
      high.face!.frame.origin.forEach((x, i) =>
        expect(x).toBeCloseTo(expected[i], 7),
      );
      expect(high.face).toEqual({
        ...raw.face,
        frame: { ...frame, origin: high.face!.frame.origin },
      });
    }
  },
  90000,
);

itWithModels(
  'matches a forward-facing laser set back behind the waist plane and leaves the visor and carrier intact',
  async () => {
    const print = await titan();
    expect(print.score.paired).toBe(14);
    for (const { paired, strip, original } of [print.studio, print.board]) {
      const head = paired.filter((r) => r.location === L.HEAD);
      expect(head).toHaveLength(1);
      const axis = head[0].axis!;
      const [x, y, z] = axis.frame.origin;
      expect(x).toBeCloseTo(-0.4765, 3);
      expect(y).toBeCloseTo(-0.3269, 3);
      expect(z).toBeCloseTo(52.5544, 3);
      expect(axis.frame.forward[2]).toBeCloseTo(-0.0842, 3);
      expect(axis.width).toBeCloseTo(1.6396, 3);
      const source = stripMesh(original, G.Upper),
        bare = stripMesh(strip.surfaces, G.Upper);
      const [u, v, w] = applyFrame(axis.frame, [0, -axis.reach, 0]);
      expect(frontFace(bare, undefined, u, w, 1).depth).toBeCloseTo(v, 4);
      expect(frontFace(source, undefined, u, w, 1).depth - v).toBeGreaterThan(
        0.13,
      );
      expect(bare.protectedFaces.size).toBe(source.protectedFaces.size);
      expect(strip.warnings).toEqual([]);
    }
  },
  90000,
);

itWithModels(
  'requires a matching head laser and real corresponding insert on both meshes',
  async () => {
    const { geometry, stock, stockId, studio, board } = await titan();
    const { roster } = stock.find((s) => s.id === stockId)!;
    const incoming = {
      ...roster,
      loadout: roster.loadout.map((m) =>
        m.location === L.HEAD ? { ...m, isRearMounted: true } : m,
      ),
    };
    let changed = 0;
    const moved = board.original.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        if (
          positions[i] > -1.31 &&
          positions[i] < 0.35 &&
          positions[i + 1] > -0.5 &&
          positions[i + 1] < -0.35 &&
          positions[i + 2] > 51.7
        ) {
          positions[i + 1] -= 0.3;
          changed++;
        }
      return { ...s, positions };
    });
    expect(changed).toBeGreaterThan(0);
    for (const [rows, coarse] of [
      [incoming, board.original],
      [roster, moved],
    ] as const) {
      const status = rosterStatus(rows, false);
      const result = pairPrint({
        studio: studio.original,
        board: coarse,
        geometry,
        status,
        roster: rows,
        identified: true,
        variants: [status.weapons],
      });
      for (const fit of [result.studio, result.board])
        expect(fit.paired.some((r) => r.location === L.HEAD)).toBe(false);
    }
  },
  90000,
);
