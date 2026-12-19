/**
 * Seat-scoped preparation: a seat left `original` keeps the printed surface
 * and places nothing, and a seat's own `remove` applies only to assemblies
 * that occupy it. Existing assemblies are unaffected by a new seat.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { stripSource } from '../mounts/assemble';
import { PROFILES } from '../mounts/bodies';
import {
  approvalErrors,
  assemblyPreparation,
  distinctPreparations,
  parseMountRecipe,
  placementDigest,
  recipeErrors,
  resolvePlacements,
  rosterErrors,
  type IMountRecipe,
} from '../mounts/contract';
import { enumerateShells, type ILoadedSource } from '../mounts/source';
import { waspPilots as wasp } from './waspPilots.test-support';

type Mutable = IMountRecipe;

/** The Wasp with one more seat, as a sculptor would add it. */
function withSeat(
  seat: Record<string, unknown> = {},
  change: (r: Mutable) => void = () => {},
): Mutable {
  const r = wasp();
  const elbow = r.seats[0];
  r.seats.push({
    ...elbow,
    id: 'left-torso',
    label: 'Left torso',
    location: 'Left Torso',
    fixtures: [],
    empty: { treatment: 'original' },
    ...seat,
  } as never);
  change(r);
  return r;
}

describe('an original seat', () => {
  it('needs no occupant and changes no approval or placement', () => {
    const before = wasp();
    for (const extra of [{}, { remove: [{ shell: 5, triangles: 99 }] }]) {
      const after = parseMountRecipe(withSeat(extra), PROFILES);
      expect(approvalErrors(after)).toEqual([]);
      for (const [i, a] of after.assemblies.entries())
        expect(placementDigest(resolvePlacements(after, a))).toBe(
          placementDigest(resolvePlacements(before, before.assemblies[i])),
        );
      for (const a of after.assemblies)
        expect(assemblyPreparation(after, a)).toEqual(
          assemblyPreparation(before, before.assemblies[0]),
        );
    }
  });

  it('is what makes this possible: required or cover would not do', () => {
    expect(() =>
      parseMountRecipe(
        withSeat({ empty: { treatment: 'required' } }),
        PROFILES,
      ),
    ).toThrow(/undeclared empty port left-torso/);
  });

  it('is not a treatment for a child seat of a bracket', () => {
    const r = wasp();
    const bracket = r.carriers.find((c) => c.seats?.length);
    expect(bracket).toBeDefined();
    (bracket!.seats![0] as { empty: unknown }).empty = {
      treatment: 'original',
    };
    expect(() => parseMountRecipe(r, PROFILES)).toThrow();
  });
});

