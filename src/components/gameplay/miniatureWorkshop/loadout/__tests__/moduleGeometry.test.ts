import type { IMountStyle, MiniatureFamily, VoxelDetail } from '../types';

/** @spec openspec/changes/preview-equipped-miniatures/specs/unit-sprite-system/spec.md */
import {
  MechPartMaterial,
  type IMechPart,
} from '../../../tabletop/mechKitParts';
import { moduleGeometry } from '../moduleGeometry';
import {
  cell,
  cellCoordinates,
  checkShape,
  countFrontIslands,
  details,
  projectedOutline,
  quarter,
  row,
  sizes,
  slice,
  style,
  unitCells,
  volume,
} from './moduleGeometryChecks';

const families = [
  'ppc',
  'laser',
  'pulse',
  'flamer',
  'gauss',
  'autocannon',
  'rotary',
  'machine-gun',
  'artillery',
  'missile',
  'streak',
  'rocket',
  'melee',
  'shield',
  'sensor',
  'electronics',
  'jump',
  'heat-sink',
  'ammo',
  'structure',
  'utility',
] as const satisfies readonly MiniatureFamily[];

function outline(input: IMountStyle, detail: VoxelDetail) {
  return projectedOutline(volume(moduleGeometry(input, detail)));
}

it.each(families)(
  '%s is a connected, merged model with three sizes and three physical detail levels',
  (family) => {
    const profiles = new Set<string>();
    for (const size of sizes) {
      const input = style(family, size);
      let previousVolume = 0;
      for (const detail of details) {
        const cells = checkShape(input, detail);
        expect(cells.size).toBeGreaterThan(previousVolume);
        previousVolume = cells.size;
        profiles.add(outline(input, detail).join('/'));
      }
    }
    expect(profiles.size).toBe(9);
  },
);

it.each(details)('keeps distinct family silhouettes at %i×', (detail) => {
  for (const size of sizes) {
    const seen = new Map<string, MiniatureFamily>();
    for (const family of families) {
      const signature = outline(style(family, size), detail).join('/');
      if (seen.has(signature))
        throw new Error(
          family + ' matches ' + seen.get(signature) + ' at size ' + size,
        );
      seen.set(signature, family);
    }
  }
});

it.each(details)(
  'distinguishes the Marauder arm pair and both torso choices from above and the side at %i×',
  (detail) => {
    const inputs = [
      style('ppc', 2),
      style('laser', 2),
      style('autocannon', 1, 5),
      style('laser', 3),
    ];
    const profiles = inputs.map((input) => outline(input, detail));
    for (const axis of [0, 1])
      expect(new Set(profiles.map((profile) => profile[axis])).size).toBe(
        inputs.length,
      );
    // Even when the tiny edge details disappear, the lengths should read.
    const reach = inputs.map((input) =>
      Math.max(
        ...moduleGeometry(input, detail).map(
          (p) => p.center[1] + p.size[1] / 2,
        ),
      ),
    );
    expect(new Set(reach).size).toBe(inputs.length);
  },
);

const numbered: readonly [IMountStyle, readonly number[]][] = [
  [style('autocannon', 2), [2, 5, 10, 20]],
  [style('autocannon', 1, undefined, 'proto'), [2, 4, 8]],
  [style('gauss', 3, undefined, 'hyper'), [20, 30, 40]],
  [style('rotary', 1), [2, 5]],
  [style('artillery', 3, undefined, 'mortar'), [1, 2, 4, 8]],
  [style('missile', 2, undefined, 'lrm'), [5, 10, 15, 20]],
  [style('missile', 2, undefined, 'srm'), [2, 4, 6]],
  [style('missile', 2, undefined, 'atm'), [3, 6, 9, 12]],
  [style('missile', 2, undefined, 'mml'), [3, 5, 7, 9]],
  [style('missile', 3, undefined, 'mrm'), [10, 20, 30, 40]],
  [style('streak', 2, undefined, 'srm'), [2, 4, 6]],
  [style('rocket', 2), [10, 15, 20]],
];

