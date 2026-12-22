/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import {
  fitVariantSleeveLasers,
  sleeveLaserHardware,
} from '../gallery/variantSleeveLasers';
import { crosses, meshTree } from '../mounts/checks';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const donor = 'clint-clnt-2-3t',
  target = 'clint-clnt-6s';
const pair = ['laser.er.s3', 'laser.er.s3'] as const;
async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ['clint-clnt-1-2r', donor, target]);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of job.body.variantIds)
    rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const result = await prepareBody(job, recipes, directory, false);
  verifyGalleryResult(job, result, false);
  const record: typeof result.record = JSON.parse(
    JSON.stringify(result.record),
  );
  return { job, result, record, print, rosters };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());

function width(mesh: readonly IMiniatureSurface[], lens = false) {
  const { lo, hi } = groupBounds(
    lens ? mesh.filter((s) => s.material === M.Eye) : mesh,
    G.Upper,
  );
  return hi[0] - lo[0];
}

for (const level of LEVELS) {
  itWithModels(
    'fits the CLNT-6S laser pair on the flat receiver without widening either cannon on ' +
      level,
    async () => {
      const { record, print, rosters } = await load();
      const variant = record.variants.find((v) => v.stockId === target)!;
      const { table } = record.levels[level],
        bodySurfaces = print[level].strip.surfaces;
      const arm = table.hardpoints.find((s) => s.location === L.RIGHT_ARM)!;
      const head = table.hardpoints.find((s) => s.location === L.HEAD)!;
      const hardware =
        sleeveLaserHardware(record, variant, level) ?? seatHardware;
      const { weapons, supports } = hardware(arm, pair, level);
      const chin = seatHardware(head, ['laser.er.s1'], level).weapons[0];
      expect(weapons).toHaveLength(2);
      for (const laser of weapons) {
        expect(width(laser, true)).toBeGreaterThan(width(chin, true));
        expect(crosses(meshTree(laser), meshTree(supports))).toBe(true);
      }
      expect(crosses(meshTree(weapons[0]), meshTree(weapons[1]))).toBe(false);
      expect(crosses(meshTree(supports), meshTree(bodySurfaces))).toBe(true);
      expect(width(supports)).toBeGreaterThan(2.9);
      expect(width(supports)).toBeLessThan(3.339);
      expect(record.approved).toBe(false);
      expect(record.checks).toMatchObject({
        paired: 2,
        requested: 3,
        geometry: false,
      });
      expect(
        record.variants.filter((v) => v.sleeveLasers).map((v) => v.stockId),
      ).toEqual([target]);
      const input = {
        assetId: donor,
        bodySurfaces,
        level,
        table,
        loadout: rosters.get(target)!.loadout,
      };
      const fitted = assembleCustomMount(input, hardware);
      expect(surfaceDigest(fitted.surfaces)).toBe(
        variant.sleeveLasers![level].stockHash,
      );
      expect(fitted.placements).toEqual(assembleCustomMount(input).placements);
      for (const root of [
        S.RIGHT_FOREARM,
        S.RIGHT_TORSO,
        S.LEFT_TORSO,
        S.HEAD,
      ]) {
        const omittedSections = sectionSubtree(root, table.configuration);
        const lost = assembleCustomMount(
          { ...input, omittedSections },
          hardware,
        );
        expect(lost.placements).toEqual(
          fitted.placements.filter((p) => !omittedSections.includes(p.section)),
        );
        if (omittedSections.includes(S.RIGHT_FOREARM))
          expect(surfaceDigest(lost.surfaces)).toBe(
            surfaceDigest(
              assembleCustomMount({ ...input, omittedSections }).surfaces,
            ),
          );
      }
      for (const [id, roster] of rosters)
        if (id !== target) {
          expect(
            sleeveLaserHardware(
              record,
              record.variants.find((r) => r.stockId === id)!,
              level,
            ),
          ).toBeUndefined();
          const other = { ...input, loadout: roster.loadout };
          expect(
            surfaceDigest(assembleCustomMount(other, hardware).surfaces),
          ).toBe(surfaceDigest(assembleCustomMount(other).surfaces));
        }
      for (const styles of [
        ['laser.er.s3'],
        ['laser.er.s3', 'laser.er.s2'],
        ['laser.er.s3', 'laser.er.s3', 'laser.er.s3'],
      ] as const) {
        const plain = seatHardware(arm, styles, level);
        const resolved = hardware(arm, styles, level);
        expect(
          surfaceDigest([...resolved.supports, ...resolved.weapons.flat()]),
        ).toBe(surfaceDigest([...plain.supports, ...plain.weapons.flat()]));
      }
    },
    120_000,
  );
}

