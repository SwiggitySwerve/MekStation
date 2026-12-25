/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import {
  merge,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import { readGalleryLevel } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster } from '../gallery/rosters';
import { stripMesh, StripEdits } from '../gallery/stripMesh';
import { witnessedShell } from '../gallery/stripShellGeometry';
import { fitVariantSpikes } from '../gallery/variantSpikes';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
const reference = 'celerity-clr-02-x-d';
const carrierId = 'celerity-clr-03-oc';
const donorId = 'celerity-clr-05-x';
const rajah = 'celerity-clr-03omm-rajah';

itWithModels(
  'registers both real CLR-05-X spike clusters on the OC shoulders and keeps the Rajah unresolved',
  async () => {
    const { job, recipes, directory } = exactGalleryPrint(reference);
    const result = await prepareBody(job, recipes, directory, false);
    const { record, row } = result;
    expect(record).toMatchObject({
      modelId: carrierId,
      stockId: carrierId,
      approved: false,
      checks: {
        requested: 0,
        paired: 0,
        removals: true,
        sections: true,
        custom: false,
        registration: true,
        geometry: false,
      },
    });
    // Custom is false only for the launchers which cut into the jaw at
    // their table size. The fit names each of them.
    for (const level of LEVELS) {
      const { issues, probeIssues, customIssues, warnings } =
        record.levels[level];
      expect([...issues, ...probeIssues]).toEqual([]);
      expect(customIssues.length).toBeGreaterThan(0);
      expect(customIssues).toEqual(
        warnings.filter((w) => w.startsWith('shoulder-clearance:lt-front@')),
      );
    }
    // The OA and OD head guns have no point at their table size.
    expect(
      record.variants.filter((v) => !v.clear).map((v) => v.stockId),
    ).toEqual(['celerity-clr-03-oa', 'celerity-clr-03-od', rajah]);
    expect(
      record.variants.filter((v) => v.spikes).map((v) => v.stockId),
    ).toEqual([donorId]);
    const row05 = record.variants.find((v) => v.stockId === donorId)!;
    expect(row05).toMatchObject({
      clear: true,
      weapons: [],
      warnings: [],
      unresolved: [],
      studio: [],
      board: [],
    });
    const spikes = row05.spikes!;
    const carrier = job.body.models.find((a) => a.id === carrierId)!;
    const donor = job.body.models.find((a) => a.id === donorId)!;
    const roster = await readGalleryRoster(donorId, record.configuration);
    // The roster also lists the heat sink, which is inside the 'Mech.
    const loadout = roster.loadout.filter((m) => m.equipmentId === 'spikes');
    for (const altered of [
      { ...roster, loadout: loadout.slice(1) },
      { ...roster, loadout: loadout.map((m) => ({ ...m, slots: [4] })) },
      {
        ...roster,
        loadout: loadout.map((m) => ({ ...m, isRearMounted: true })),
      },
      { ...roster, warnings: [] },
      await readGalleryRoster(rajah, record.configuration),
    ]) {
      expect(
        fitVariantSpikes(
          job.body,
          carrier,
          donorId,
          altered,
          record.levels,
          directory,
        ),
      ).toBeUndefined();
    }
    for (const models of [
      job.body.models.filter((m) => m !== donor),
      [...job.body.models, donor],
      job.body.models.map((m) => (m === donor ? { ...m, source: rajah } : m)),
    ]) {
      expect(
        fitVariantSpikes(
          { ...job.body, models },
          carrier,
          donorId,
          roster,
          record.levels,
          directory,
        ),
      ).toBeUndefined();
    }
    expect(spikes).toMatchObject({ donorId, sourceHash: donor.sourceHash });
    for (const level of LEVELS) {
      const fit = spikes[level],
        { table, surfaceHash } = record.levels[level];
      const raw = readGalleryLevel(donor, level, directory);
      const mesh = stripMesh(raw, G.Lower);
      const bare = readGalleryLevel(carrier, level, directory);
      expect(fit.inputHash).toBe(donor[level].sha256);
      expect(fit.carrierHash).toBe(surfaceDigest(bare));
      expect(fit.carrierHash).toBe(surfaceHash);
      expect(fit.registration.scale).toBeCloseTo(0.98357, 4);
      expect(
        (Math.asin(fit.registration.forward[2]) * 180) / Math.PI,
      ).toBeCloseTo(15, 2);
      expect(fit.lateral).toBeCloseTo(0.217, 2);
      expect(fit.raise).toBeCloseTo(3.004, 2);
      expect(fit.pieces.map((p) => p.section)).toEqual([
        S.LEFT_TORSO,
        S.RIGHT_TORSO,
      ]);
      expect(fit.pieces.map((p) => p.key)).toEqual(
        loadout.map((m) => m.instanceId),
      );
      const assembled = fit.pieces.flatMap((p, i) => {
        const shell = witnessedShell(mesh, p.shell)!;
        const edits = new StripEdits(mesh);
        expect(edits.remove(shell.triangles)).toBe(true);
        const original = edits.removed(raw);
        expect(surfaceDigest(original)).toBe(p.originalHash);
        expect(p.frame.origin[0]).toBeCloseTo((i ? 1 : -1) * fit.lateral, 6);
        expect(p.frame.origin[1]).toBe(fit.registration.origin[1]);
        expect(p.frame.origin[2]).toBeCloseTo(
          fit.registration.origin[2] + fit.raise,
          6,
        );
        const surfaces = transformByFrame(original, p.frame);
        expect(surfaceDigest(surfaces)).toBe(p.surfaceHash);
        return surfaces;
      });
      expect(fit.stockHash).toBe(
        surfaceDigest(merge([...merge(bare), ...assembled])),
      );
      expect(fit.losses.map((d) => d.section)).toEqual(
        table.sectionCuts!.map((c) => c.section),
      );
      for (const loss of fit.losses) {
        const dropped = sectionSubtree(loss.section, record.configuration);
        expect(loss.remaining).toEqual(
          fit.pieces
            .filter((p) => !dropped.includes(p.section))
            .map((p) => p.key),
        );
        expect(loss.stockHash).not.toBe(fit.stockHash);
      }
    }
    verifyGalleryResult(job, JSON.parse(JSON.stringify(result)), false);
    for (const altered of [
      undefined,
      { ...spikes, donorId: rajah },
      { ...spikes, sourceHash: carrier.sourceHash },
      { ...spikes, studio: { ...spikes.studio, lateral: 0 } },
      {
        ...spikes,
        board: { ...spikes.board, losses: spikes.board.losses.slice(1) },
      },
    ]) {
      const variants = record.variants.map((v) =>
        v === row05 ? { ...v, spikes: altered } : v,
      );
      expect(() =>
        verifyGalleryResult(
          job,
          { ...result, record: { ...record, variants } },
          false,
        ),
      ).toThrow(/spike/i);
    }
    await expectListedGaps(record);
    expect(row.clear).toBe(
      record.variants.length - listedVariants(record).length,
    );
  },
  360_000,
);
