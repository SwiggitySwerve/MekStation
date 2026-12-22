/** @spec openspec/changes/automate-gallery-hardpoints/specs/unit-sprite-system/spec.md */
import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { surfaceDigest } from '@/components/gameplay/miniatureAssets/surfaces';
import { LEVELS } from '@/components/gameplay/miniatureAssets/weaponGeometry';
import {
  GalleryCutRole,
  galleryCutRole,
  type ISectionCut,
} from '@/components/gameplay/miniatureHierarchy/hardpoints';
import { SectionId as S } from '@/components/gameplay/miniatureHierarchy/sectionHierarchy';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';

import { jagermechWaistTrim } from '../gallery/jagermechWaistTrim';
import { loseSections } from '../gallery/sectionLoss';
import { stripMesh } from '../gallery/stripMesh';
import { countOpenSeams } from '../gallery/verifySeams';
import { loadJagermech } from './jagermechBody.test-support';

jest.mock('@/services/equipment/EquipmentFileReader', () =>
  jest.requireActual('./localEquipment.test-support'),
);

// The strap foot ends at |x| 7.82 on the left and 8.05 on the right, in model
// units on both levels. Each side is searched to just past that.
type Side = readonly [section: S, sign: number, strap: number];
const LEFT: Side = [S.LEFT_TORSO, -1, 7.87];
const RIGHT: Side = [S.RIGHT_TORSO, 1, 8.1];
const TORSOS = [S.LEFT_TORSO, S.RIGHT_TORSO];
const isTrim = (c: ISectionCut) =>
  c.group === G.Lower && TORSOS.includes(c.section);

// The strap foot reaches Z 30.8 and its armor ends near Z 29.04. The trim's
// floor was chosen by eye: deeper than this it reads as a groove.
const BLOCK_FLOOR = 28.5;
const FLOOR = 28.154;
// The hip disc starts beyond the strap, and the legs end under Z 27.
const DISC = 8.2;
const LEGS = 27;

/** How far outboard the torso wall of one side stands. */
function wallEdge(cuts: readonly ISectionCut[], [section, sign]: Side) {
  const wall = cuts.find((c) => c.section === section && c.group === G.Upper)!;
  return sign * wall.plane.point[0];
}

/** Lower-body area on the positive side of every plane in `keeps`,
 * independent of how a clip re-triangulates it. */
function area(
  mesh: readonly IMiniatureSurface[],
  ...keeps: readonly ((point: readonly number[]) => number)[]
) {
  let total = 0;
  for (const s of mesh) {
    if (s.group !== G.Lower) continue;
    for (let t = 0; t < s.indices.length; t += 3) {
      let poly = [0, 1, 2].map((k) =>
        [0, 1, 2].map((d) => s.positions[3 * s.indices[t + k] + d]),
      );
      for (const keep of keeps) {
        const kept: number[][] = [];
        poly.forEach((a, k) => {
          const b = poly[(k + 1) % poly.length];
          const from = keep(a),
            to = keep(b);
          if (from >= 0) kept.push(a);
          if (from * to < 0)
            kept.push(a.map((v, d) => v + ((b[d] - v) * from) / (from - to)));
        });
        poly = kept;
      }
      for (let k = 2; k < poly.length; k++) {
        const u = poly[k - 1].map((v, d) => v - poly[0][d]);
        const w = poly[k].map((v, d) => v - poly[0][d]);
        total +=
          Math.hypot(
            u[1] * w[2] - u[2] * w[1],
            u[2] * w[0] - u[0] * w[2],
            u[0] * w[1] - u[1] * w[0],
          ) / 2;
      }
    }
  }
  return total;
}

/** Surface standing on the hip, outboard of one torso wall. Area, because a
 * flat ledge need not have a vertex inside the lane. */
function block(
  mesh: readonly IMiniatureSurface[],
  cuts: readonly ISectionCut[],
  side: Side,
): number {
  const edge = wallEdge(cuts, side);
  const [, sign, strap] = side;
  return area(
    mesh,
    (p) => sign * p[0] - edge - 1e-3,
    (p) => strap - sign * p[0],
    (p) => p[2] - BLOCK_FLOOR,
  );
}

