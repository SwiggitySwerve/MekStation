/**
 * The jumping Ostscout has one rigid mesh, including its exhaust plume.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureMount } from '@/components/gameplay/miniatureWorkshop/loadout/types';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  MountLevel,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  artistReach,
  gunExtents,
} from '@/components/gameplay/miniatureAssets/weaponSize';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  sectionSubtree,
  SectionId,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';

import { measureLevel } from '../gallery/measure';
import { createGalleryVerifier } from '../gallery/verify';
import { contactPoints, crosses, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const reference = 'ostscout-ott-7j';
const load = galleryPrintFixture(reference);
const arms = ['la-front=laser.er.s2', 'ra-front=laser.er.s2'];
const stockGuns = {
  '10cs': arms,
  '11j': ['lt-front=ppc.light.s1', 'rt-front=ppc.light.s1'],
  '12r': ['ct-front=laser.er.s3'],
  '7j': ['ct-front=laser.s2'],
  '7jb': ['ct-front=laser.s2'],
  '7k': [], // TAG only
  '8j': ['ct-front=pulse.x-pulse.s2'],
  '9cs': ['ct-front=laser.er.s1', ...arms],
  '9s': arms,
};

const sections = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  [L.LEFT_LEG, 2],
  [L.RIGHT_LEG, 2],
  [L.LEFT_ARM, 8],
  [L.RIGHT_ARM, 8],
  [L.LEFT_TORSO, 12],
  [L.RIGHT_TORSO, 12],
] as const;

const laser = 'Medium Laser';
const rack = 'SRM 4';
function row(location: L, names: readonly string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: `${location}-${i}`,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}

async function measure() {
  const { body } = exactGalleryPrint(reference).job;
  const print = await load();
  const { geometry, asset, stockId, stock } = print;
  const loadouts = stock.map((r) => r.roster.loadout);
  const input = { asset, geometry, body, stockId, loadouts, views: false };
  const studio = await measureLevel(input, MountLevel.Studio, print.studio);
  const board = await measureLevel(
    input,
    MountLevel.Board,
    print.board,
    studio.record.table.hardpoints,
  );
  const result = (found: typeof studio, level: MountLevel) => {
    const options = {
      assetId: asset.id,
      level,
      table: found.record.table,
      bodySurfaces: [],
      tonnage: body.tonnage,
    };
    return {
      found,
      stock,
      options,
      verifier: createGalleryVerifier(
        found.surfaces,
        options.table,
        level,
        body.tonnage,
      ),
    };
  };
  return {
    studio: result(studio, MountLevel.Studio),
    board: result(board, MountLevel.Board),
  };
}
let cached: ReturnType<typeof measure> | undefined;
async function fixture(level: MountLevel) {
  return (await (cached ??= measure()))[level];
}

for (const level of LEVELS) {
  itWithModels(
    'keeps every stock Ostscout gun on its armor on ' + level,
    async () => {
      const { stock, found, options, verifier } = await fixture(level);
      expect(found.stockIssues).toEqual(stock.map(() => []));
      expect(found.stockBacks).toEqual(stock.map(() => []));
      expect(found.record.registrationIssues).toEqual([]);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(found.record.customLoadout)).toEqual([]);
      const barrel = (await load()).studio.paired[0].axis!.frame;
      const center = options.table.hardpoints.find((s) => s.id === 'ct-front')!;
      const frame = center.anchor.rest;
      // The heel is deeper, but both levels still end at the printed tip.
      const tip = applyFrame(frame, [0, center.barrelFit!.front, 0]);
      expect(frame.forward).toEqual(barrel.forward);
      tip.forEach((v, i) => expect(v).toBeCloseTo(barrel.origin[i], 5));
      const fitted = stock.map(({ id, roster }) => {
        const { placements, leftOff } = assembleCustomMount({
          ...options,
          loadout: roster.loadout,
        });
        expect(leftOff).toEqual([]);
        return [
          id.replace('ostscout-ott-', ''),
          placements.map((p) => p.hardpointId + '=' + p.style).sort(),
        ];
      });
      expect(Object.fromEntries(fitted)).toEqual(stockGuns);
    },
    240_000,
  );

  itWithModels(
    'fills all 47 forward places on armor at light-mech size on ' + level,
    async () => {
      const { found, options, verifier } = await fixture(level);
      const full: IMiniatureMount[] = [];
      for (const [location, count] of sections) {
        const guns = row(location, Array(count).fill(laser));
        for (let n = 1; n <= count; n++)
          expect([
            location,
            n,
            verifier.checkLoadout(guns.slice(0, n)),
          ]).toEqual([location, n, []]);
        full.push(...guns);
      }
      expect(verifier.checkLoadout(full)).toEqual([]);
      const hull = meshTree(found.surfaces);
      const visor = meshTree(
        found.surfaces.filter((s) => s.material === MechPartMaterial.Eye),
      );
      // The shoulder saddles must still have armor when both arms come off.
      const omitted = [
        SectionId.LEFT_UPPER_ARM,
        SectionId.RIGHT_UPPER_ARM,
      ].flatMap((id) => sectionSubtree(id, options.table.configuration));
      const torso = meshTree(
        segmentBodySurfaces(found.surfaces, omitted, options.table.sectionCuts)
          .surfaces,
      );
      const { placements } = assembleCustomMount(
        { ...options, loadout: full },
        (seat, styles, at, sizing) => {
          const hardware = seatHardware(seat, styles, at, sizing);
          expect(styles).toEqual(['laser.s2']);
          const gun = hardware.weapons[0];
          const frame = { ...seat.anchor.rest, scale: 1 };
          const { lo, hi } = groupBounds(
            transformByFrame(gun, invertFrame(frame)),
            seat.group,
          );
          const size = gunExtents('laser.s2', level, {
            tonnage: options.tonnage,
          });
          expect(hi[0] - lo[0]).toBeCloseTo(size.width, 3);
          expect(hi[2] - lo[2]).toBeCloseTo(size.height, 3);
          // The printed center bore supplies its measured reach to ordinary twins.
          const reach = sizing.twinReach ?? artistReach(seat, 'laser.s2');
          expect(hi[1] - lo[1]).toBeCloseTo(reach ?? size.length, 3);
          const part = meshTree([...gun, ...hardware.supports]);
          const contacts = contactPoints(part, hull);
          if (seat.location === L.HEAD)
            expect(part.box.max.z).toBeLessThan(visor.box.min.z);
          if (
            seat.location === L.LEFT_TORSO ||
            seat.location === L.RIGHT_TORSO
          ) {
            expect([seat.id, crosses(part, torso)]).toEqual([seat.id, true]);
          }
          expect([seat.id, contacts.length > 0]).toEqual([seat.id, true]);
          if (seat.location === L.LEFT_LEG || seat.location === L.RIGHT_LEG) {
            // The bent shins are in front of the plume and above the feet.
            expect(contacts.every((p) => p.y > 3 && p.z > 10)).toBe(true);
          }
          return hardware;
        },
      );
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(47);
    },
    240_000,
  );

  itWithModels(
    'clears ordinary guns, launcher banks and mixed rows on ' + level,
    async () => {
      const { verifier } = await fixture(level);
      const combined: IMiniatureMount[] = [];
      for (const [location, count] of sections) {
        const check = (names: readonly string[]) => {
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
        };
        // Stress geometry independently of legal mass and slot combinations.
        const guns = [laser, 'Machine Gun', 'SRM 2', rack, 'LRM 5'];
        if (count >= 2)
          guns.push('SRM 6', 'LRM 10', 'Large Laser', 'PPC', 'AC/5');
        if (count >= 8) guns.push('LRM 15');
        for (const name of guns)
          for (let n = 1; n <= Math.min(count, 4); n++)
            check(Array(n).fill(name));
        if (count < 8) continue;
        for (const names of [
          ['LRM 15', 'SRM 6', laser],
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['AC/5', 'PPC', laser],
          ['LRM 15', laser, 'SRM 4', 'LRM 10'],
        ]) {
          check(names);
          check([...names].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? rack : laser)));
        combined.push(
          ...row(
            location,
            Array.from({ length: count }, (_, i) => (i < 4 ? rack : laser)),
          ),
        );
      }
      expect(verifier.checkLoadout(combined)).toEqual([]);
      // Large boxes on the reaching elbow must clear the adjacent chest rack.
      const launchers = sections.flatMap(([location, count]) =>
        count >= 8 ? row(location, Array(4).fill('LRM 15')) : [],
      );
      expect(verifier.checkLoadout(launchers)).toEqual([]);
    },
    240_000,
  );
}
