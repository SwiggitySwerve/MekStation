/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { ModuleStyle } from '@/components/gameplay/miniatureAssets/weapons';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import {
  groupBounds,
  surfaceDigest,
} from '@/components/gameplay/miniatureAssets/surfaces';
import {
  LEVELS,
  transformByFrame,
} from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  invertFrame,
  rotation,
} from '@/components/gameplay/miniatureHierarchy/frames';
import {
  sectionSubtree,
  SectionId as S,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechLocation as L } from '@/types/construction/CriticalSlotAllocation';
import { isArmLocation } from '@/types/construction/mechConfigHelpers';
import { MechConfiguration as C } from '@/types/unit/BattleMechInterfaces';

import { readGalleryJobs } from '../gallery/inputs';
import { prepareBody } from '../gallery/prepare';
import { verifyGalleryResult } from '../gallery/results';
import { readGalleryRoster, type IGalleryRoster } from '../gallery/rosters';
import { selectGalleryPrint } from '../gallery/selection';
import { forearmPodTable } from '../gallery/variantForearmPods';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 75;
const SIZING = { tonnage: TONNAGE };

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

const ids = [
  'orion-on1-k',
  'orion-on1-kb',
  'orion-on1-m',
  'orion-on1-ma',
  'orion-on1-v',
  'orion-on1-va',
];
// The arm launchers and the guns that stay in the measured wrist bores.
const arms: Record<
  string,
  readonly (readonly [L, ModuleStyle, ModuleStyle])[]
> = {
  'orion-on1-m': [[L.LEFT_ARM, 'missile.lrm.s3.r20', 'laser.s2']],
  'orion-on1-ma': [[L.LEFT_ARM, 'missile.lrm.s3.r20', 'pulse.s2']],
  'orion-on1-v': [
    [L.LEFT_ARM, 'missile.srm.s1.r4', 'laser.s2'],
    [L.RIGHT_ARM, 'missile.srm.s1.r4', 'laser.s2'],
  ],
  'orion-on1-va': [
    [L.LEFT_ARM, 'missile.srm.s1.r4', 'laser.s2'],
    [L.RIGHT_ARM, 'missile.srm.s1.r4', 'laser.s2'],
  ],
};
// Native module faces from sculptModule (width x height).
const lrm15Face = 3.986 * 3.365;

async function read() {
  const {
    jobs: [job],
    recipes,
    directory,
  } = readGalleryJobs([], ids);
  const rosters = new Map<string, IGalleryRoster>();
  for (const id of ids) rosters.set(id, await readGalleryRoster(id, C.BIPED));
  const print = selectGalleryPrint(job, recipes, rosters, directory);
  const result = await prepareBody(job, recipes, directory, false);
  verifyGalleryResult(job, result, false);
  return { job, rosters, print, result };
}
let cached: ReturnType<typeof read> | undefined;
const load = () => (cached ??= read());