it.each(numbered)(
  'sculpts each rating of %j independently of size',
  (base, ratings) => {
    for (const detail of details) {
      const signatures = ratings.map((rating) => {
        const input = { ...base, rating };
        checkShape(input, detail);
        return outline(input, detail).join('/');
      });
      expect(new Set(signatures).size).toBe(ratings.length);
    }
  },
);

const variants: readonly [MiniatureFamily, string[]][] = [
  ['ppc', ['er', 'light', 'heavy', 'snub', 'plasma', 'emp', 'enhanced']],
  [
    'laser',
    [
      'er',
      'improved-heavy',
      'heavy',
      'vsp',
      're-engineered',
      'chemical',
      'bombast',
      'blazer',
      'ams',
    ],
  ],
  ['pulse', ['x-pulse', 'er']],
  ['flamer', ['er', 'heavy', 'fluid']],
  [
    'gauss',
    [
      'hyper',
      'ap',
      'light',
      'magshot',
      'silver-bullet',
      'heavy',
      'improved-heavy',
    ],
  ],
  ['autocannon', ['ultra', 'lb-x', 'hyper-velocity', 'light', 'proto']],
  ['machine-gun', ['array', 'ams', 'heavy', 'light', 'small-arms']],
  ['artillery', ['mortar', 'capital', 'arrow-iv']],
  [
    'missile',
    [
      'lrm',
      'srm',
      'mrm',
      'atm',
      'mml',
      'torpedo',
      'extended',
      'narc',
      'thunderbolt',
    ],
  ],
  ['streak', ['lrm', 'srm']],
  ['rocket', ['pod', 'grenade']],
  ['melee', ['hatchet', 'blade', 'claw', 'saw', 'drill', 'mace']],
  ['sensor', ['light', 'searchlight', 'tag', 'light-tag']],
  ['heat-sink', ['laser', 'double', 'compact']],
  ['jump', ['wing', 'improved']],
];

it.each(variants)(
  'gives each %s subtype a physical distinction',
  (family, subtypes) => {
    for (const size of sizes)
      for (const detail of details) {
        const seen = new Map<string, string>();
        for (const variant of [undefined, ...subtypes]) {
          const cells = checkShape(
            style(family, size, undefined, variant),
            detail,
          );
          const signature = Array.from(cells).sort().join(',');
          if (seen.has(signature))
            throw new Error(
              variant +
                ' matches ' +
                seen.get(signature) +
                ' at ' +
                detail +
                '×',
            );
          seen.set(signature, variant ?? 'standard');
        }
      }
  },
);

// A named tool or scanner is its own sculpt, not a repaint of the standard.
const sculpted: readonly [MiniatureFamily, readonly string[], string[]][] = [
  ['melee', ['hatchet', 'blade', 'claw', 'saw', 'drill', 'mace'], []],
  ['sensor', ['searchlight', 'tag', 'light-tag'], ['light']],
  ['artillery', ['arrow-iv'], ['mortar', 'capital']],
];

it.each(sculpted)(
  'sculpts each named %s as a connected model that grows with size and detail',
  (family, subtypes) => {
    for (const variant of subtypes) {
      const profiles = new Set<string>();
      for (const size of sizes) {
        const input = style(family, size, undefined, variant);
        let previousVolume = 0;
        for (const detail of details) {
          const cells = checkShape(input, detail);
          expect(cells.size).toBeGreaterThan(previousVolume);
          previousVolume = cells.size;
          profiles.add(outline(input, detail).join('/'));
        }
      }
      expect([variant, profiles.size]).toEqual([variant, 9]);
    }
  },
);

