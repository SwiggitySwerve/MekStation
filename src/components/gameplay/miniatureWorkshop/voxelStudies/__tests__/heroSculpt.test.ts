import {
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
import { detailBody } from '../../loadout/bodyDetail';
import { studyRuns } from '../../loadout/surfaces/studyDetail';
import { ATLAS_STUDY, MARAUDER_STUDY } from '../../recipe';
import { atlasStudy } from '../atlas';
/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import {
  bounds,
  getBox as get,
  joinedGeometry,
  section,
} from '../geometry.test-helpers';
import { marauderStudy } from '../marauder';

// Merged spans along one axis of a line through the model at fixed (a, z).
const line = (
  parts: readonly IMechPart[],
  axis: 0 | 1,
  at: number,
  z: number,
) => section(parts, axis, z, at);
const width = ([low, high]: readonly number[]) => high! - low!;
const { Eye, Glint } = MechPartMaterial;

describe.each([
  ['atlas', ATLAS_STUDY, atlasStudy],
  ['marauder', MARAUDER_STUDY, marauderStudy],
] as const)('%s hero sculpt', (_name, reference, study) => {
  it.each([false, true])(
    'stays a joined, merged, integer voxel body with fittings %s',
    (fittings) => {
      const parts = study(fittings);
      expect(new Set(parts.map((p) => p.id)).size).toBe(parts.length);
      for (const { low, high } of parts.map(bounds))
        for (let k = 0; k < 3; k++) {
          expect(Number.isInteger(low[k])).toBe(true);
          expect(Number.isInteger(high[k])).toBe(true);
        }
      expect(joinedGeometry(parts)).toEqual({
        overlaps: [],
        unmerged: [],
        detached: [],
      });
    },
  );

  it('keeps stock hardware off the bare body and the bare body inside the gallery', () => {
    const bare = study(false);
    const gallery = study(true);
    const shown = new Map(gallery.map((p) => [p.id, p]));
    for (const part of bare) expect(shown.get(part.id)).toEqual(part);
    expect(gallery.length).toBeGreaterThan(bare.length);
    expect(
      bare.some((p) =>
        /^(rack|port-|socket$|lip-|rim-\d|accent-0$|inner|outer|saddle|crest|tip$|rise$|band$|collar$)/.test(
          p.id,
        ),
      ),
    ).toBe(false);
  });

  it('leaves the cockpit glass clear from straight ahead and above', () => {
    const parts = study(true);
    const glass = parts.filter((p) => p.material === Eye).map(bounds);
    expect(glass.length).toBeGreaterThan(0);
    for (const part of parts) {
      if (part.material === Eye || part.material === Glint) continue;
      const { low, high } = bounds(part);
      for (const pane of glass) {
        const facing = (k: 0 | 2) =>
          Math.min(high[k], pane.high[k]) - Math.max(low[k], pane.low[k]) > 0;
        // Nothing stands in front of the forward glass.
        if (low[1] >= pane.high[1] && facing(0) && facing(2))
          throw new Error(part.id + ' covers the glass');
        // Nothing sits on roof glass; a brow may hood forward glass.
        const overhead =
          pane.part.id === 'skylight' &&
          low[2] >= pane.high[2] &&
          Math.min(high[0], pane.high[0]) - Math.max(low[0], pane.low[0]) > 0 &&
          Math.min(high[1], pane.high[1]) - Math.max(low[1], pane.low[1]) > 0;
        if (overhead) throw new Error(part.id + ' roofs the glass');
      }
    }
  });

  it.each([2, 4] as const)(
    'keeps every hand-cut detail run at %i×',
    (level) => {
      const base = study(true);
      const fine = detailBody(base, reference, level).slice(base.length);
      expect(fine.map((p) => p.id)).toEqual(
        studyRuns
          .get(reference)!
          .runs.filter((run) => run.level <= level)
          .map((run) => run.id),
      );
    },
  );
});

describe('atlas hero masses', () => {
  const bare = atlasStudy(false);
  const gallery = atlasStudy(true);
  const centre = (spans: number[][]) =>
    spans.find(([low, high]) => low! <= 0 && high! > 0)!;
  const crown = (parts: readonly IMechPart[], side: 1 | -1) =>
    Math.max(
      ...parts
        .map(bounds)
        .filter((b) => side * (b.low[0] + b.high[0]) > 2 * 11)
        .map((b) => b.high[2]),
    );

  it('crowns each shoulder with one dome at skull level that meets the hull', () => {
    const head = get(bare, 'head');
    for (const side of [1, -1] as const) {
      expect(crown(bare, side)).toBeGreaterThanOrEqual(45);
      expect(crown(bare, side)).toBeLessThanOrEqual(46);
      expect(crown(bare, side)).toBeLessThan(head.high[2]);
    }
    // The pauldron base meets the chest, so no pivot shows between them.
    expect(get(bare, 'pad').low[0]).toBe(get(bare, 'torso').high[0]);
    // At the jaw line the right dome joins the head through the trapezius,
    // while the left dome keeps its gap from the skull.
    const [left, mask] = section(gallery, 0, 43);
    expect(mask![1]).toBeGreaterThanOrEqual(26);
    expect(left![1]).toBeLessThan(mask![0]! - 2);
  });

  it('wraps the right pauldron front and back below the dome', () => {
    const [run, ...rest] = line(bare, 1, 21.5, 36);
    expect(rest).toEqual([]);
    expect(run![0]).toBeLessThanOrEqual(-9);
    expect(run![1]).toBeGreaterThanOrEqual(6);
  });

  it('fills the chest to the shoulders with flank mass to x ±14', () => {
    for (const y of [-5, 0, 5]) {
      const spans = line(bare, 0, y, 35);
      expect(spans).toHaveLength(1);
      expect(spans[0]![0]).toBeLessThanOrEqual(-25);
      expect(spans[0]![1]).toBeGreaterThanOrEqual(25);
    }
    for (const side of ['l', 'r']) {
      const flank = get(bare, 'flank-' + side);
      expect(Math.max(Math.abs(flank.low[0]), Math.abs(flank.high[0]))).toBe(
        14,
      );
    }
  });

  it('domes the left pauldron behind a flat launcher seat', () => {
    const rear = line(bare, 1, -21.5, 44);
    expect(rear.length).toBeGreaterThan(0);
    expect(rear[0]![1]).toBeLessThanOrEqual(-2.5);
    for (const { low, high, part } of bare.map(bounds)) {
      const seat =
        high[0] > -26 && low[0] < -16 && high[1] > -2.5 && low[1] < 4.5;
      if (seat && high[2] > 38) throw new Error(part.id + ' fills the seat');
    }
  });

  it('closes the back with one simple shell to y -8', () => {
    const back = (z: number) => line(bare, 1, 0, z)[0]![0]!;
    for (const z of [28, 31, 35, 38]) expect(back(z)).toBe(-8);
    expect(back(25)).toBeGreaterThan(-8);
    expect(width(centre(line(bare, 0, -8, 35)))).toBeLessThanOrEqual(16);
  });

  it('armours a ±8 waist and sets the hips into the thighs', () => {
    const waist = centre(section(bare, 0, 25));
    expect(waist).toEqual([-8, 8]);
    expect(get(bare, 'waist').part.material).toBe(MechPartMaterial.Armor);
    const hips = section(bare, 0, 22);
    expect(hips).toHaveLength(3);
    expect(width(hips[1]!)).toBeGreaterThan(width(waist));
    expect(width(hips[1]!)).toBeLessThanOrEqual(26);
    const pelvis = get(bare, 'pelvis');
    for (const side of ['l', 'r']) {
      const hip = get(bare, 'hip-' + side);
      const thigh = get(bare, 'thigh-' + side);
      // The hip block caps the whole thigh, so the thigh rises into it.
      expect(hip.low[0]).toBeLessThanOrEqual(thigh.low[0]);
      expect(hip.high[0]).toBeGreaterThanOrEqual(thigh.high[0]);
      expect(hip.low[2]).toBe(thigh.high[2]);
      expect(hip.high[2]).toBe(pelvis.high[2]);
    }
    // The dark pelvis is a narrow core between the thighs, not a T-bar.
    expect(pelvis.high[0] - pelvis.low[0]).toBeLessThanOrEqual(6);
  });

  it('builds heavy thighs from x 3 and shins from x 4', () => {
    const [thigh] = line(bare, 1, 8.5, 18);
    expect(width(thigh!)).toBeGreaterThanOrEqual(12);
    for (const side of ['l', 'r']) {
      expect(
        Math.abs(
          get(bare, 'thigh-' + side).low[0] +
            get(bare, 'thigh-' + side).high[0],
        ) / 2,
      ).toBe(7);
      const inner = (id: string) =>
        Math.min(
          Math.abs(get(bare, id + side).low[0]),
          Math.abs(get(bare, id + side).high[0]),
        );
      expect(inner('thigh-')).toBe(3);
      expect(inner('shin-')).toBe(4);
    }
    // Thigh width to the gap between the thighs, below the fauld.
    const [leftLeg, rightLeg] = section(bare, 0, 16);
    expect(
      width(leftLeg!) / (rightLeg![0]! - leftLeg![1]!),
    ).toBeGreaterThanOrEqual(1.5);
  });

  it('hangs thick, forward forearms with hands from z 17 and solid upper arms', () => {
    for (const side of ['l', 'r']) {
      const forearm = get(bare, 'forearm-' + side);
      const bicep = get(bare, 'bicep-' + side);
      const elbow = get(bare, 'elbow-' + side);
      const [fw, fd] = forearm.part.size;
      expect(bicep.part.size[0]).toBeGreaterThanOrEqual(0.75 * fw);
      expect(fw * fd).toBeGreaterThan(bicep.part.size[0] * bicep.part.size[1]);
      expect(get(bare, 'hand-' + side).low[2]).toBe(17);
      expect(get(bare, 'bracer-' + side).high[1]).toBeGreaterThanOrEqual(
        elbow.high[1] + 3,
      );
      // About two voxels of daylight between each forearm and the hips.
      const hip = get(bare, 'hip-' + side);
      const gap =
        side === 'r'
          ? forearm.low[0] - hip.high[0]
          : hip.low[0] - forearm.high[0];
      expect(gap).toBeGreaterThanOrEqual(2);
      expect(gap).toBeLessThanOrEqual(3);
    }
  });

  it('steps the skull back between trapezius blocks', () => {
    const across = (y: number) => width(line(bare, 0, y, 46)[0]!);
    expect(across(4)).toBeGreaterThan(across(-1));
    expect(across(-1)).toBeGreaterThan(across(-4));
    expect(get(bare, 'skull-back').high[1]).toBe(get(bare, 'cranium').low[1]);
    expect(get(bare, 'trapezius-r').low[2]).toBe(get(bare, 'collar-r').high[2]);
  });

  // Share of one face, sampled on a fine grid, that sees open air straight
  // out along its normal. The best of the five upward or sideways faces counts.
  const exposure = (parts: readonly IMechPart[], id: string) => {
    const boxes = parts.map(bounds);
    const self = boxes.find((b) => b.part.id === id)!;
    let best = 0;
    for (const [axis, sign] of [
      [0, 1],
      [0, -1],
      [1, 1],
      [1, -1],
      [2, 1],
    ] as const) {
      const [u, v] = [0, 1, 2].filter((k) => k !== axis);
      const face = sign > 0 ? self.high[axis]! : self.low[axis]!;
      const n = 8;
      let open = 0;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < n; j++) {
          const at = (k: number, t: number) =>
            self.low[k]! + ((t + 0.5) / n) * (self.high[k]! - self.low[k]!);
          const pu = at(u!, i);
          const pv = at(v!, j);
          const covered = boxes.some(
            (b) =>
              b !== self &&
              b.low[u!]! < pu &&
              pu < b.high[u!]! &&
              b.low[v!]! < pv &&
              pv < b.high[v!]! &&
              (sign > 0 ? b.high[axis]! > face : b.low[axis]! < face),
          );
          if (!covered) open++;
        }
      best = Math.max(best, open / (n * n));
    }
    return best;
  };

  it('shows the pad stripe and every hand-cut run from outside the model', () => {
    const fine = detailBody(gallery, ATLAS_STUDY, 4);
    const hidden = [
      'pad-stripe',
      ...studyRuns.get(ATLAS_STUDY)!.runs.map((run) => run.id),
    ]
      .map((id) => [id, exposure(fine, id)] as const)
      .filter(([, open]) => open < 0.5);
    expect(hidden).toEqual([]);
  });

  it('keeps the right dome inside its v4 bounds with a crown spine', () => {
    const dome = bare
      .map(bounds)
      .filter((b) => b.low[0] >= 11 && b.low[2] >= 38 && b.low[1] >= -10);
    const low = [0, 1, 2].map((k) => Math.min(...dome.map((b) => b.low[k]!)));
    const high = [0, 1, 2].map((k) => Math.max(...dome.map((b) => b.high[k]!)));
    expect([low, high]).toEqual([
      [11, -10, 38],
      [26, 6, 46],
    ]);
    // The stripe runs front to back along the crown, flush with its top.
    const stripe = get(bare, 'pad-stripe');
    const crownTop = get(bare, 'pad-crown-in').high[2];
    expect(stripe.high[2]).toBe(crownTop);
    expect(stripe.low[1]).toBe(get(bare, 'pad-crown-in').low[1]);
    expect(stripe.high[1]).toBe(get(bare, 'pad-crown-in').high[1]);
  });
});

