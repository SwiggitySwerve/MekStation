/**
 * The CPLT-C1b and CPLT-C5A have no print of their own. The batch skips the
 * approved Catapult group and the single-print command rejects them, so this
 * replays both stock rosters on the exact prepared C1 bare body and its
 * hardpoint table: seat for each weapon, clearance, and every section loss.
 * @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md
 */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { describeWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { assembleCustomMount } from '@/components/gameplay/miniatureAssets/assembleCustomMount';
import { seatHardware } from '@/components/gameplay/miniatureAssets/seatHardware';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { segmentBodySurfaces } from '@/components/gameplay/miniatureHierarchy/bodySegmentation';
import { PREPARED_HARDPOINTS } from '@/components/gameplay/miniatureHierarchy/preparedHardpointRegistry';
import {
  SectionId as S,
  sectionSubtree,
} from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import { MechPartMaterial as M } from '@/components/gameplay/tabletop/mechKitParts';

import { readGalleryRoster, rosterStatus } from '../gallery/rosters';
import { createGalleryVerifier } from '../gallery/verify';
import { readBodyRecipes } from '../mounts/bodies';
import { crosses, meshTree } from '../mounts/checks';
import { LEVELS } from '../mounts/geometry';
import {
  extractBareBody,
  preparedBodyModels,
} from './preparedBody.test-support';

/** The mech's tonnage sets every gun's size. */
const TONNAGE = 65;
const SIZING = { tonnage: TONNAGE };

jest.mock('three/examples/jsm/loaders/GLTFLoader.js', () => ({
  GLTFLoader: class {},
}));
jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);
jest.setTimeout(300_000);

const BODY = 'catapult-cplt-c1';

/** MegaMek mm-data 50f7efef, data/mekfiles/meks/3039u/Catapult CPLT-C1b.mtf:58-63
 * and 3085u/ONN/Catapult CPLT-C5A.mtf:58-63: two arm LRM 15 and four torso
 * lasers in the C1 positions. */
function expected(id: string, style: string) {
  return [
    [
      'mount:Left Arm:lrm-15:0',
      'left-pod',
      S.LEFT_UPPER_ARM,
      'missile.lrm.s2.r15',
    ],
    [
      'mount:Right Arm:lrm-15:0',
      'right-pod',
      S.RIGHT_UPPER_ARM,
      'missile.lrm.s2.r15',
    ],
    [`mount:Left Torso:${id}:0`, 'left-torso-laser', S.LEFT_TORSO, style],
    [`mount:Right Torso:${id}:0`, 'right-torso-laser', S.RIGHT_TORSO, style],
    [
      `mount:Center Torso:${id}:0`,
      'center-torso-left-laser',
      S.CENTER_TORSO,
      style,
    ],
    [
      `mount:Center Torso:${id}:1`,
      'center-torso-right-laser',
      S.CENTER_TORSO,
      style,
    ],
  ].map(([instanceId, hardpointId, section, s]) => ({
    instanceId,
    hardpointId,
    section,
    style: s,
  }));
}

const VARIANTS = [
  ['catapult-cplt-c1b', expected('medium-laser', 'laser.s2')],
  ['catapult-cplt-c5a', expected('er-medium-laser', 'laser.er.s2')],
] as const;

/** Weapons each loss must take, by instance-ID prefix. The arm pods leave
 * with their side torso as well as with the upper arm. */
const REMOVED: Partial<Record<S, readonly string[]>> = {
  [S.LEFT_TORSO]: ['mount:Left Arm:', 'mount:Left Torso:'],
  [S.RIGHT_TORSO]: ['mount:Right Arm:', 'mount:Right Torso:'],
  [S.LEFT_UPPER_ARM]: ['mount:Left Arm:'],
  [S.RIGHT_UPPER_ARM]: ['mount:Right Arm:'],
};

const triangles = (s: readonly IMiniatureSurface[]) =>
  s.reduce((n, x) => n + x.indices.length / 3, 0);
const isVisor = (s: IMiniatureSurface) =>
  s.material === M.Eye || s.material === M.Glint;

