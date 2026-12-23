/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  sculpt,
  transformByFrame,
  MountLevel,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import { sculptModule } from '@/components/gameplay/miniatureAssets/weapons';
import {
  IDENTITY_FRAME,
  invertFrame,
  type IFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { wristRadius } from '@/components/gameplay/miniatureHierarchy/hardpointGeometry';
import {
  hardpointTableErrors,
  SectionCutMode,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { pairedArmOptics } from '../gallery/pairedArmOptics';
import { prepareBody } from '../gallery/prepare';
import { fitRaisedArmClearance } from '../gallery/raisedArmClearance';
import { readGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { frontFace } from '../gallery/stripCandidates';
import { stripMesh } from '../gallery/stripMesh';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 30;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const style = 'missile.mrm.s3.r30';
const ids = ['60', '60l', '63', '68', '69', '70', '80'].map(
  (n) => 'urbanmech-um-r' + n,
);

describeWithModels('a short launcher beneath a fixed gun arm', () => {
  let record: Awaited<ReturnType<typeof prepareBody>>['record'];
  let carrier: NonNullable<ReturnType<typeof pairedArmOptics>>;
  beforeAll(async () => {
    const {
      jobs: [job],
      recipes,
      directory,
    } = readGalleryJobs([], ids);
    const rosters = new Map(
      await Promise.all(
        ids.map(
          async (id) => [id, await readGalleryRoster(id, C.BIPED)] as const,
        ),
      ),
    );
    const print = selectGalleryPrint(job, recipes, rosters, directory);
    expect(print.asset.id).toBe('urbanmech-metro-1');
    carrier = pairedArmOptics(print)!;
    record = (await prepareBody(job, recipes, directory, false)).record;
  }, 90000);

  function obstructed(level: MountLevel, frame: IFrame) {
    const body = carrier[level].strip.surfaces;
    const mesh = stripMesh(transformByFrame(body, invertFrame(frame)), G.Upper);
    const floors = sculpt(level, (f) => sculptModule(f, style)).filter((p) =>
      p.id.startsWith('sample/well/'),
    );
    expect(floors).toHaveLength(30);
    return floors.filter(({ center: [x, y, z], size: [w, d, h] }) =>
      [
        [0, 0],
        [w / 4, 0],
        [-w / 4, 0],
        [0, h / 4],
        [0, -h / 4],
      ].some(
        ([dx, dz]) =>
          frontFace(mesh, undefined, x + dx, z + dz, 1).depth > y + d / 2,
      ),
    );
  }

  it('clears each physical well on both meshes with one shared launcher-only drop', () => {
    for (const level of LEVELS) {
      const table = record.levels[level].table;
      expect(hardpointTableErrors(table)).toEqual([]);
      const seat = table.hardpoints.find((s) => s.id === 'ra-front')!;
      const original = { ...seat, weaponLayouts: undefined };
      expect(obstructed(level, seat.anchor.rest).length).toBeGreaterThan(1);
      const fit = seat.barrelFit!;
      const radius = wristRadius(fit.width, fit.height);
      const frame = { ...IDENTITY_FRAME, origin: [0, 0, (-9 * radius) / 16] };
      expect(seat.weaponLayouts).toEqual([{ slots: [{ style, frame }] }]);
      const moved = seatHardware(seat, [style], level, SIZING);
      expect(obstructed(level, moved.slotFrames![0])).toHaveLength(0);
      for (const variant of record.variants) {
        const gun = variant.weapons.find((w) => w.location === seat.location)!;
        if (gun.style === style) continue;
        const digest = (s: typeof seat) =>
          surfaceDigest(seatHardware(s, [gun.style], level, SIZING).weapons[0]);
        expect(digest(seat)).toBe(digest(original));
      }
    }
    expect(record.variants.map((v) => [v.stockId, v.clear])).toEqual(
      ids.map((id) => [id, true]),
    );
    expect(record.checks).toMatchObject({
      registration: true,
      sections: true,
      custom: true,
      removals: false,
      paired: 1,
      requested: 2,
    });
    expect(record.review).toEqual(
      expect.arrayContaining([
        'studio:source-arm-optics:Left Arm:2/1',
        'board:source-arm-optics:Left Arm:2/1',
      ]),
    );
  });

  it('withholds an offset if the board cannot clear the studio position', async () => {
    const level = MountLevel.Board;
    const table = record.levels[level].table;
    const seat = table.hardpoints.find((s) => s.id === 'ra-front')!;
    const raw = { ...seat, weaponLayouts: undefined };
    const fit = seat.barrelFit!;
    // A half-radius drop clears the board bore centers but clips a sleeve.
    const dz = -wristRadius(fit.width, fit.height) / 2;
    const frame = { ...IDENTITY_FRAME, origin: [0, 0, dz] as const };
    const reference = [
      { ...raw, weaponLayouts: [{ slots: [{ style, frame }] }] },
    ] as const;
    const row = await readGalleryRoster('urbanmech-um-r68', C.BIPED);
    const warnings: string[] = [];
    const fitted = fitRaisedArmClearance(
      { ...table, hardpoints: [raw] },
      carrier[level].strip.surfaces,
      level,
      SIZING,
      warnings,
      [row.loadout],
      reference,
    );
    expect(fitted).toEqual([raw]);
    expect(warnings).toEqual(['arm-rack-clearance:ra-front@' + style]);
  });

  it('rejects other modules and incomplete or articulated arm evidence', () => {
    const table = record.levels.studio.table;
    const seat = table.hardpoints.find((s) => s.id === 'ra-front')!;
    const slot = { style, frame: { ...IDENTITY_FRAME, origin: [0, 0, -0.5] } };
    const errors = (patch: object = {}, override: object = {}) =>
      hardpointTableErrors({
        ...table,
        hardpoints: [
          { ...seat, weaponLayouts: [{ slots: [slot] }], ...override },
        ],
        ...patch,
      }).join(' ');
    expect(errors()).toBe('');
    const arm = table.sectionCuts!.find(
      (c) => c.section === S.RIGHT_UPPER_ARM,
    )!;
    for (const patch of [
      { sections: undefined },
      { sections: [] },
      { sections: [S.RIGHT_UPPER_ARM], sectionCuts: [arm] },
      { sections: table.sections.filter((s) => s !== S.RIGHT_SHOULDER) },
      { sections: table.sections.filter((s) => s !== S.RIGHT_TORSO) },
      { sections: [...table.sections, S.RIGHT_FOREARM] },
      { sections: [...table.sections, S.RIGHT_HAND] },
      { joints: undefined },
      { joints: [null] },
      { sectionCuts: undefined },
      { sectionCuts: [null] },
      { sectionCuts: [arm, arm] },
      { sectionCuts: [{ ...arm, plane: null }] },
      {
        sectionCuts: [{ ...arm, plane: { ...arm.plane, normal: [-1, 0, 0] } }],
      },
      {
        sectionCuts: [{ ...arm, bounds: { lo: [0, 0, 0], hi: [20, 20, 48] } }],
      },
      { sectionCuts: [{ ...arm, mode: SectionCutMode.CLIP_AND_CAP }] },
      { configuration: C.TRIPOD },
    ])
      expect(errors(patch)).toContain('weaponLayouts');
    for (const override of [
      { barrelFit: { ...seat.barrelFit, estimated: true } },
      { weaponLayouts: [{ slots: [{ ...slot, style: 'laser.s1' }] }] },
      {
        weaponLayouts: [
          {
            slots: [{ ...slot, frame: { ...slot.frame, origin: [0, 0, -2] } }],
          },
        ],
      },
      { weaponLayouts: [null] },
      { weaponLayouts: [{ slots: [null] }] },
    ])
      expect(errors({}, override)).toContain('weaponLayouts');
  });
});
