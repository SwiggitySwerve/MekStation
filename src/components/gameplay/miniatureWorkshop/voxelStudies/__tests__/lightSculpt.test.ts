import {
  MechPartGroup,
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
/** Sculpted definition of the four light and medium hand-built bodies.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { bounds, section, getBox as get } from '../geometry.test-helpers';
import { hunchbackStudy } from '../hunchback';
import { jennerStudy } from '../jenner';
import { locustStudy } from '../locust';
import { urbanmechStudy } from '../urbanmech';

type Box = ReturnType<typeof bounds>;
type Side = 'l' | 'r';
const SIDES: readonly Side[] = ['l', 'r'];
const sign = (side: Side) => (side === 'l' ? -1 : 1);
const overlap = (a: Box, b: Box, axis: number) =>
  Math.min(a.high[axis], b.high[axis]) - Math.max(a.low[axis], b.low[axis]);
const upper = (parts: readonly IMechPart[]) =>
  parts.filter((p) => p.group === MechPartGroup.Upper);
const lowerSide = (parts: readonly IMechPart[], side: Side) =>
  parts.filter(
    (p) => p.group === MechPartGroup.Lower && sign(side) * p.center[0] > 0,
  );
/** A sits directly on top of B with real footprint overlap. */
const restsOn = (a: Box, b: Box) =>
  a.low[2] === b.high[2] && overlap(a, b, 0) > 0 && overlap(a, b, 1) > 0;
const outline = (parts: readonly IMechPart[], axis: 0 | 1, z: number) => {
  const spans = section(parts, axis, z);
  return [spans[0][0], spans[spans.length - 1][1]];
};

const STUDIES = [
  ['locust', locustStudy, { toes: 3, hock: 'rear' }],
  ['jenner', jennerStudy, { toes: 3, hock: 'rear' }],
  ['urbanmech', urbanmechStudy, { toes: 2, hock: 'front' }],
  ['hunchback', hunchbackStudy, { toes: 2, hock: 'front' }],
] as const;

describe.each(STUDIES)('%s sculpt', (_, study, shape) => {
  const bare = study(false);
  const dressed = study(true);
  const torso = get(bare, 'torso');

  it.each(SIDES)(
    'splits the %s foot into separate toes ahead of a heel',
    (side) => {
      const foot = get(bare, 'foot-' + side);
      const ground = lowerSide(bare, side).filter(
        (p) => bounds(p).low[2] === 0,
      );
      const ahead = ground.filter((p) => bounds(p).low[1] >= foot.high[1]);
      expect(section(ahead, 0, 0.5).length).toBeGreaterThanOrEqual(shape.toes);
      expect(ground.some((p) => bounds(p).high[1] <= foot.low[1])).toBe(true);
    },
  );

  it.each(SIDES)(
    'stands the %s knee proud of shin and thigh with an outboard pin',
    (side) => {
      const leg = lowerSide(bare, side);
      const mid = (id: string) => {
        const box = get(bare, id + '-' + side);
        return (box.low[2] + box.high[2]) / 2;
      };
      const [knee, shin, thigh] = ['joint', 'shin', 'thigh'].map(mid);
      // Reverse-jointed legs fold back at the hock; others guard the front.
      const reach = (z: number) => {
        const [back, front] = outline(leg, 1, z);
        return shape.hock === 'rear' ? -back : front;
      };
      expect(reach(knee)).toBeGreaterThanOrEqual(reach(shin) + 1);
      expect(reach(knee)).toBeGreaterThanOrEqual(reach(thigh) + 1);
      const width = (z: number) =>
        sign(side) * outline(leg, 0, z)[side === 'l' ? 0 : 1];
      expect(width(knee)).toBeGreaterThan(width(shin));
      expect(width(knee)).toBeGreaterThan(width(thigh));
    },
  );

  // The hull is the trunk mass around the torso core: arms, pods, nose and
  // the glass highlight fall outside it.
  const hull = upper(bare).filter((p) => {
    const b = bounds(p);
    return (
      p.material !== MechPartMaterial.Glint &&
      b.low[0] >= torso.low[0] - 1 &&
      b.high[0] <= torso.high[0] + 1 &&
      b.low[1] >= torso.low[1] - 4 &&
      b.high[1] <= torso.high[1] + 4
    );
  });

  it.each([0, 1] as const)(
    'contours the hull without shelves on axis %i, closing toward the roof',
    (axis) => {
      const widths: number[] = [];
      let previous: number[] | undefined;
      for (let z = torso.low[2]; z <= torso.high[2] + 2; z++) {
        const [lo, hi] = outline(hull, axis, z + 0.5);
        // Each voxel layer moves each side of the outline by two at most.
        if (previous) {
          expect(Math.abs(lo - previous[0])).toBeLessThanOrEqual(2);
          expect(Math.abs(hi - previous[1])).toBeLessThanOrEqual(2);
        }
        previous = [lo, hi];
        widths.push(hi - lo);
      }
      expect(widths[widths.length - 1]).toBeLessThan(Math.max(...widths));
    },
  );

  it('rounds the hull corners in plan', () => {
    const z = Math.floor((torso.low[2] + torso.high[2]) / 2) + 0.5;
    const slice = hull.filter((p) => {
      const b = bounds(p);
      return b.low[2] <= z && b.high[2] > z;
    });
    const front = Math.max(...slice.map((p) => bounds(p).high[1]));
    const back = Math.min(...slice.map((p) => bounds(p).low[1]));
    const row = (y: number) => {
      const [lo, hi] = outline(
        slice.filter((p) => bounds(p).low[1] <= y && bounds(p).high[1] > y),
        0,
        z,
      );
      return hi - lo;
    };
    const middle = row(Math.floor((front + back) / 2) + 0.5);
    expect(row(front - 0.5)).toBeLessThanOrEqual(middle - 2);
    expect(row(back + 0.5)).toBeLessThanOrEqual(middle - 2);
  });

  it('frames clear glass under a hood and between cheeks', () => {
    const eye = get(bare, 'eye');
    const body = upper(bare).map(bounds);
    expect(
      body.some(
        (b) =>
          b.low[2] >= eye.high[2] &&
          b.low[2] <= eye.high[2] + 1 &&
          overlap(b, eye, 0) > 0 &&
          b.high[1] >= eye.high[1],
      ),
    ).toBe(true);
    for (const outward of [-1, 1]) {
      const edge = outward < 0 ? eye.low[0] : eye.high[0];
      expect(
        body.some(
          (b) =>
            overlap(b, eye, 2) > 0 &&
            b.high[1] >= eye.high[1] &&
            (outward < 0
              ? b.high[0] <= edge && b.high[0] >= edge - 1
              : b.low[0] >= edge && b.low[0] <= edge + 1),
        ),
      ).toBe(true);
    }
    // Only the highlight may sit in front of the glass, bare or dressed.
    for (const parts of [bare, dressed]) {
      const ahead = parts
        .filter((p) => p.id !== 'eye' && p.id !== 'glint')
        .map(bounds)
        .filter(
          (b) =>
            b.high[1] > eye.high[1] &&
            overlap(b, eye, 0) > 0 &&
            overlap(b, eye, 2) > 0,
        );
      expect(ahead.map((b) => b.part.id)).toEqual([]);
    }
  });
});

describe('Locust signature', () => {
  const bare = locustStudy(false);

  it.each(SIDES)(
    'cowls the %s pod with a two-tier fairing seated on the hull',
    (side) => {
      const pod = get(bare, 'forearm-' + side);
      const torso = get(bare, 'torso');
      const hullSide = side === 'l' ? torso.low[0] : torso.high[0];
      const body = upper(bare).map(bounds);
      const cowl = body.find(
        (b) =>
          restsOn(b, pod) &&
          b.part.material !== pod.part.material &&
          (side === 'l' ? b.high[0] : b.low[0]) === hullSide,
      );
      expect(cowl).toBeDefined();
      expect(body.some((b) => restsOn(b, cowl!))).toBe(true);
    },
  );
});

describe('Jenner signature', () => {
  const bare = jennerStudy(false);

  it('steps the deck down toward the nose in three tiers', () => {
    const torso = get(bare, 'torso');
    const deck = upper(bare)
      .map(bounds)
      .filter(
        (b) =>
          b.low[2] >= torso.high[2] &&
          overlap(b, torso, 0) > 0 &&
          overlap(b, torso, 1) > 0,
      )
      .sort((a, b) => a.low[2] - b.low[2]);
    expect(deck.length).toBeGreaterThanOrEqual(3);
    for (let i = 1; i < deck.length; i++) {
      expect(restsOn(deck[i], deck[i - 1])).toBe(true);
      expect(deck[i].high[1]).toBeLessThan(deck[i - 1].high[1]);
    }
  });

  it.each(SIDES)('caps the %s shoulder above the deck line', (side) => {
    const shoulder = get(bare, 'shoulder-' + side);
    const cap = upper(bare)
      .map(bounds)
      .find((b) => restsOn(b, shoulder));
    expect(cap).toBeDefined();
    expect(cap!.high[2]).toBeGreaterThan(get(bare, 'torso').high[2]);
  });
});

describe('UrbanMech signature', () => {
  const bare = urbanmechStudy(false);

  it('hatches the dome roof beside the mast', () => {
    const cap = get(bare, 'cap');
    const hatch = upper(bare)
      .map(bounds)
      .filter((b) => restsOn(b, cap) && b.part.id !== 'accent-0');
    expect(hatch.length).toBeGreaterThanOrEqual(1);
  });

  it.each(SIDES)('armours the %s shoulder over its arm root', (side) => {
    const shoulder = get(bare, 'shoulder-' + side);
    const cap = upper(bare)
      .map(bounds)
      .find((b) => restsOn(b, shoulder));
    expect(cap).toBeDefined();
    expect(cap!.part.material).not.toBe(shoulder.part.material);
  });
});

describe('Hunchback signature', () => {
  const bare = hunchbackStudy(false);

  it('roofs the left torso between the pauldron and the hump', () => {
    const torso = get(bare, 'torso');
    const roof = upper(bare)
      .map(bounds)
      .filter((b) => restsOn(b, torso) && b.high[0] <= 0);
    expect(roof.length).toBeGreaterThanOrEqual(1);
  });

  it('layers the left pauldron and armours the right shoulder under the hump', () => {
    const body = upper(bare).map(bounds);
    expect(body.some((b) => restsOn(b, get(bare, 'pad-l')))).toBe(true);
    expect(
      body.some(
        (b) =>
          restsOn(b, get(bare, 'shoulder-r')) &&
          b.low[0] >= 12 &&
          b.high[2] <= 40,
      ),
    ).toBe(true);
  });
});