it.each(sculpted)(
  'reads each named %s apart from above and from the side at every size and detail',
  (family, subtypes, existing) => {
    const all = [undefined, ...existing, ...subtypes];
    for (const size of sizes)
      for (const detail of details) {
        const inputs = all.map((variant) =>
          style(family, size, undefined, variant),
        );
        const profiles = inputs.map((input) => outline(input, detail));
        // A lone stud or stripe is not a different tool. Compare the plain
        // 1x solids, which every higher detail level keeps.
        const solids = inputs.map((input) => volume(moduleGeometry(input, 1)));
        // The inherited subtypes are compared with each other elsewhere.
        for (let a = 0; a < all.length; a++)
          for (
            let b = Math.max(a + 1, 1 + existing.length);
            b < all.length;
            b++
          ) {
            const pairing =
              all[b] + ' and ' + (all[a] ?? 'standard') + ' at size ' + size;
            for (const axis of [0, 1])
              if (profiles[a][axis] === profiles[b][axis])
                throw new Error(
                  pairing + ' share a view on axis ' + axis + ' at ' + detail,
                );
            let apart = 0;
            for (const key of solids[a]) if (!solids[b].has(key)) apart++;
            for (const key of solids[b]) if (!solids[a].has(key)) apart++;
            if (apart < 6 * unitCells)
              throw new Error(
                pairing + ' differ by only ' + apart / unitCells + ' units',
              );
          }
      }
  },
);

it('keeps the standard melee and sensor models for unnamed and unknown subtypes', () => {
  for (const detail of details)
    for (const size of sizes)
      for (const family of ['melee', 'sensor'] as const) {
        const standard = moduleGeometry(style(family, size), detail);
        expect(
          moduleGeometry(
            style(family, size, undefined, 'unrecognised'),
            detail,
          ),
        ).toEqual(standard);
        // Names inherited from Object must not select a sculpt either.
        expect(
          moduleGeometry(style(family, size, undefined, 'constructor'), detail),
        ).toEqual(standard);
      }
  const ids = (family: MiniatureFamily, variant?: string) =>
    moduleGeometry(style(family, 1, undefined, variant), 4).map((p) => p.id);
  expect(ids('melee')).toEqual([
    'join',
    'grip',
    'guard-l',
    'guard-r',
    'hook',
    'tooth',
    'edge',
    'point',
  ]);
  const dish = [
    'stalk',
    'dish',
    'ear-l',
    'ear-r',
    'glass',
    'receptor-l',
    'receptor-r',
    'facet',
    'highlight',
  ];
  expect(ids('sensor')).toEqual(['join', ...dish]);
  expect(ids('sensor', 'light')).toEqual(['join', 'keel', ...dish]);
});