describe('seat-level removal', () => {
  const occupied = (r: Mutable, assembly: number) => {
    const a = r.assemblies[assembly] as { occupants: unknown[] };
    a.occupants = [
      ...a.occupants,
      { seat: 'left-torso', carrier: 'left-torso-cover' },
    ];
  };
  const cover = (r: Mutable) =>
    r.carriers.push({
      id: 'left-torso-cover',
      revision: 1,
      kind: 'cover',
      plug: r.seats[0].profile,
      primitives: [
        {
          kind: 'block',
          name: 'Plate',
          material: 'armor',
          center: [0, 0, 0],
          size: [1, 1, 1],
          edge: 0,
          round: 0,
        },
      ],
    } as never);
  const seat = {
    remove: [{ shell: 5, triangles: 99 }],
    allowed: ['left-torso-cover'],
  };

  it('applies only to the assemblies that occupy the seat, and they share it', () => {
    const r = withSeat(seat, (x) => {
      cover(x);
      occupied(x, 1);
      occupied(x, 2);
    });
    expect(recipeErrors(r, PROFILES)).toEqual([]);
    const [empty, first, second] = r.assemblies.map((a) =>
      assemblyPreparation(r, a),
    );
    expect(empty).toEqual({ key: '', seats: [], remove: r.body.remove });
    expect(first.key).toBe('left-torso');
    expect(first.remove).toEqual([...r.body.remove, ...seat.remove]);
    expect(second).toEqual(first);
    const shared = distinctPreparations(r, r.assemblies);
    expect([...shared.keys()]).toEqual(['', 'left-torso']);
  });

  it('rejects a shell claimed twice, removed always, or supporting a placed seat', () => {
    const errors = (extra: object, change?: (r: Mutable) => void) =>
      recipeErrors(
        withSeat({ ...seat, ...extra }, (x) => {
          cover(x);
          occupied(x, 1);
          change?.(x);
        }),
        PROFILES,
      ).join('\n');
    expect(errors({ remove: [{ shell: 18, triangles: 674 }] })).toMatch(
      /Seat left-torso: shell 18 is already removed by the body/,
    );
    expect(
      errors({}, (x) => {
        x.seats.push({
          ...x.seats[1],
          id: 'right-torso',
          location: 'Right Torso',
        } as never);
      }),
    ).toMatch(
      /Seat right-torso: shell 5 is already removed by seat left-torso/,
    );
    expect(errors({ remove: [{ shell: 19, triangles: 1702 }] })).toMatch(
      /Assembly wsp-3a: support shell 19 of seat right-elbow is removed/,
    );
    expect(
      errors({ support: 5 }, (x) =>
        x.body.supports.push({ shell: 5, triangles: 99 }),
      ),
    ).toMatch(/Assembly wsp-3a: support shell 5 of seat left-torso is removed/);
    // A seat left original places nothing, so its support may go.
    expect(
      errors({}, (x) => {
        x.seats.push({
          ...x.seats[1],
          id: 'right-torso',
          location: 'Right Torso',
          support: 5,
          remove: undefined,
        } as never);
        x.body.supports.push({ shell: 5, triangles: 99 });
      }),
    ).toBe('');
    // Unoccupied, the same removal touches nothing that is placed.
    expect(
      recipeErrors(
        withSeat({ remove: [{ shell: 19, triangles: 1702 }] }),
        PROFILES,
      ),
    ).toEqual([]);
  });

  it('names a retained weapon whose hardware the assembly removes', () => {
    const kept = 'small-laser-1';
    const weapons = [
      { id: 'medium-laser-1', location: 'RIGHT_ARM' },
      { id: kept, location: 'LEFT_TORSO' },
      { id: 'small-laser-2', location: 'HEAD' },
    ];
    const fit = (occupy: boolean) => {
      const r = withSeat(seat, cover);
      const a = r.assemblies[0] as { occupants: unknown[]; retained: string[] };
      a.occupants = [
        { ...r.assemblies[0].occupants[0], mountIds: ['medium-laser-1'] },
        ...(occupy
          ? [{ seat: 'left-torso', carrier: 'left-torso-cover' }]
          : []),
      ];
      a.retained = [kept, 'small-laser-2'];
      return rosterErrors(r, r.assemblies[0], weapons);
    };
    expect(fit(true)).toEqual([
      'Assembly wsp-1: ' +
        kept +
        ' is retained, but its print hardware at Left Torso is removed',
    ]);
    // Left original, the same weapon stays on the print.
    expect(fit(false)).toEqual([]);
  });
});

describe('stripping a synthetic print', () => {
  // Four disconnected triangles, the last two sharing an edge: three shells.
  const positions = Float32Array.from([
    0, 0, 0, 1, 0, 0, 0, 1, 0, 5, 0, 0, 6, 0, 0, 5, 1, 2, 9, 9, 9, 10, 9, 9, 9,
    10, 9, 10, 10, 11,
  ]);
  const indices = Uint32Array.from([0, 1, 2, 3, 4, 5, 6, 7, 8, 7, 9, 8]);
  const sha = 'a'.repeat(64);
  const source: ILoadedSource = {
    modelId: 'synthetic',
    sha256: sha,
    positions,
    indices,
    shells: enumerateShells(positions, indices),
    recipe: undefined as never,
    model: undefined as never,
    tonnage: 20,
    treatment: {
      forward: '-y',
      waist: 50,
      height: 50,
      paint: [],
      pivot: [0, 0],
    },
  };
  const recipe = (triangles = 1) =>
    withSeat({ remove: [{ shell: 0, triangles }] }, (r) => {
      r.body = {
        ...r.body,
        source: { ...r.body.source, sha256: sha, shells: 3, triangles: 4 },
        remove: [{ shell: 2, triangles: 2, last: true }],
        supports: [{ shell: 1, triangles: 1 }],
      };
    });
  const seatPrep = (r: IMountRecipe) => ({
    key: 'left-torso',
    seats: [r.seats[1]],
    remove: [...r.body.remove, ...r.seats[1].remove!],
  });

  it('keeps the seat shells for the body and removes them for its occupants', () => {
    const r = recipe();
    expect([...stripSource(r, source)]).toEqual([0, 1, 2, 3, 4, 5]);
    expect([...stripSource(r, source, seatPrep(r))]).toEqual([3, 4, 5]);
  });

  it('fails loudly on a changed seat-level selector even when inactive', () => {
    expect(() => stripSource(recipe(2), source)).toThrow(
      'Shell 0 triangles changed: 1',
    );
  });
});