itWithModels(
  'refuses to discard an independent housing constraint on the original barrel',
  async () => {
    const { record } = await load();
    const { board } = record.levels;
    const table = {
      ...board.table,
      hardpoints: board.table.hardpoints.map((seat) =>
        seat.location === L.RIGHT_ARM
          ? { ...seat, barrelFit: { ...seat.barrelFit!, housingScale: 0.9 } }
          : seat,
      ),
    };
    const variant = record.variants.find((v) => v.stockId === target)!;
    const levels = { ...record.levels, board: { ...board, table } };
    expect(() =>
      sleeveLaserHardware({ ...record, levels }, variant, LEVELS[0]),
    ).toThrow(/sleeve laser/i);
  },
  120_000,
);

itWithModels(
  'rejects a changed Clint carrier, partial or reversed roster and forged sleeve evidence',
  async () => {
    const { job, result, record, print } = await load();
    const v = record.variants.find((r) => r.stockId === target)!;
    expect(v.sleeveLasers).toBeDefined();
    const item = print.stock.find((s) => s.id === target)!;
    const { levels } = record;
    const fit = (source: typeof print, stock: typeof item, rows = levels) =>
      fitVariantSleeveLasers(
        job.body,
        source,
        stock,
        rows,
        print.studio.strip.surfaces,
        print.board.strip.surfaces,
      );
    expect(
      fit({ ...print, asset: { ...print.asset, designId: undefined } }, item),
    ).toBeUndefined();
    expect(fit(print, { ...item, id: donor })).toBeUndefined();
    expect(
      fit(print, {
        ...item,
        status: { ...item.status, weapons: item.status.weapons.slice(1) },
      }),
    ).toBeUndefined();
    const rear = item.status.weapons.map((w) =>
      w.location === L.RIGHT_ARM ? { ...w, isRearMounted: true } : w,
    );
    expect(
      fit(print, { ...item, status: { ...item.status, weapons: rear } }),
    ).toBeUndefined();
    const { board } = levels;
    // Shrink only the original Board forearm face around its bore. Studio
    // and the candidate still have room, so a one-level check would accept it.
    const arm = board.table.hardpoints.find((s) => s.location === L.RIGHT_ARM)!;
    const [x, y] = arm.anchor.rest.origin;
    const narrow = print.board.original.map((s) => {
      const positions = s.positions.slice();
      for (let i = 0; i < positions.length; i += 3)
        if (positions[i + 1] > y) positions[i] = x + (positions[i] - x) * 0.75;
      return { ...s, positions };
    });
    expect(
      fit({ ...print, board: { ...print.board, original: narrow } }, item),
    ).toBeUndefined();
    const { table } = board;
    const moved = {
      ...table,
      hardpoints: table.hardpoints.map((s) =>
        s.location === L.RIGHT_ARM
          ? {
              ...s,
              anchor: {
                ...s.anchor,
                rest: { ...s.anchor.rest, origin: [0, 0, 0] as const },
              },
            }
          : s,
      ),
    };
    expect(
      fit(print, item, { ...levels, board: { ...board, table: moved } }),
    ).toBeUndefined();
    expect(
      fit(print, item, {
        ...levels,
        board: { ...board, surfaceHash: '0'.repeat(64) },
      }),
    ).toBeUndefined();
    const proof = v.sleeveLasers!.board;
    const changed = {
      ...v,
      sleeveLasers: {
        ...v.sleeveLasers!,
        board: { ...proof, hardwareHash: '0'.repeat(64) },
      },
    };
    expect(() => sleeveLaserHardware(record, changed, LEVELS[0])).toThrow(
      /sleeve laser/i,
    );
    const variants = result.record.variants.map((r) =>
      r.stockId === target ? changed : r,
    );
    expect(() =>
      verifyGalleryResult(
        job,
        { ...result, record: { ...result.record, variants } },
        false,
      ),
    ).toThrow(/sleeve laser/i);
  },
  120_000,
);