describe('marauder hero masses', () => {
  const bare = marauderStudy(false);

  it('steps the saucer underside down to the keel', () => {
    const [belly] = line(bare, 0, 0, 25);
    expect(width(belly!)).toBeGreaterThanOrEqual(20);
    const [keel] = line(bare, 0, 8, 25);
    expect(width(keel!)).toBeLessThan(width(belly!));
  });

  it('keels and tails both pods without closing the waist gap', () => {
    for (const x of [-23, 23]) {
      const [pod] = line(bare, 1, x, 16);
      expect(pod![0]).toBeLessThanOrEqual(-9);
      expect(line(bare, 1, x, 13).length).toBeGreaterThan(0);
    }
    expect(section(bare, 0, 19)).toHaveLength(3);
  });

  it('drives each hock with a tendon behind the shin', () => {
    const spans = line(bare, 1, 10.5, 4);
    expect(spans.length).toBeGreaterThanOrEqual(2);
    expect(spans[0]![1]).toBeLessThanOrEqual(-6);
  });

  it('jaws the beak and winged brow wider than the glass', () => {
    const [jaw] = line(bare, 0, 13, 25);
    expect(width(jaw!)).toBeGreaterThanOrEqual(16);
    const [brow] = line(bare, 0, 8, 32);
    expect(width(brow!)).toBeGreaterThanOrEqual(18);
    const eye = get(bare, 'eye');
    expect(width(jaw!)).toBeGreaterThan(eye.high[0] - eye.low[0]);
  });

  it('keeps the dorsal seat clear on the bare body', () => {
    // The removable dorsal mount rests on this roof; nothing else may fill it.
    for (const p of bare.map(bounds)) {
      const inside =
        p.high[0] > 5 &&
        p.low[0] < 11 &&
        p.high[1] > -10 &&
        p.low[1] < -2 &&
        p.high[2] > 34;
      if (inside) throw new Error(p.part.id + ' fills the dorsal seat');
    }
  });
});
