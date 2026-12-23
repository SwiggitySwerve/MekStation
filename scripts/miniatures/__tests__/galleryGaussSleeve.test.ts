/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { MountLevel } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  omittedSectionsForLocations,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { matchesBarrel } from '../gallery/barrels';
import { readGalleryJobs } from '../gallery/inputs';
import { measureLevel } from '../gallery/measure';
import { pairPrint } from '../gallery/pairedPrint';
import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { stripGalleryWeapons } from '../gallery/strip';
import { StripEdits, stripMesh } from '../gallery/stripMesh';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 80;

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

async function pick() {
  const id = 'hatamoto-suna-htm-30s';
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([id]);
  const source = await readGalleryRoster(id, C.BIPED);
  const print = selectGalleryPrint(
    job,
    recipes,
    new Map([[id, source]]),
    directory,
  );
  return { print, source, job };
}
let selected: ReturnType<typeof pick> | undefined;
const assembly = () => (selected ??= pick());

itWithModels(
  'takes the Suna barrel, lower rail and back plate together while keeping the armored forearm',
  async () => {
    const { print, source, job } = await assembly();
    expect(print.score).toMatchObject({
      identified: true,
      requested: 4,
      paired: 3,
    });
    const { asset, geometry, stockId } = print;
    for (const level of [MountLevel.Studio, MountLevel.Board] as const) {
      const data = print[level];
      const { strip, paired } = data;
      const gun = paired.find((r) => r.location === L.LEFT_ARM)!;
      expect(gun).toMatchObject({
        kind: 'shell',
        sleeveWells: 1,
        stockPiece: { style: 'gauss.s2' },
        capTriangles: 0,
      });
      expect(gun.axis!.frame.origin[1]).toBeCloseTo(28.1, 1);
      expect(gun.axis!.frame.forward[0]).toBeCloseTo(-0.087, 2);
      expect(gun.axis!.reach).toBeCloseTo(9.585, 2);
      expect(gun.axis!.width).toBeCloseTo(1.99, 2);
      const piece = gun.stockPiece;
      expect(piece && 'shells' in piece && piece.shells).toHaveLength(3);
      const bare = stripMesh(strip.surfaces, G.Upper);
      const forearm = bare.shells.filter((s) => s.hi[0] < -8 && s.hi[1] > 16);
      expect(forearm).toHaveLength(2);
      expect(forearm.every((s) => s.hi[1] < 19.1)).toBe(true);
      expect(strip.warnings).toEqual(['strip-unresolved:Head:front:0/1']);
      expect(paired.filter((r) => r.openings === 20)).toHaveLength(2);
      if (level === MountLevel.Studio) continue;
      const input = {
        asset,
        body: job.body,
        geometry,
        stockId,
        loadouts: [source.loadout],
        views: false,
      };
      const { record, stockIssues, artistStock } = await measureLevel(
        input,
        level,
        data,
      );
      expect(stockIssues).toEqual([[]]);
      const arm = record.table.hardpoints.find((s) => s.id === 'la-front')!;
      expect(arm.section).toBe(S.LEFT_FOREARM);
      expect(matchesBarrel(arm, gun.axis!)).toBe(true);
      expect(
        artistStock?.pieces.find((p) => p.style === 'gauss.s2')?.section,
      ).toBe(S.LEFT_FOREARM);
      const base = {
        tonnage: TONNAGE,
        assetId: asset.id,
        level,
        bodySurfaces: strip.surfaces,
        table: record.table,
      };
      const empty = assembleCustomMount(
        {
          ...base,
          loadout: source.loadout.filter((m) => m.location !== L.LEFT_ARM),
        },
        artistStock!.hardware,
      );
      expect(empty.placements.some((p) => p.hardpointId === arm.id)).toBe(
        false,
      );
      for (const loss of [L.LEFT_ARM, L.LEFT_TORSO, L.RIGHT_TORSO]) {
        const omittedSections = omittedSectionsForLocations([loss], C.BIPED);
        const damaged = assembleCustomMount(
          { ...base, loadout: source.loadout, omittedSections },
          artistStock!.hardware,
        );
        expect(damaged.placements).toEqual(
          record.stockPlacements.filter(
            (p) => !omittedSections.includes(p.section),
          ),
        );
      }
    }
  },
  90000,
);

itWithModels(
  'withholds the paired Gauss fit when the board tip shifts or the linked rail is missing',
  async () => {
    const { print, source } = await assembly();
    const { studio, board, geometry } = print;
    expect(print.score.paired).toBe(3);
    const shift = (limit: number) =>
      board.original.map((s) => ({
        ...s,
        positions: s.positions.map((v, i) =>
          s.group === G.Upper &&
          i % 3 === 0 &&
          v < -10 &&
          s.positions[i + 1] > limit
            ? v - 0.8
            : v,
        ),
      }));
    const status = rosterStatus(source, false);
    const mesh = stripMesh(board.original, G.Upper);
    const rail = mesh.shells.filter(
      (s) => s.hi[0] < -10 && s.hi[1] > 25 && s.hi[1] < 27,
    );
    expect(rail).toHaveLength(1);
    const missing = new StripEdits(mesh);
    expect(missing.remove(rail[0].triangles)).toBe(true);
    for (const low of [shift(27), missing.apply(board.original)]) {
      // Without the rail the ordinary pass can independently strip a
      // plain tube on board. Preserve that raw observation, unpaired.
      const raw = stripGalleryWeapons(low, geometry, source.loadout);
      const fit = pairPrint({
        studio: studio.original,
        board: low,
        geometry,
        identified: true,
        roster: source,
        status,
        variants: [status.weapons],
      });
      expect(fit.studio.strip.warnings).toContain(
        'strip-unresolved:Left Arm:front:0/1',
      );
      expect(
        fit.board.strip.removals.filter((r) => r.location === L.LEFT_ARM),
      ).toEqual(raw.removals.filter((r) => r.location === L.LEFT_ARM));
      for (const data of [fit.studio, fit.board]) {
        expect(
          data.strip.removals.some((r) => r.stockPiece?.style === 'gauss.s2'),
        ).toBe(false);
        expect(data.paired.filter((r) => r.openings === 20)).toHaveLength(2);
        expect(data.paired.some((r) => r.location === L.LEFT_ARM)).toBe(false);
      }
    }
  },
  90000,
);