for (const level of LEVELS) {
  for (const [name, sides] of [
    ['the left torso', [LEFT]],
    ['the right torso', [RIGHT]],
    ['both side torsos', [LEFT, RIGHT]],
  ] as const) {
    itWithModels(
      'leaves no strap block on the hip after ' + name + ' on ' + level,
      async () => {
        const { body, cuts, configuration } = await loadJagermech(level);
        const lost = sides.map(([section]) => section);
        const today = cuts.filter((c) => !isTrim(c));
        const before = loseSections(body, lost, today, configuration).after;
        const { after, selected } = loseSections(
          body,
          lost,
          cuts,
          configuration,
        );
        for (const side of sides) {
          expect(block(before, cuts, side)).toBeGreaterThan(1);
          expect(block(after, cuts, side)).toBeCloseTo(0, 2);
        }
        expect(countOpenSeams(body, after, selected)).toBe(0);
        // Nothing comes loose.
        expect(stripMesh(after, G.Lower).shells.length).toBe(
          stripMesh(body, G.Lower).shells.length,
        );
      },
      600000,
    );
  }

  for (const side of [LEFT, RIGHT]) {
    const [section, sign] = side;
    itWithModels(
      'keeps the hip disc, legs and waist drum after ' +
        section +
        ' on ' +
        level,
      async () => {
        const { body, cuts, configuration } = await loadJagermech(level);
        const today = cuts.filter((c) => !isTrim(c));
        const before = loseSections(
          body,
          [section],
          today,
          configuration,
        ).after;
        const { after } = loseSections(body, [section], cuts, configuration);
        const edge = wallEdge(cuts, side);
        for (const keep of [
          (p: readonly number[]) => sign * p[0] - DISC,
          (p: readonly number[]) => LEGS - p[2],
          (p: readonly number[]) => edge - 1e-3 - sign * p[0],
        ])
          expect(area(after, keep)).toBeCloseTo(area(before, keep), 2);
      },
      600000,
    );
  }

  itWithModels(
    'keeps head, arm and leg losses as they were on ' + level,
    async () => {
      const { body, cuts, configuration } = await loadJagermech(level);
      const today = cuts.filter((c) => !isTrim(c));
      for (const section of [S.HEAD, S.LEFT_UPPER_ARM, S.RIGHT_THIGH])
        expect(
          surfaceDigest(
            loseSections(body, [section], cuts, configuration).after,
          ),
        ).toBe(
          surfaceDigest(
            loseSections(body, [section], today, configuration).after,
          ),
        );
    },
    600000,
  );

  itWithModels(
    'passes the gallery section checks with the trim on ' + level,
    async () => {
      const { info, cuts } = await loadJagermech(level);
      const trims = cuts.filter(isTrim);
      expect(trims.map((c) => c.section)).toEqual(TORSOS);
      for (const trim of trims) {
        expect(
          galleryCutRole(trim, info.table.configuration, false, cuts),
        ).toBe(GalleryCutRole.WAIST_TRIM);
        expect(trim.plane.point[2]).toBeCloseTo(FLOOR, 2);
      }
      expect(info.sectionIssues).toEqual([]);
    },
    600000,
  );

  itWithModels(
    'trims the JagerMech waist only on ' + level,
    async () => {
      const { body, cuts } = await loadJagermech(level);
      const before = cuts.filter((c) => !isTrim(c));
      expect(jagermechWaistTrim('jagermech-rangefinder', body, before)).toEqual(
        [...before, ...cuts.filter(isTrim)],
      );
      expect(jagermechWaistTrim('atlas-r3', body, before)).toBe(before);
      // Without the strap's armor there is no height to measure from.
      const bare = body.filter(
        (s) => s.group !== G.Lower || s.material !== M.Armor,
      );
      expect(jagermechWaistTrim('jagermech-rangefinder', bare, before)).toBe(
        before,
      );
    },
    600000,
  );
}