// The Arrow IV has one recessed launch bay that opens to
// the front and, past a set-back lid, to the sky. Nothing here counts tubes.
it('opens the Arrow IV pod in one deep launch bay seen from the front and above', () => {
  const half = 2 * quarter;
  for (const size of sizes) {
    const input = style('artillery', size, undefined, 'arrow-iv');
    const solid = volume(moduleGeometry(input, 1));
    const front = Math.floor(Math.max(...solid) / slice);
    for (const detail of details) {
      const cells = checkShape(input, detail);
      const where = JSON.stringify({ size, detail });
      // Walk from the centre of the mouth until something solid is in the way.
      const walk = (y: number, dx: number, dz: number) => {
        let x = 0;
        let z = 0;
        while (x >= -half && x < half && z >= -half && z < half) {
          if (cells.has(cell(x, y, z))) return true;
          x += dx;
          z += dz;
        }
        return false;
      };
      // Both walls and the floor frame the mouth, and the sky is open over it.
      expect([where, walk(front, 1, 0)]).toEqual([where, true]);
      expect([where, walk(front, -1, 0)]).toEqual([where, true]);
      expect([where, walk(front, 0, -1)]).toEqual([where, true]);
      expect([where, walk(front, 0, 1)]).toEqual([where, false]);
      // The lid closes the bay one unit behind the mouth.
      expect([where, walk(front - quarter, 0, 1)]).toEqual([where, true]);
      // The bay is at least two units deep and ends at a back wall.
      let depth = 0;
      while (depth <= front && !cells.has(cell(0, front - depth, 0))) depth++;
      expect([where, depth >= 2 * quarter]).toEqual([where, true]);
      expect([where, depth <= front]).toEqual([where, true]);
      // The mouth is one opening, however fine the detail.
      const open = new Set<number>();
      for (let x = -half; x < half; x++)
        for (let z = -half; z < half; z++)
          if (!cells.has(cell(x, front, z))) open.add(cell(x, front, z));
      const mouth = new Set([cell(0, front, 0)]);
      for (const key of mouth)
        for (const delta of [1, -1, row, -row])
          if (open.has(key + delta)) mouth.add(key + delta);
      expect([where, mouth.size]).toEqual([where, open.size]);
      // The pod fills the whole width and height of the mount for three units.
      let broad = 0;
      for (let y = 0; y <= front; y++) {
        const layer = Array.from(cells).filter(
          (key) => Math.floor(key / slice) === y,
        );
        const xs = layer.map((key) => cellCoordinates(key)[0] * quarter);
        const zs = layer.map((key) => cellCoordinates(key)[2] * quarter);
        if (
          Math.min(...xs) === -half &&
          Math.max(...xs) === half - 1 &&
          Math.min(...zs) === -half &&
          Math.max(...zs) === half - 1
        )
          broad++;
      }
      expect([where, broad >= 3 * quarter]).toEqual([where, true]);
    }
  }
});

it('lines both sides of the Arrow IV bay and carries its rail to the opening', () => {
  const get = (parts: readonly IMechPart[], id: string) => {
    const part = parts.find((p) => p.id === id);
    if (!part) throw new Error('Missing part ' + id);
    return part;
  };
  for (const detail of [2, 4] as const)
    for (const size of sizes) {
      const pod = moduleGeometry(
        style('artillery', size, undefined, 'arrow-iv'),
        detail,
      );
      const rail = get(pod, 'rail');
      const floor = get(pod, 'floor');
      expect(rail.center[1] + rail.size[1] / 2).toBe(
        floor.center[1] + floor.size[1] / 2,
      );
      expect(rail.material).toBe(MechPartMaterial.Helmet);
      for (const side of ['l', 'r']) {
        const liner = get(pod, 'liner-' + side);
        const wall = get(pod, 'wall-' + side);
        expect(liner.material).toBe(MechPartMaterial.Frame);
        expect(wall.material).toBe(MechPartMaterial.Armor);
        expect(Math.abs(liner.center[0]) + liner.size[0] / 2).toBe(
          Math.abs(wall.center[0]) - wall.size[0] / 2,
        );
        expect(liner.size[1]).toBe(wall.size[1]);
      }
    }
});

it('keeps the generic artillery for an unnamed or unknown subtype', () => {
  for (const detail of details)
    for (const size of sizes) {
      const standard = moduleGeometry(style('artillery', size), detail);
      for (const variant of ['unrecognised', 'constructor', 'arrow'])
        expect(
          moduleGeometry(style('artillery', size, undefined, variant), detail),
        ).toEqual(standard);
    }
});

it.each(['missile', 'gauss', 'autocannon', 'artillery'] as const)(
  'uses the unnumbered %s for an invalid rating',
  (family) => {
    const standard = moduleGeometry(style(family), 4);
    for (const rating of [NaN, Infinity, -1, 0, 3.5])
      expect(moduleGeometry(style(family, 2, rating), 4)).toEqual(standard);
  },
);

it.each([style('missile', 3, 20, 'lrm'), style('missile', 1, 6, 'srm')])(
  'gives the Atlas $variant $rating a countable relief at 4×',
  (input) => {
    const cells = checkShape(input, 4);
    expect(countFrontIslands(cells)).toBe(input.rating);
  },
);