describeWithModels('Catapult C1b and C5A on the prepared C1 body', () => {
  const recipe = readBodyRecipes().find((r) => r.body.id === BODY)!;
  const table = PREPARED_HARDPOINTS.table(BODY)!;
  const declared = [
    ...new Set((table.sectionCuts ?? []).map((c) => c.section)),
  ];
  const bare = {} as Record<(typeof LEVELS)[number], IMiniatureSurface[]>;

  beforeAll(() => {
    const models = preparedBodyModels(BODY);
    for (const level of LEVELS) {
      const { surfaces, glbSha256 } = extractBareBody(recipe, level, models);
      expect(glbSha256).toBe(recipe.body.prepared[level]);
      bare[level] = surfaces;
    }
  });

  it('declares a cut for every section that carries a weapon', () => {
    for (const s of [
      S.LEFT_TORSO,
      S.RIGHT_TORSO,
      S.LEFT_UPPER_ARM,
      S.RIGHT_UPPER_ARM,
      S.HEAD,
    ])
      expect(declared).toContain(s);
  });

  it.each(VARIANTS)(
    '%s seats each stock weapon in its C1 position, clear at both levels',
    async (id, want) => {
      const c1 = await readGalleryRoster(BODY, table.configuration);
      const roster = await readGalleryRoster(id, table.configuration);
      const status = rosterStatus(roster, false);
      expect(status.issues).toBe(0);
      expect(status.weapons).toHaveLength(want.length);
      for (const level of LEVELS) {
        const body = bare[level];
        const input = {
          tonnage: TONNAGE,
          assetId: BODY,
          level,
          bodySurfaces: body,
          table,
        };
        expect(
          createGalleryVerifier(body, table, level, TONNAGE).checkLoadout(
            roster.loadout,
          ),
        ).toEqual([]);
        const fit = assembleCustomMount({ ...input, loadout: roster.loadout });
        const byId = (p: { instanceId: string }) => p.instanceId;
        expect(
          [...fit.placements].sort((a, b) => byId(a).localeCompare(byId(b))),
        ).toEqual([...want].sort((a, b) => byId(a).localeCompare(byId(b))));
        const stock = assembleCustomMount({ ...input, loadout: c1.loadout });
        // The C1b repeats the C1 weapon roster, so on this body it renders
        // exactly as the C1 roster does. The C5A's ER lasers must differ.
        if (id === 'catapult-cplt-c1b')
          expect(surfaceDigest(fit.surfaces)).toBe(
            surfaceDigest(stock.surfaces),
          );
        else
          expect(surfaceDigest(fit.surfaces)).not.toBe(
            surfaceDigest(stock.surfaces),
          );
      }
    },
  );

  it.each(VARIANTS)(
    '%s loses exactly the weapons of each lost section and keeps the rest on the cut body',
    async (id) => {
      const roster = await readGalleryRoster(id, table.configuration);
      const floating: string[] = [];
      for (const level of LEVELS) {
        const body = bare[level];
        const input = {
          tonnage: TONNAGE,
          assetId: BODY,
          level,
          bodySurfaces: body,
          table,
          loadout: roster.loadout,
        };
        const hardware = new Map<string, IMiniatureSurface[]>();
        const fit = assembleCustomMount(input, (seat, styles, l) => {
          const h = seatHardware(seat, styles, l, SIZING);
          hardware.set(seat.id, [...h.supports, ...h.weapons.flat()]);
          return h;
        });
        const seats = new Map(table.hardpoints.map((h) => [h.id, h]));
        const intact = meshTree(body);
        const contact = new Map(
          [...hardware].map(([seat, mesh]) => [
            seat,
            crosses(intact, meshTree(mesh)),
          ]),
        );
        // The pods and side-torso lasers rest on armor; the centre lasers sit
        // inside open housings and are checked by the clearance verifier.
        expect(
          fit.placements.filter((p) => contact.get(p.hardpointId)).length,
        ).toBeGreaterThan(0);
        for (const section of declared) {
          const lost = sectionSubtree(section, table.configuration);
          const kept: string[] = [];
          const damaged = assembleCustomMount(
            { ...input, omittedSections: lost },
            (seat, styles, l) => {
              kept.push(seat.id);
              return seatHardware(seat, styles, l, SIZING);
            },
          );
          const where = `${id} ${level} ${section}`;
          const removed = fit.placements
            .filter(
              (p) =>
                !damaged.placements.some((q) => q.instanceId === p.instanceId),
            )
            .map((p) => p.instanceId);
          const prefixes = REMOVED[section] ?? [];
          expect([where, removed.sort()]).toEqual([
            where,
            fit.placements
              .map((p) => p.instanceId)
              .filter((i) => prefixes.some((x) => i.startsWith(x)))
              .sort(),
          ]);
          expect(damaged.placements).toEqual(
            fit.placements.filter((p) => !lost.includes(p.section)),
          );
          // Nothing from a lost seat remains: the damaged mesh is the cut
          // body plus the intact hardware of every surviving seat.
          const { surfaces: cut, removedTriangles } = segmentBodySurfaces(
            body,
            lost,
            table.sectionCuts,
          );
          expect([where, cut.length > 0, removedTriangles > 0]).toEqual([
            where,
            true,
            true,
          ]);
          // The head cut keeps the chin housings but still takes the cockpit
          // glass: no visor triangle survives head loss.
          if (section === S.HEAD)
            expect([where, triangles(cut.filter(isVisor))]).toEqual([where, 0]);
          for (const seatId of kept)
            expect([where, lost.includes(seats.get(seatId)!.section)]).toEqual([
              where,
              false,
            ]);
          expect([where, triangles(damaged.surfaces)]).toEqual([
            where,
            triangles(cut) +
              kept.reduce((n, s) => n + triangles(hardware.get(s) ?? []), 0),
          ]);
          // Every surviving weapon keeps the contact it had on the intact
          // carrier; a cut must not leave hardware floating in the air. Head
          // loss in particular must keep the CT chin housings below the visor.
          const carrier = meshTree(cut);
          for (const p of damaged.placements) {
            const mesh = meshTree(hardware.get(p.hardpointId)!);
            if (crosses(carrier, mesh) !== contact.get(p.hardpointId))
              floating.push(`${level} ${section} ${p.hardpointId}`);
          }
        }
      }
      expect(floating.sort()).toEqual([]);
    },
  );
});