for (const level of LEVELS) {
  itWithModels(
    'mounts each Orion arm launcher in an outboard forearm pod sized like the printed torso rack of its kind on ' +
      level,
    async () => {
      const { print, job, result, rosters } = await load();
      const { record } = result;
      expect(record.approved).toBe(false);
      expect(
        record.variants.filter((v) => v.forearmPods).map((v) => v.stockId),
      ).toEqual(Object.keys(arms));
      const source = record.levels[level].table;
      // K and KB keep the measured table object itself.
      for (const v of record.variants)
        if (!arms[v.stockId])
          expect(forearmPodTable(record, v, level)).toBe(source);
      const torso = source.hardpoints.find(
        (s) =>
          s.location === L.LEFT_TORSO &&
          s.podFace?.profile?.wells?.length === 15,
      )!;
      const torsoFace =
        torso.podFace!.width *
        torso.podFace!.height *
        torso.anchor.rest.scale ** 2;
      // The artist's printed torso SRM-4, in model units.
      const srm = source.hardpoints.find(
        (s) =>
          s.location === L.LEFT_TORSO &&
          s.podFace?.profile?.wells?.length === 4,
      )!;
      const srmWidth = srm.podFace!.width * srm.anchor.rest.scale;
      const srmHeight = srm.podFace!.height * srm.anchor.rest.scale;
      for (const [stockId, launchers] of Object.entries(arms)) {
        const variant = record.variants.find((v) => v.stockId === stockId)!;
        const proof = variant.forearmPods![level];
        const table = forearmPodTable(record, variant, level);
        expect(table.sectionCuts).toBe(source.sectionCuts);
        // Every printed seat is unchanged; only the pods are new.
        expect(table.hardpoints.slice(0, source.hardpoints.length)).toEqual(
          source.hardpoints,
        );
        const pods = table.hardpoints.slice(source.hardpoints.length);
        expect(pods).toEqual(proof.seats);
        expect(pods.map((s) => s.location)).toEqual(launchers.map(([l]) => l));
        const loadout = rosters.get(stockId)!.loadout;
        const input = {
          tonnage: TONNAGE,
          assetId: record.modelId,
          level,
          bodySurfaces: print[level].strip.surfaces,
          table,
          loadout,
        };
        const assembled = assembleCustomMount(input);
        // The Orion body is refined after stripping, so the proof hashes
        // belong to the measured carrier rather than to this strip.
        expect(proof.carrierHash).toBe(record.levels[level].surfaceHash);
        expect(proof.stockHash).not.toBe(proof.carrierHash);
        expect(surfaceDigest(assembled.surfaces)).not.toBe(
          surfaceDigest(
            assembleCustomMount({ ...input, table: source }).surfaces,
          ),
        );
        expect(assembled.placements.map((p) => p.instanceId)).toEqual(
          variant.weapons.map((w) => w.instanceId),
        );
        for (const [location, rack, gun] of launchers) {
          const pod = pods.find((s) => s.location === location)!;
          const wrist = source.hardpoints.find(
            (s) => s.location === location && s.barrelFit,
          )!;
          expect(pod.section).toBe(wrist.section);
          expect(pod.anchor.rest.forward).toEqual(wrist.anchor.rest.forward);
          const here = assembled.placements.filter(
            (p) =>
              table.hardpoints.find((s) => s.id === p.hardpointId)?.location ===
              location,
          );
          // The launcher takes the pod; the gun stays alone in the bore.
          expect(here.map((p) => [p.style, p.hardpointId])).toEqual(
            expect.arrayContaining([
              [rack, pod.id],
              [gun, wrist.id],
            ]),
          );
          expect(here).toHaveLength(2);
          const mesh = seatHardware(pod, [rack], level, SIZING).weapons[0];
          const frame = { ...wrist.anchor.rest, scale: 1 };
          const { lo, hi } = groupBounds(
            transformByFrame(mesh, invertFrame(frame)),
            pod.group,
          );
          const outboard = Math.sign(wrist.anchor.rest.origin[0]);
          const [near, far] =
            outboard * rotation(frame)[0][0] > 0
              ? [lo[0], hi[0]]
              : [-hi[0], -lo[0]];
          // Like weapons size alike. An LRM rack takes the printed torso
          // LRM-15's tube scale, so the LRM-20 face is the larger; an SRM
          // rack takes the printed torso SRM-4's, so its face matches it
          // (within 5%: the board module is a little smaller).
          if (rack === 'missile.lrm.s3.r20') {
            expect(pod.anchor.rest.scale ** 2 * lrm15Face).toBeCloseTo(
              torsoFace,
              1,
            );
            expect((hi[2] - lo[2]) * (far - near)).toBeGreaterThan(torsoFace);
          } else {
            expect(Math.abs(far - near - srmWidth)).toBeLessThan(
              0.05 * srmWidth,
            );
            expect(Math.abs(hi[2] - lo[2] - srmHeight)).toBeLessThan(
              0.05 * srmHeight,
            );
          }
          // Outboard of the forearm skin, centred on the bore height, with
          // the muzzles level with the wrist collar.
          expect(near).toBeGreaterThan(2);
          expect(near).toBeLessThan(3.4);
          expect(Math.abs(hi[2] + lo[2])).toBeLessThan(0.5);
          // The board module is a little shorter than the studio one.
          expect(
            Math.abs(
              hi[1] - (wrist.collarFront ?? 0) * wrist.anchor.rest.scale,
            ),
          ).toBeLessThan(0.1);
        }
        for (const section of [
          S.LEFT_FOREARM,
          S.RIGHT_FOREARM,
          S.LEFT_UPPER_ARM,
          S.LEFT_TORSO,
        ]) {
          const omittedSections = sectionSubtree(section, record.configuration);
          const damaged = assembleCustomMount({ ...input, omittedSections });
          expect(damaged.placements).toEqual(
            assembled.placements.filter(
              (p) => !omittedSections.includes(p.section),
            ),
          );
          for (const pod of pods)
            expect(
              damaged.placements.some((p) => p.hardpointId === pod.id),
            ).toBe(!omittedSections.includes(pod.section));
        }
        const moved = {
          ...proof,
          seats: proof.seats.map((s) => ({
            ...s,
            anchor: {
              ...s.anchor,
              rest: { ...s.anchor.rest, scale: s.anchor.rest.scale * 0.8 },
            },
          })),
        };
        const variants = record.variants.map((v) =>
          v === variant
            ? { ...v, forearmPods: { ...variant.forearmPods!, [level]: moved } }
            : v,
        );
        expect(() =>
          verifyGalleryResult(
            job,
            { ...result, record: { ...record, variants } },
            false,
          ),
        ).toThrow(/forearm pod/);
      }
      expect(
        source.hardpoints.filter((s) => isArmLocation(s.location)),
      ).toHaveLength(2);
    },
    240_000,
  );
}
