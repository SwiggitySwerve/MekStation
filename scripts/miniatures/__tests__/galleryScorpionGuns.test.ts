/**
 * Stock Scorpion roof weapons and the open slots of the four-legged hull.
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
import { inBounds } from '@/components/gameplay/miniatureHierarchy/bodySegmentationClip';
import { reachesCut } from '@/components/gameplay/miniatureHierarchy/boundedClip';
import {
  applyFrame,
  invertFrame,
} from '@/components/gameplay/miniatureHierarchy/frames';
import { legChainsForConfiguration } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial } from '@/components/gameplay/tabletop/mechKitParts';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { MechConfiguration } from '@/types/unit/BattleMechInterfaces';

import { hangingBacks } from '../gallery/gunBacks';
import { measureLevel } from '../gallery/measure';
import { rayHits } from '../gallery/rayHits';
import { createGalleryVerifier } from '../gallery/verify';
import { contactPoints, meshTree } from '../mounts/checks';
import {
  exactGalleryPrint,
  galleryPrintFixture,
} from './galleryPrint.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const id = 'scorpion-scp-1n';
const load = galleryPrintFixture(id, MechConfiguration.QUAD);
const legs = legChainsForConfiguration(MechConfiguration.QUAD);
const sections = [
  [L.HEAD, 1],
  [L.CENTER_TORSO, 2],
  ...legs.map(({ location }) => [location, 2] as const),
  [L.LEFT_TORSO, 12],
  [L.RIGHT_TORSO, 12],
] as const;
const pairs = new Map([
  ['scorpion-scp-1tb', ['ppc.light.s1', 'rt-front-2']],
  ['scorpion-scp-2n', ['missile.mml.s1.r3', 'rt-front']],
]);
const laser = 'Medium Laser';

function row(location: L, names: string[]): IMiniatureMount[] {
  return names.map((name, i) => ({
    instanceId: `${location}-${i}`,
    equipmentId: name,
    name,
    location,
    isRearMounted: false,
  }));
}

async function measure() {
  const { body } = exactGalleryPrint(id).job;
  const { geometry, asset, stockId, stock, studio, board } = await load();
  const loadouts = stock.map((s) => s.roster.loadout);
  const input = { asset, geometry, body, stockId, loadouts, views: false };
  const high = await measureLevel(input, MountLevel.Studio, studio);
  const low = await measureLevel(
    input,
    MountLevel.Board,
    board,
    high.record.table.hardpoints,
  );
  const fixture = (found: typeof high, level: MountLevel) => {
    const { table } = found.record;
    const options = {
      assetId: id,
      table,
      level,
      tonnage: body.tonnage,
      bodySurfaces: [],
    };
    return {
      found,
      stock,
      options,
      verifier: createGalleryVerifier(
        found.surfaces,
        table,
        level,
        body.tonnage,
      ),
    };
  };
  return {
    studio: fixture(high, MountLevel.Studio),
    board: fixture(low, MountLevel.Board),
  };
}
let cached: ReturnType<typeof measure> | undefined;
const measured = () => (cached ??= measure());

for (const level of LEVELS) {
  itWithModels(
    'aims the first four guns of each Scorpion section within five degrees of straight ahead on ' +
      level,
    async () => {
      const { options } = (await measured())[level];
      const angled = new Map<string, number>();
      for (const [location, count] of sections) {
        const first = Math.min(4, count);
        const loads = [Array(first).fill(laser), Array(first).fill('SRM 4')];
        if (count > first) loads.push(Array(count).fill(laser));
        for (const names of loads) {
          const loadout = row(location, names);
          const { placements } = assembleCustomMount(
            { ...options, loadout },
            (seat, styles, at, sizing) => {
              const [x, y] = seat.anchor.rest.forward;
              const yaw = (Math.atan2(x, y) * 180) / Math.PI;
              if (styles.length && Math.abs(yaw) > 5 + 1e-9)
                angled.set(seat.id, yaw);
              return seatHardware(seat, styles, at, sizing);
            },
          );
          expect(placements).toHaveLength(loadout.length);
        }
      }
      expect([...angled]).toEqual([]);
    },
    240_000,
  );

  itWithModels(
    'seats every stock Scorpion gun, including the second Light PPC and MML 3 on ' +
      level,
    async () => {
      const { found, stock, options, verifier } = (await measured())[level];
      expect(stock).toHaveLength(14);
      expect(found.stockIssues).toEqual(stock.map(() => []));
      expect(found.stockBacks).toEqual(stock.map(() => []));
      expect(found.record.registrationIssues).toEqual([]);
      expect(verifier.checkSections()).toEqual([]);
      expect(verifier.checkLoadout(found.record.customLoadout)).toEqual([]);
      let guns = 0;
      for (const { id: variant, roster } of stock) {
        const { placements, leftOff } = assembleCustomMount({
          ...options,
          loadout: roster.loadout,
        });
        expect(leftOff).toEqual([]);
        guns += placements.length;
        const pair = pairs.get(variant);
        if (pair) {
          const [style, original] = pair;
          const seats = placements
            .filter((p) => p.style === style)
            .map((p) => p.hardpointId);
          expect(seats.sort()).toEqual(['rt-03-deck', original]);
        }
      }
      expect(guns).toBe(35);
    },
    240_000,
  );

  itWithModels(
    'puts 35 separate lasers on armor and keeps the chin gun below the window on ' +
      level,
    async () => {
      const { found, options, verifier } = (await measured())[level];
      const hull = meshTree(found.surfaces);
      const eyes = meshTree(
        found.surfaces.filter((s) => s.material === MechPartMaterial.Eye),
      );
      const cuts = options.table.sectionCuts!;
      const full = sections.flatMap(([location, count]) =>
        row(location, Array(count).fill(laser)),
      );
      const { placements, leftOff } = assembleCustomMount(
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
          const reach = sizing.twinReach ?? artistReach(seat, 'laser.s2');
          expect(hi[1] - lo[1]).toBeCloseTo(reach ?? size.length, 3);
          const part = meshTree([...gun, ...hardware.supports]);
          const contacts = contactPoints(part, hull);
          expect([seat.id, contacts.length > 0]).toEqual([seat.id, true]);
          if (seat.location === L.HEAD)
            expect(part.box.max.z).toBeLessThan(eyes.box.min.z);
          const leg = legs.find((l) => l.location === seat.location);
          const onSection = contacts.some(({ x, y, z }) => {
            const p = [x, y, z] as const;
            const touches = (section: (typeof legs)[number]['thigh']) =>
              cuts.some(
                (c) =>
                  c.section === section &&
                  (!c.bounds || inBounds(x, y, z, c.bounds)) &&
                  reachesCut({ lo: p, hi: p }, c.plane),
              );
            // A torso gun resting only on the raised leg floats after hip loss.
            if (!leg) return !legs.some((l) => touches(l.thigh));
            // The thigh cut includes the whole leg, and the shin cut includes the foot.
            return (
              [leg.foot, leg.shin, leg.thigh].find(touches) === seat.section
            );
          });
          expect([seat.id, onSection]).toEqual([seat.id, true]);
          return hardware;
        },
      );
      expect(leftOff).toEqual([]);
      expect(new Set(placements.map((p) => p.hardpointId)).size).toBe(35);
      expect(verifier.checkLoadout(full)).toEqual([]);
      expect(
        hangingBacks(options.table, [full], {
          body: found.surfaces,
          level,
          tonnage: options.tonnage,
        }),
      ).toEqual([[]]);
    },
    240_000,
  );

  itWithModels(
    'keeps the outer launcher tubes clear of the chin and raised legs on ' +
      level,
    async () => {
      const { found, options, verifier } = (await measured())[level];
      const banks = ['SRM 4', 'LRM 15'].map((name) =>
        sections.flatMap(([location, count]) =>
          name === 'LRM 15' && count < 4
            ? []
            : row(location, Array(Math.min(count, 4)).fill(name)),
        ),
      );
      for (const name of ['SRM 6', 'LRM 10'])
        banks.push(legs.flatMap(({ location }) => row(location, [name])));
      for (const loadout of banks) {
        expect(verifier.checkLoadout(loadout)).toEqual([]);
        assembleCustomMount(
          { ...options, loadout },
          (seat, styles, at, sizing) => {
            const hardware = seatHardware(seat, styles, at, sizing);
            // The retained bay has its own wells. For a box rack, sample near
            // all four corners as well as the verifier's central cross.
            if (styles.length && !seat.podFace) {
              const frame = hardware.slotFrames?.[0] ?? {
                ...seat.anchor.rest,
                scale: 1,
              };
              const { lo, hi } = groupBounds(
                transformByFrame(hardware.weapons[0], invertFrame(frame)),
                seat.group,
              );
              for (const x of [0.1, 0.9])
                for (const z of [0.1, 0.9]) {
                  const start = applyFrame(frame, [
                    lo[0] + (hi[0] - lo[0]) * x,
                    hi[1] + 0.01,
                    lo[2] + (hi[2] - lo[2]) * z,
                  ]);
                  expect([
                    seat.id,
                    rayHits(found.surfaces, start, frame.forward),
                  ]).toEqual([seat.id, []]);
                }
            }
            return hardware;
          },
        );
      }
      expect(
        hangingBacks(options.table, banks, {
          body: found.surfaces,
          level,
          tonnage: options.tonnage,
        }),
      ).toEqual(banks.map(() => []));
    },
    240_000,
  );

  itWithModels(
    'clears common Scorpion gun mixes and launcher banks on ' + level,
    async () => {
      const { verifier } = (await measured())[level];
      for (const [location, count] of sections) {
        const check = (names: string[]) =>
          expect([
            location,
            names,
            verifier.checkLoadout(row(location, names)),
          ]).toEqual([location, names, []]);
        const repeat = (names: string[], limit: number) => {
          for (const name of names)
            for (let n = 1; n <= limit; n++) check(Array(n).fill(name));
        };
        repeat(
          [laser, 'Machine Gun', 'SRM 2', 'SRM 4', 'LRM 5'],
          Math.min(count, 4),
        );
        if (count >= 2) {
          repeat(['SRM 6', 'LRM 10', 'Large Laser'], count === 2 ? 1 : 4);
          check([laser, 'SRM 4']);
          check(['SRM 4', laser]);
        }
        if (count !== 12) continue;
        repeat(['PPC', 'LRM 15'], 4);
        repeat(['AC/5'], 3);
        for (const mix of [
          ['LRM 15', 'SRM 6', laser],
          ['LRM 10', 'Large Laser', 'SRM 2', 'LRM 5'],
          ['AC/5', 'PPC', laser],
          ['LRM 15', laser, 'SRM 4', 'LRM 10'],
        ]) {
          check(mix);
          check([...mix].reverse());
        }
        for (let mask = 0; mask < 16; mask++)
          check([0, 1, 2, 3].map((i) => (mask & (1 << i) ? 'SRM 4' : laser)));
      }
    },
    240_000,
  );
}
