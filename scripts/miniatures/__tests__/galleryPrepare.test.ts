/**
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import type { ISeatHardpoint } from '@/components/gameplay/miniatureHierarchy/hardpoints';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { gunExtents } from '@/components/gameplay/miniatureAssets/weaponSize';
import { applyFrame } from '@/components/gameplay/miniatureHierarchy/frames';

import { inspectPrint } from '../gallery/inputs';
import { placementClear, prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { HEEL_INSET } from '../gallery/seats';
import { parseGalleryArgs, runGallery } from '../prepareGallery';
import { exactGalleryPrint } from './galleryPrint.test-support';
import { expectListedGaps, listedVariants } from './listedGaps.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const selection = 'antlion-lk-3d';
const tmp = mkdtempSync(join(tmpdir(), 'mek-prepare-gallery-'));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

describe('offline candidate preparation', () => {
  it('accepts an explicit bounded worker count and keeps a serial default', () => {
    const args = ['--out', tmp];
    expect(parseGalleryArgs(args).workers).toBe(1);
    for (const n of [1, 2, 3])
      expect(parseGalleryArgs([...args, '--workers', String(n)]).workers).toBe(
        n,
      );
    for (const n of ['', '0', '-1', '4', '1.5', '2x', 'Infinity'])
      expect(() => parseGalleryArgs([...args, '--workers=' + n])).toThrow(
        /workers/,
      );
    expect(() =>
      parseGalleryArgs([...args, '--workers=2', '--workers=3']),
    ).toThrow(/Repeated option --workers/);
  });
  itWithModels(
    'produces byte-identical evidence with two workers and in manifest order',
    async () => {
      const out = join(tmp, 'parallel');
      const ids = [selection, 'mongoose-ii-mon-266'];
      const args = [
        '--out',
        out,
        '--bodies',
        [...ids].reverse().join(','),
        '--views',
      ];
      const result = await runGallery(
        parseGalleryArgs([...args, '--workers=2']),
      );
      expect(result.failed).toBe(0);
      expect(result.rows.map((row) => row.referenceId)).toEqual(ids);
      for (const id of ids) {
        for (const level of ['board', 'studio'])
          expect(
            readFileSync(join(out, 'sheets', id + '.' + level + '.png'))
              .subarray(1, 4)
              .toString(),
          ).toBe('PNG');
      }
      expect(await runGallery(parseGalleryArgs([...args, '--check']))).toEqual(
        result,
      );
      writeFileSync(join(out, 'candidates', selection + '.json'), 'changed');
      await expect(
        runGallery(parseGalleryArgs([...args, '--workers=2', '--check'])),
      ).rejects.toThrow(/stale evidence.*antlion/);
    },
    // This waits on worker threads, so the limit can stop it, unlike the
    // synchronous tests below. It took 128 s locally; hosted runners are slower.
    480000,
  );
  itWithModels(
    'clears the waist-split Locust chin barrel for all 28 stock fits without certifying an unlabelled print',
    async () => {
      const out = join(tmp, 'waist-barrel');
      const id = 'locust-lct-1v';
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', id]),
      );
      const result = JSON.parse(
        readFileSync(join(out, 'candidates', id + '.json'), 'utf8'),
      );
      await expectListedGaps(result);
      expect(report).toMatchObject({
        bodies: 1,
        variants: 28,
        clear: 28 - listedVariants(result).length,
        failed: 0,
        approved: 0,
      });
      expect(result.selection.identified).toBe(false);
      expect(result.approved).toBe(false);
      expect(result.checks.removals).toBe(false);
      for (const level of ['board', 'studio']) {
        const {
          removals,
          probeIssues,
          customIssues,
          sectionIssues,
          registrationIssues,
        } = result.levels[level];
        expect(removals).toContainEqual(
          expect.objectContaining({
            location: 'Center Torso',
            kind: 'trim',
            waistTriangles: level === 'board' ? 58 : 274,
            removedTriangles: level === 'board' ? 335 : 3534,
          }),
        );
        expect({
          probeIssues,
          customIssues,
          sectionIssues,
          registrationIssues,
        }).toEqual({
          probeIssues: [],
          customIssues: [],
          sectionIssues: [],
          registrationIssues: [],
        });
      }
    },
    120000,
  );
  itWithModels(
    'keeps raised housings with their side torso and resolves only independently supported bores',
    async () => {
      const out = join(tmp, 'shoulders-and-probes');
      const ids = [
        'gauntlet-gtl-1o',
        'rakshasa-mdg-1a',
        'viking-vkg-2f',
        'werewolf-wer-lf-004',
      ];
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', ids.join(',')]),
      );
      expect(report).toMatchObject({ bodies: 4, failed: 0, approved: 0 });
      for (const [i, id] of ids.entries()) {
        const result = JSON.parse(
          readFileSync(join(out, 'candidates', id + '.json'), 'utf8'),
        );
        for (const level of ['studio', 'board']) {
          const { table, sectionIssues, warnings, removals } =
            result.levels[level];
          if (i < 2) {
            for (const section of ['left-torso', 'right-torso'])
              expect(table.sectionCuts).toContainEqual(
                expect.objectContaining({
                  section,
                  group: 'upper',
                  mode: 'remove-shells',
                }),
              );
            expect(sectionIssues).toEqual([]);
          } else {
            expect(removals).toHaveLength(i === 2 ? 6 : 4);
            expect(warnings).toEqual([]);
            expect(removals).toContainEqual(
              expect.objectContaining({
                location: i === 2 ? 'Left Torso' : 'Left Arm',
                axis: expect.any(Object),
              }),
            );
          }
        }
      }
    },
    180000,
  );
  itWithModels(
    'keeps hanging gauntlets with the forearm through twists and section loss',
    async () => {
      const out = join(tmp, 'arm-rims');
      const ids = ['beowulf-beo-12', 'hitotsume-kozo-hkz-1f'];
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', ids.join(',')]),
      );
      expect(report).toMatchObject({ bodies: 2, failed: 0, approved: 0 });
      // Retaining the wrist rails can favor the raised BEO-12. Exercise the
      // hanging BEO-14 print explicitly with the complete stock roster.
      const { job, recipes, directory } = exactGalleryPrint(
        ids[0],
        'beowulf-beo-14',
      );
      const beowulf = await prepareBody(job, recipes, directory, false);
      verifyGalleryResult(job, beowulf, false);
      const kozo = JSON.parse(
        readFileSync(join(out, 'candidates', ids[1] + '.json'), 'utf8'),
      );
      await expectListedGaps(kozo);
      // The hanging print has one gun point on the left arm and no torso
      // point for the BEO-14 small laser. It is not the gallery's print, so
      // the one list does not name these guns.
      const gap = (location: string, gun: string) =>
        'missing:mount:' + location + ':' + gun;
      const withoutPoint: Record<string, string[]> = {
        'beowulf-beo-12': [gap('Left Arm', 'er-medium-laser:1')],
        'beowulf-beo-14': [
          gap('Left Arm', 'medium-vsp-laser:1'),
          gap('Left Torso', 'small-laser:0'),
        ],
        'beowulf-beo-x-7a': [
          gap('Left Arm', 'er-medium-laser:1'),
          gap('Right Arm', 'er-medium-laser:1'),
        ],
        'beowulf-c': [gap('Left Arm', 'medium-pulse-laser:1')],
      };
      expect(beowulf.record.variants.map((v) => v.stockId).sort()).toEqual(
        Object.keys(withoutPoint),
      );
      for (const [result, modelId, triangles] of [
        [beowulf.record, job.asset.id, { studio: 410, board: 246 }],
        [kozo, ids[1], { studio: 724, board: 222 }],
      ] as const) {
        expect(result.modelId).toBe(modelId);
        for (const level of LEVELS) {
          const { repairs, table, sectionIssues, customIssues, probeIssues } =
            result.levels[level];
          expect(repairs).toContainEqual(
            expect.objectContaining({
              section: 'left-hand',
              triangles: triangles[level],
            }),
          );
          for (const section of ['left-hand', 'left-forearm']) {
            expect(table.sectionCuts).toContainEqual(
              expect.objectContaining({
                section,
                group: 'upper',
                mode: 'remove-shells',
              }),
            );
          }
          expect(
            sectionIssues.filter((issue: string) => issue.includes('left-')),
          ).toEqual([]);
          expect(customIssues).toEqual([]);
          expect(probeIssues).toEqual([]);
          if (result === kozo) continue;
          for (const variant of beowulf.record.variants)
            expect(variant[level]).toEqual(withoutPoint[variant.stockId]);
        }
      }
    },
    180000,
  );
  itWithModels.each([
    ['tundra-wolf-2', 'tundra-wolf-4'],
    ['hauptmann-ha1-o', 'hauptmann-ha1-of'],
    ['silver-fox-svr-5x', 'silver-fox-svr-5y'],
  ])(
    'clears only obstructed styles at measured lips on %s',
    async (id, print) => {
      const out = join(tmp, 'clear-rims-' + id);
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', id]),
      );
      expect(report).toMatchObject({ bodies: 1, failed: 0, approved: 0 });
      const result = JSON.parse(
        readFileSync(join(out, 'candidates', id + '.json'), 'utf8'),
      );
      expect(result.modelId).toBe(print);
      expect(result.checks.registration).toBe(true);
      await expectListedGaps(result);
      for (const level of ['studio', 'board']) {
        const { table, customIssues, probeIssues, sectionIssues } =
          result.levels[level];
        expect(sectionIssues).toEqual([]);
        const seats: ISeatHardpoint[] = table.hardpoints;
        let blocked: string[] = [];
        // A custom Large Laser on the board mesh is wider than the port.
        if (id === 'hauptmann-ha1-o' && level === 'board') {
          const { anchor, barrelFit } = seats.find((s) => s.id === 'la-front')!;
          expect(
            gunExtents('laser.s3', level as MountLevel, {
              tonnage: result.tonnage,
            }).width,
          ).toBeGreaterThan(barrelFit!.width * anchor.rest.scale);
          blocked = ['blocked:la-front[0]'];
        }
        // The flush lens keeps its front, so a custom PPC ends in the armor.
        if (id === 'tundra-wolf-2') blocked = ['blocked:rt-front[0]'];
        // A table-size Flamer on the recessed port sits behind body armor.
        if (id === 'silver-fox-svr-5x') blocked = ['blocked:ra-front[0]'];
        expect(customIssues).toEqual(blocked);
        expect(probeIssues).toEqual(blocked);
        if (id === 'silver-fox-svr-5x') {
          // The stock laser stays recessed. A replacement bell takes the
          // table thickness and the artist's muzzle.
          const arm = seats.find((s) => s.id === 'ra-front')!;
          const fit = arm.barrelFit!;
          expect(fit.estimated).toBeUndefined();
          expect(fit.front).toBeCloseTo(2.40219, 4);
          const flamer = report.rows[0].customAlignment!.find(
            (m) => m.level === level && m.seat === arm.id,
          )!;
          expect(flamer.style).toBe('Flamer');
          expect(flamer.depth).toBeCloseTo(
            (fit.front - HEEL_INSET) * arm.anchor.rest.scale,
            4,
          );
          expect(flamer.width).toBeCloseTo(
            gunExtents('flamer.s1', level as MountLevel, {
              tonnage: result.tonnage,
            }).width,
            4,
          );
        }
      }
    },
    120000,
  );
  itWithModels(
    'separates the three Initiate nozzles from their shared armor and from each other',
    async () => {
      const out = join(tmp, 'arm-cluster');
      const id = 'initiate-ini-02';
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', id]),
      );
      const result = JSON.parse(
        readFileSync(join(out, 'candidates', id + '.json'), 'utf8'),
      );
      await expectListedGaps(result);
      expect(report).toMatchObject({
        bodies: 1,
        variants: 2,
        clear: 2 - listedVariants(result).length,
        failed: 0,
        approved: 0,
      });
      for (const level of ['studio', 'board']) {
        const { table, registrationIssues, probeIssues, customIssues } =
          result.levels[level];
        expect(registrationIssues).toEqual([]);
        expect(probeIssues).toEqual([]);
        expect(customIssues).toEqual([]);
        const guns = table.hardpoints.filter((s: { id: string }) =>
          s.id.startsWith('ra-front'),
        );
        expect(guns).toHaveLength(3);
        for (const { anchor, barrelFit } of guns) {
          expect(barrelFit.estimated).toBeUndefined();
          expect(
            (barrelFit.front - HEEL_INSET) * anchor.rest.scale,
          ).toBeCloseTo(1.16, 1);
        }
      }
    },
    120000,
  );
  itWithModels(
    'keeps the Tundra Wolf shoulder lenses above the chest and outside its cockpit on both meshes',
    async () => {
      const out = join(tmp, 'high-collars');
      const id = 'tundra-wolf-2';
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', id]),
      );
      expect(report).toMatchObject({
        bodies: 1,
        variants: 5,
        failed: 0,
        approved: 0,
      });
      const result = JSON.parse(
        readFileSync(join(out, 'candidates', id + '.json'), 'utf8'),
      );
      for (const level of ['studio', 'board']) {
        const { table, sectionIssues, removals } = result.levels[level];
        expect(sectionIssues).toEqual([]);
        const head = table.sectionCuts.find(
          (c: { section: string }) => c.section === 'head',
        );
        for (const [side, sign] of [
          ['left', -1],
          ['right', 1],
        ] as const) {
          const flank = table.sectionCuts.find(
            (c: { section: string }) => c.section === side + '-torso',
          );
          const seat = table.hardpoints.find(
            (s: { id: string }) => s.id === side[0] + 't-front',
          );
          const root = removals.find(
            (r: { location: string }) => r.location === seat.location,
          );
          const [x, y, z] = applyFrame(seat.anchor.rest, [0, HEEL_INSET, 0]);
          expect(
            Math.hypot(
              x - root.center[0],
              y - root.center[1],
              z - root.center[2],
            ),
          ).toBeLessThan(0.1);
          expect(seat.barrelFit).toBeDefined();
          expect(sign * flank.plane.point[0]).toBeGreaterThanOrEqual(
            sign * (sign < 0 ? head.bounds.lo : head.bounds.hi)[0],
          );
          expect(sign * (x - flank.plane.point[0])).toBeGreaterThan(
            root.width / 4,
          );
        }
      }
    },
    120000,
  );
  itWithModels(
    'keeps all four Hellstar guns on their original sockets outside the cockpit at both levels',
    async () => {
      const out = join(tmp, 'wide-shoulders');
      const id = 'hellstar-2';
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', id]),
      );
      expect(report.failed).toBe(0);
      const result = JSON.parse(
        readFileSync(join(out, 'candidates', id + '.json'), 'utf8'),
      );
      for (const level of ['studio', 'board']) {
        const { table, registrationIssues, sectionIssues } =
          result.levels[level];
        const custom = report.rows[0].customAlignment!.filter(
          (m) => m.level === level,
        );
        const { damage, customLoadout } = result.levels[level];
        expect(custom.length).toBeGreaterThan(0);
        expect(custom).toHaveLength(customLoadout.length);
        expect(
          custom
            .filter((m) => m.lost)
            .map((m) => m.instanceId)
            .sort(),
        ).toEqual([...damage.lost].sort());
        expect(
          custom
            .filter((m) => !m.lost)
            .map((m) => m.instanceId)
            .sort(),
        ).toEqual([...damage.surviving].sort());
        expect(result.customAlignment).toEqual(report.rows[0].customAlignment);
        expect(registrationIssues).toEqual([]);
        expect(sectionIssues).toEqual([]);
        for (const id of ['lt-front', 'rt-front', 'la-front', 'ra-front']) {
          const seat = table.hardpoints.find(
            (s: { id: string }) => s.id === id,
          );
          expect(seat.barrelFit).toBeDefined();
          expect(seat.barrelFit.estimated).toBeUndefined();
        }
      }
    },
    120000,
  );
  itWithModels(
    'carries upward Arctic Fox and downward Shadow Cat III bores through both detail levels',
    async () => {
      const out = join(tmp, 'angled-barrels');
      const names = ['arctic-fox-af1', 'shadow-cat-iii-prime'];
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', names.join(',')]),
      );
      expect(report.failed).toBe(0);
      for (const [i, id] of names.entries()) {
        const expected = i
          ? { pitch: -4.693, reach: 10.841 }
          : { pitch: 5.016, reach: 16.599 };
        const candidate = JSON.parse(
          readFileSync(join(out, 'candidates', id + '.json'), 'utf8'),
        );
        for (const level of ['studio', 'board']) {
          const result = candidate.levels[level];
          const { anchor, barrelFit } = result.table.hardpoints.find(
            (s: { id: string }) => s.id === 'la-front',
          );
          expect(
            (Math.asin(anchor.rest.forward[2]) * 180) / Math.PI,
          ).toBeCloseTo(expected.pitch, 1);
          expect(
            (barrelFit.front - HEEL_INSET) * anchor.rest.scale,
          ).toBeCloseTo(expected.reach, 1);
          expect(result.registrationIssues).not.toContain(
            'seat-collar:Left Arm:front@0',
          );
          expect(
            report.rows[i].alignment?.some(
              (m) =>
                m.seat === 'la-front' &&
                m.pitch !== null &&
                Math.abs(m.pitch - expected.pitch) < 0.05,
            ),
          ).toBe(true);
        }
      }
    },
    120000,
  );
  it('requires a destination and refuses unknown, empty or duplicate selections and flags', async () => {
    expect(() => parseGalleryArgs([])).toThrow(/out/);
    expect(() => parseGalleryArgs(['--out', tmp, '--publish'])).toThrow(
      /publish/,
    );
    expect(() =>
      parseGalleryArgs([
        '--out',
        tmp,
        '--bodies',
        'missing',
        '--bodies=' + selection,
      ]),
    ).toThrow(/bodies/);
    expect(() => parseGalleryArgs(['--out', tmp, '--out=' + tmp])).toThrow(
      /out/,
    );
    for (const s of ['', selection + ',', selection + ',' + selection]) {
      expect(() => parseGalleryArgs(['--out', tmp, '--bodies', s])).toThrow(
        /bodies/,
      );
    }
    const out = join(tmp, 'unused');
    await expect(
      runGallery(parseGalleryArgs(['--out', out, '--bodies', 'missing-body'])),
    ).rejects.toThrow(/missing-body/);
    expect(existsSync(out)).toBe(false);
  });
  it('will not write over previous evidence or write reports into installed asset folders', async () => {
    const before = join(tmp, 'important.txt');
    writeFileSync(before, 'original');
    for (const out of [tmp, join('public', 'miniatures', 'candidates-test')]) {
      await expect(
        runGallery(parseGalleryArgs(['--out', out, '--bodies', selection])),
      ).rejects.toThrow(/empty|public/);
    }
    expect(readFileSync(before, 'utf8')).toBe('original');
  });
  it('counts clean weapon placements only after both detail checks, with complete weapon information', () => {
    const roster = {
      loadout: [
        {
          instanceId: 'gun',
          equipmentId: 'medium-laser',
          name: 'Medium Laser',
        },
      ],
      warnings: ['jet:Left Torso x1'],
      unresolved: [],
    };
    expect(placementClear({ ...roster, loadout: [] }, [], [])).toBe(false);
    expect(placementClear({ ...roster, loadout: [] }, [], [], true)).toBe(true);
    expect(
      placementClear({ ...roster, warnings: ['category-style:gun'] }, [], []),
    ).toBe(false);
    expect(placementClear(roster, [], [])).toBe(true);
    expect(placementClear(roster, ['blocked:lt-front'], [])).toBe(false);
    expect(placementClear(roster, [], ['collision:lt-front/ct-front'])).toBe(
      false,
    );
    expect(
      placementClear({ ...roster, unresolved: ['unknown-weapon'] }, [], []),
    ).toBe(false);
    expect(
      placementClear({ ...roster, warnings: ['missing-style:sword'] }, [], []),
    ).toBe(false);
  });
  it('binds attachments and the maker-design match to the selected source', () => {
    const source = {
      id: 'real',
      original: 'part.stl',
      sha256: 'abc',
      attachment: { original: 'mate.stl', sha256: 'def' },
      designId: 'example',
    };
    const asset = {
      id: 'real',
      original: source.original,
      source: 'listing',
      sourceHash: 'abc',
      attachment: source.attachment,
      designId: 'example',
    };
    expect(() => inspectPrint(asset, source, 'listing')).not.toThrow();
    expect(() =>
      inspectPrint({ ...asset, sourceHash: 'bad' }, source, 'listing'),
    ).toThrow(/real/);
    expect(() =>
      inspectPrint({ ...asset, attachment: undefined }, source, 'listing'),
    ).toThrow(/real/);
    expect(() =>
      inspectPrint({ ...asset, designId: 'other' }, source, 'listing'),
    ).toThrow(/real/);
  });
  itWithModels(
    'reconstructs both Antlion meshes and its full roster, then verifies the same evidence without writing',
    async () => {
      const out = join(tmp, 'antlion');
      const args = ['--out', out, '--bodies', selection];
      const report = await runGallery(parseGalleryArgs(args));
      expect(report).toMatchObject({
        bodies: 1,
        variants: 1,
        failed: 0,
        approved: 0,
      });
      const file = join(out, 'candidates', selection + '.json');
      const candidate = JSON.parse(readFileSync(file, 'utf8'));
      expect(candidate.approved).toBe(false);
      expect(candidate.stockId).toBe(selection);
      expect(report.rows[0].variantIds).toEqual([selection]);
      expect(report.rows[0].checks?.paired).toBe(candidate.selection.paired);
      expect(report.rows[0].checks?.requested).toBe(
        candidate.selection.requested,
      );
      expect(candidate.details.length).toBeGreaterThanOrEqual(11);
      expect(
        candidate.variants.map((item: { stockId: string }) => item.stockId),
      ).toEqual([selection]);
      for (const level of ['board', 'studio']) {
        const measured = candidate.levels[level];
        expect(measured.input.sha256).toMatch(/^[0-9a-f]{64}$/);
        expect(measured.surfaceHash).toMatch(/^[0-9a-f]{64}$/);
        expect(
          measured.table.hardpoints.map((s: { id: string }) => s.id),
        ).toEqual(
          expect.arrayContaining([
            'hd-front',
            'lt-rear',
            'frl-front',
            'rrl-front',
          ]),
        );
        expect(measured.table.sectionCuts.length).toBeGreaterThan(8);
        expect(measured.damage.lost).toContain('probe-Left Torso-front');
        expect(measured.damage.surviving).toContain('probe-Right Torso-front');
        expect(candidate.variants[0][level]).toEqual(expect.any(Array));
      }
      expect(readFileSync(join(out, 'review.html'), 'utf8')).toContain(
        selection,
      );
      expect(existsSync(join(out, 'sheets'))).toBe(false);
      const check = parseGalleryArgs([...args, '--check']);
      expect(await runGallery(check)).toEqual(report);
    },
    90000,
  );
  itWithModels(
    'refits the two Catapult II launchers to their original openings and the paired torso guns behind the nose',
    async () => {
      const out = join(tmp, 'pods');
      const reference = 'catapult-ii-cplt-l7';
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', reference]),
      );
      const result = JSON.parse(
        readFileSync(join(out, 'candidates', reference + '.json'), 'utf8'),
      );
      await expectListedGaps(result);
      const gaps = listedVariants(result).length;
      expect(report).toMatchObject({
        bodies: 1,
        variants: 2,
        clear: 2 - gaps,
        failed: 0,
        geometry: gaps ? 0 : 1,
        approved: 0,
      });
      for (const level of ['studio', 'board']) {
        const { table, removals, registrationIssues, customLoadout } =
          result.levels[level];
        expect(registrationIssues).toEqual([]);
        expect(
          customLoadout.filter((m: { name: string }) => m.name === 'LRM 20'),
        ).toHaveLength(2);
        expect(removals).toHaveLength(4);
        for (const root of removals) {
          const seat = table.hardpoints.find(
            (h: { location: string; facing: string }) =>
              h.location === root.location && h.facing === 'front',
          );
          const { origin, scale } = seat.anchor.rest;
          expect(
            Math.hypot(origin[0] - root.center[0], origin[2] - root.center[2]),
          ).toBeLessThan(0.5);
          if (root.openings) {
            expect(root.face.wells).toHaveLength(9);
            expect(seat.podFace.profile.wells).toHaveLength(9);
            // The L7L's staggered rims are short diagonal segments. The
            // long sides of the complete rack run almost horizontally.
            expect(seat.podFace.width * scale).toBeCloseTo(7.54, 1);
            expect(seat.podFace.height * scale).toBeCloseTo(2.97, 1);
            // The original MML occupies a narrow strip. The 20-tube swap
            // has a larger flat backing within the same angled housing.
            expect(seat.podFace.profile.bayHeight * scale).toBeGreaterThan(5.7);
            expect(seat.podFace.profile.bayHeight).toBeLessThanOrEqual(
              seat.podFace.width,
            );
            expect(Math.abs(seat.anchor.rest.up[0])).toBeLessThan(0.04);
            expect(
              (Math.asin(seat.anchor.rest.forward[2]) * 180) / Math.PI,
            ).toBeCloseTo(9.93, 1);
            expect(seat.anchor.rest.forward[0]).toBeLessThan(-0.05);
          }
        }
      }
    },
    90000,
  );
  itWithModels(
    'uses the Gauntlet’s inclined seven-port housings for both the stock plate and a twenty-tube swap',
    async () => {
      const out = join(tmp, 'slanted');
      const reference = 'gauntlet-gtl-1o';
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', reference]),
      );
      expect(report).toMatchObject({ bodies: 1, failed: 0, approved: 0 });
      const candidate = JSON.parse(
        readFileSync(join(out, 'candidates', reference + '.json'), 'utf8'),
      );
      for (const level of ['studio', 'board']) {
        const { table, registrationIssues, customLoadout, customIssues } =
          candidate.levels[level];
        const guns = table.hardpoints.filter(
          (h: { barrelFit?: unknown }) => h.barrelFit,
        );
        expect(guns).toHaveLength(2);
        for (const { anchor, barrelFit } of guns) {
          expect(barrelFit.estimated).toBeUndefined();
          expect(
            (barrelFit.front - HEEL_INSET) * anchor.rest.scale,
          ).toBeCloseTo(6.1, 1);
          expect(barrelFit.width * anchor.rest.scale).toBeCloseTo(1.33, 1);
        }
        const plates = table.hardpoints.filter(
          (h: { podFace?: unknown }) => h.podFace,
        );
        expect(plates).toHaveLength(2);
        for (const { anchor, podFace } of plates) {
          expect(
            (Math.asin(anchor.rest.forward[2]) * 180) / Math.PI,
          ).toBeCloseTo(10, 1);
          expect((Math.asin(anchor.rest.up[0]) * 180) / Math.PI).toBeCloseTo(
            -Math.sign(anchor.rest.origin[0]) * 25,
            1,
          );
          expect(podFace.profile.outline.length).toBeGreaterThan(4);
          expect(podFace.profile.wells).toHaveLength(7);
          expect(podFace.height * anchor.rest.scale).toBeGreaterThan(8);
        }
        expect(
          customLoadout.filter((m: { name: string }) => m.name === 'LRM 20'),
        ).toHaveLength(2);
        expect(registrationIssues).toEqual([]);
        expect(customIssues).toEqual([]);
      }
      expect(report.rows[0].checks?.registration).toBe(true);
    },
    90000,
  );
  itWithModels(
    'keeps the entire launcher with its owner on a torso rack, arm rack and deep insert',
    async () => {
      const out = join(tmp, 'rack-owners');
      const ids = ['catapult-ii-cplt-l7', 'rakshasa-mdg-1a', 'blackjack-bj2-o'];
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', ids.join(',')]),
      );
      expect(report).toMatchObject({
        bodies: 3,
        variants: 17,
        failed: 0,
        approved: 0,
      });
      for (const id of ids) {
        const candidate = JSON.parse(
          readFileSync(join(out, 'candidates', id + '.json'), 'utf8'),
        );
        for (const level of ['studio', 'board']) {
          const { table, sectionIssues, customIssues, probeIssues } =
            candidate.levels[level];
          const plates = table.hardpoints.filter(
            (h: { podFace?: unknown }) => h.podFace,
          );
          expect(plates).toHaveLength(2);
          expect(sectionIssues).toEqual([]);
          expect(customIssues).toEqual([]);
          expect(probeIssues).toEqual([]);
          for (const { anchor, podFace, section, location } of plates) {
            const side = location.startsWith('Left') ? -1 : 1;
            const shoulder = table.sectionCuts.find(
              (c: { section: string }) =>
                c.section === (side < 0 ? 'left' : 'right') + '-upper-arm',
            );
            const arm = location.endsWith('Arm');
            if (id.startsWith('rakshasa')) {
              expect(
                (Math.asin(anchor.rest.forward[2]) * 180) / Math.PI,
              ).toBeCloseTo(20, 1);
              expect(
                (Math.asin(anchor.rest.up[0]) * 180) / Math.PI,
              ).toBeCloseTo(side * 40, 1);
              expect(podFace.width * anchor.rest.scale).toBeCloseTo(7.13, 1);
              expect(podFace.height * anchor.rest.scale).toBeCloseTo(5.34, 1);
            }
            expect(section.endsWith(arm ? 'upper-arm' : 'torso')).toBe(true);
            const actual = podFace.profile.wells;
            expect(actual).toHaveLength(
              id.startsWith('blackjack') ? 20 : arm ? 9 : 10,
            );
            for (const [u, v] of podFace.profile.outline) {
              const [x, , z] = applyFrame(anchor.rest, [u, podFace.front, v]);
              const onArm =
                side * x > side * shoulder.plane.point[0] &&
                (!shoulder.bounds || z <= shoulder.bounds.hi[2]);
              expect(onArm).toBe(arm);
            }
          }
        }
        expect(candidate.checks.geometry).toBe(
          listedVariants(candidate).length === 0,
        );
        await expectListedGaps(candidate);
      }
    },
    120000,
  );
  itWithModels(
    'keeps the Avalanche guns beside its elevated cockpit on the original two torso collars',
    async () => {
      const out = join(tmp, 'avalanche');
      const reference = 'avalanche-avl-1o';
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', reference]),
      );
      expect(report).toMatchObject({
        bodies: 1,
        variants: 6,
        clear: 6,
        failed: 0,
        geometry: 1,
        approved: 0,
      });
      const result = JSON.parse(
        readFileSync(join(out, 'candidates', reference + '.json'), 'utf8'),
      );
      for (const level of ['studio', 'board']) {
        const { table, removals, registrationIssues } = result.levels[level];
        expect(registrationIssues).toEqual([]);
        expect(removals).toHaveLength(6);
        const laser = table.hardpoints.find(
          (h: ISeatHardpoint) => h.id === 'la-front-2',
        );
        const { barrelFit, anchor } = laser;
        const mouth = applyFrame(anchor.rest, [0, barrelFit.front, 0]);
        const plate = applyFrame(anchor.rest, [0, HEEL_INSET, 0]);
        expect(barrelFit.estimated).toBeUndefined();
        expect(barrelFit.width * anchor.rest.scale).toBeCloseTo(1.26673, 4);
        expect(barrelFit.height * anchor.rest.scale).toBeCloseTo(1.26707, 4);
        expect(mouth[1]).toBeCloseTo(19.06456, 4);
        expect(plate[1]).toBeCloseTo(
          level === 'board' ? 11.49109 : 11.31406,
          4,
        );
        const head = table.sectionCuts.find(
          (c: { section: string }) => c.section === 'head',
        );
        for (const [side, sign] of [
          ['left', -1],
          ['right', 1],
        ] as const) {
          const flank = table.sectionCuts.find(
            (c: { section: string }) => c.section === side + '-torso',
          );
          const point = sign * flank.plane.point[0];
          expect(point).toBeGreaterThanOrEqual(
            sign * (sign < 0 ? head.bounds.lo : head.bounds.hi)[0],
          );
          const seat = table.hardpoints.find(
            (h: { id: string }) => h.id === side[0] + 't-front',
          );
          const root = removals.find(
            (r: { location: string }) => r.location === seat.location,
          );
          const [x, , z] = seat.anchor.rest.origin;
          expect(
            Math.hypot(x - root.center[0], z - root.center[2]),
          ).toBeLessThan(0.5);
        }
      }
    },
    90000,
  );
  itWithModels(
    'moves both independent knee guards with their respective Gùn legs at both levels',
    async () => {
      const out = join(tmp, 'knees');
      const reference = 'ga1n-gn-2o';
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', reference]),
      );
      expect(report).toMatchObject({
        bodies: 1,
        variants: 3,
        clear: 3,
        failed: 0,
        sections: 1,
        approved: 0,
      });
      const candidate = JSON.parse(
        readFileSync(join(out, 'candidates', reference + '.json'), 'utf8'),
      );
      for (const level of ['studio', 'board']) {
        const { repairs, sectionIssues } = candidate.levels[level];
        expect(sectionIssues).toEqual([]);
        expect(
          repairs.map((r: { section: string }) => r.section).sort(),
        ).toEqual(['left-thigh', 'right-thigh']);
        for (const repair of repairs)
          expect(repair.triangles).toBeGreaterThan(0);
      }
    },
    90000,
  );
  itWithModels(
    'fits the Lightning to its original left muzzle and carries the artist fingers with the hand',
    async () => {
      const out = join(tmp, 'lightning');
      const reference = 'lightning-lhn-c5';
      const report = await runGallery(
        parseGalleryArgs(['--out', out, '--bodies', reference]),
      );
      expect(report).toMatchObject({
        bodies: 1,
        variants: 1,
        failed: 0,
        approved: 0,
      });
      const candidate = JSON.parse(
        readFileSync(join(out, 'candidates', reference + '.json'), 'utf8'),
      );
      for (const level of ['studio', 'board']) {
        const { table, removals, registrationIssues, repairs, sectionIssues } =
          candidate.levels[level];
        expect(repairs).toEqual([
          expect.objectContaining({
            section: 'left-hand',
            triangles: expect.any(Number),
          }),
        ]);
        expect(repairs[0].triangles).toBeGreaterThan(0);
        expect(sectionIssues).toEqual([]);
        const gun = table.hardpoints.find(
          (h: { id: string }) => h.id === 'lt-front',
        );
        const root = removals.find(
          (r: { location: string }) => r.location === gun.location,
        );
        const [x, , z] = gun.anchor.rest.origin;
        expect(Math.hypot(x - root.center[0], z - root.center[2])).toBeLessThan(
          root.width / 2,
        );
        expect(registrationIssues).toEqual([]);
      }
      expect(report.rows[0].checks?.registration).toBe(true);
    },
    90000,
  );
});
