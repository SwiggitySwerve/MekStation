/**
 * Baked weapons and cleared seats. A print may show a stock weapon that an
 * assembly keeps while another seat at its location is occupied, when the
 * recipe declares that weapon's hardware. An assembly may clear a seat that
 * says its surface behind is finished: its shells go and nothing is placed.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/unit-sprite-system/spec.md
 */
import { stripSource } from '../mounts/assemble';
import { PROFILES } from '../mounts/bodies';
import {
  assemblyPreparation,
  parseMountRecipe,
  placementDigest,
  recipeErrors,
  resolvePlacements,
  rosterErrors,
  type IAssembly,
  type IMountRecipe,
} from '../mounts/contract';
import { enumerateShells, type ILoadedSource } from '../mounts/source';
import { waspPilots as wasp } from './waspPilots.test-support';

type Body = Omit<IMountRecipe['body'], 'baked'> & { baked?: unknown };

/** The Wasp's first assembly firing one laser from the right elbow while a
 * machine gun stays in the same arm. */
const MG = { id: 'mg', name: 'Machine Gun', location: 'RIGHT_ARM' };
const LASER = { id: 'laser', name: 'Medium Laser', location: 'RIGHT_ARM' };
function armFit(baked?: unknown, change: (r: IMountRecipe) => void = () => {}) {
  const r = wasp();
  if (baked !== undefined) (r.body as Body).baked = baked;
  const a = r.assemblies[0];
  (a as { occupants: unknown }).occupants = [
    { ...a.occupants[0], mountIds: ['laser'] },
  ];
  (a as { retained: string[] }).retained = ['mg'];
  change(r);
  return { r, a: r.assemblies[0] };
}
const gun = (extra: object = {}) => ({
  id: 'arm-gun',
  location: 'Right Arm',
  weapon: 'Machine Gun',
  shells: [{ shell: 5, triangles: 424 }],
  ...extra,
});
/** The same gun with no shell of its own, moulded into `shell`. */
const fusedGun = (shell: number) => ({
  id: 'arm-gun',
  location: 'Right Arm',
  weapon: 'Machine Gun',
  fused: { shell, note: 'Moulded into the arm' },
});

describe('baked weapons', () => {
  it('without a declaration a kept weapon at a replaced location is a partial fit, as before', () => {
    const { r, a } = armFit();
    expect(rosterErrors(r, a, [LASER, MG])).toEqual([
      'Assembly wsp-1: partial fit, mg stays at a replaced location',
    ]);
  });

  it('a declared baked weapon of that location and weapon accounts for it', () => {
    const { r, a } = armFit([gun()]);
    expect(recipeErrors(r, PROFILES)).toEqual([]);
    expect(rosterErrors(r, a, [LASER, MG])).toEqual([]);
    // Fused into a shell with no part of its own, noted.
    const fused = armFit([
      {
        id: 'arm-gun',
        location: 'Right Arm',
        weapon: 'Machine Gun',
        fused: { shell: 19, note: 'Moulded into the upper arm' },
      },
    ]);
    expect(recipeErrors(fused.r, PROFILES)).toEqual([]);
    expect(rosterErrors(fused.r, fused.a, [LASER, MG])).toEqual([]);
  });

  it('matches by location and weapon, and one baked weapon serves one stock weapon', () => {
    const other = armFit([gun({ weapon: 'Small Laser' })]);
    expect(rosterErrors(other.r, other.a, [LASER, MG])).toEqual([
      'Assembly wsp-1: partial fit, mg stays at a replaced location',
    ]);
    const elsewhere = armFit([gun({ location: 'Left Arm' })]);
    expect(rosterErrors(elsewhere.r, elsewhere.a, [LASER, MG])).toEqual([
      'Assembly wsp-1: partial fit, mg stays at a replaced location',
    ]);
    const twice = armFit([gun()], (r) => {
      (r.assemblies[0] as { retained: string[] }).retained = ['mg', 'mg2'];
    });
    expect(
      rosterErrors(twice.r, twice.a, [LASER, MG, { ...MG, id: 'mg2' }]),
    ).toEqual([
      'Assembly wsp-1: partial fit, mg2 stays at a replaced location',
    ]);
  });

  it('a kept weapon whose declared hardware the assembly removes is an error', () => {
    const removed = armFit([gun()], (r) => {
      (r.seats[0] as { remove?: unknown }).remove = [
        { shell: 5, triangles: 424 },
      ];
    });
    expect(rosterErrors(removed.r, removed.a, [LASER, MG])).toEqual([
      'Assembly wsp-1: mg is retained, but its baked hardware arm-gun is removed',
    ]);
    const fused = armFit([fusedGun(5)], (r) => {
      (r.seats[0] as { remove?: unknown }).remove = [
        { shell: 5, triangles: 424 },
      ];
    });
    expect(rosterErrors(fused.r, fused.a, [LASER, MG])).toEqual([
      'Assembly wsp-1: mg is retained, but its baked hardware arm-gun is removed',
    ]);
  });

  it('rejects malformed declarations', () => {
    const errors = (baked: unknown) =>
      recipeErrors(armFit(baked).r, PROFILES).join('\n');
    expect(errors([gun(), gun()])).toMatch(/Duplicate baked weapon arm-gun/);
    expect(errors([gun({ shells: [{ shell: 18, triangles: 674 }] })])).toMatch(
      /Baked weapon arm-gun: shell 18 is always removed/,
    );
    expect(errors([gun({ shells: [{ shell: 40, triangles: 1 }] })])).toMatch(
      /Baked weapon arm-gun: shell 40 is outside the print/,
    );
    expect(errors([gun({ location: 'Tail' })])).toMatch(
      /Baked weapon arm-gun: unknown location Tail/,
    );
    expect(() =>
      parseMountRecipe(
        armFit([gun({ fused: { shell: 1, note: 'x' } })]).r,
        PROFILES,
      ),
    ).toThrow();
  });
});

describe('cleared seats', () => {
  /** The Wasp plus a clearable left-torso seat with its own removal. */
  function clearable(
    seat: object = {},
    change: (r: IMountRecipe) => void = () => {},
  ) {
    const r = wasp();
    r.seats.push({
      ...r.seats[0],
      id: 'left-torso',
      location: 'Left Torso',
      fixtures: [],
      empty: { treatment: 'original' },
      clearable: true,
      remove: [{ shell: 5, triangles: 424 }],
      ...seat,
    } as never);
    change(r);
    return r;
  }
  const clearing = (r: IMountRecipe, i = 0, occupants?: unknown[]) => {
    const a = r.assemblies[i] as IAssembly & { cleared?: string[] };
    a.cleared = ['left-torso'];
    if (occupants) (a as { occupants: unknown }).occupants = occupants;
    return a;
  };

  it('an assembly may only clear, activating the seat removal and placing nothing', () => {
    const r = clearable({}, (x) => {
      x.seats[0].empty = { treatment: 'original' } as never;
      clearing(x, 0, []);
    });
    expect(recipeErrors(r, PROFILES)).toEqual([]);
    const a = r.assemblies[0];
    expect(assemblyPreparation(r, a)).toEqual({
      key: 'left-torso',
      seats: [r.seats[1]],
      remove: [...r.body.remove, { shell: 5, triangles: 424 }],
    });
    expect(resolvePlacements(r, a)).toEqual([
      {
        path: 'left-torso',
        cleared: true,
        mountIds: [],
        frame: r.seats[1].rest,
      },
    ]);
    // Clearing is covered by the approval digest.
    const kept = clearable();
    expect(
      placementDigest(resolvePlacements(kept, kept.assemblies[0])),
    ).not.toBe(
      placementDigest(
        resolvePlacements(
          clearable({}, (x) => clearing(x)),
          clearable({}, (x) => clearing(x)).assemblies[0],
        ),
      ),
    );
  });

  it('clears only a clearable seat with a removal, never one it occupies', () => {
    const errors = (seat: object, occupy = false) =>
      recipeErrors(
        clearable(seat, (x) => {
          const a = clearing(x);
          if (occupy)
            (a as { occupants: unknown[] }).occupants = [
              ...a.occupants,
              { seat: 'left-torso', module: 'laser.s2', mountIds: ['x'] },
            ];
        }),
        PROFILES,
      ).join('\n');
    expect(errors({ clearable: undefined })).toMatch(
      /Assembly wsp-1: seat left-torso is not clearable/,
    );
    expect(errors({ remove: undefined })).toMatch(
      /Seat left-torso: a clearable seat needs its own remove/,
    );
    expect(errors({}, true)).toMatch(
      /Assembly wsp-1: seat left-torso is both occupied and cleared/,
    );
    expect(
      recipeErrors(
        clearable({}, (x) => {
          (x.assemblies[0] as IAssembly & { cleared?: string[] }).cleared = [
            'nowhere',
          ];
        }),
        PROFILES,
      ).join('\n'),
    ).toMatch(/Assembly wsp-1: clears unknown seat nowhere/);
  });

  it('needs at least one occupied or cleared seat', () => {
    const r = clearable({}, (x) => {
      (x.assemblies[0] as { occupants: unknown }).occupants = [];
    });
    expect(recipeErrors(r, PROFILES).join('\n')).toMatch(
      /Assembly wsp-1: no occupied or cleared seat/,
    );
  });

  it('a cleared seat satisfies a required or covered seat and places no cover', () => {
    const required = clearable({ empty: { treatment: 'required' } }, (x) => {
      for (const [i] of x.assemblies.entries()) clearing(x, i);
    });
    expect(recipeErrors(required, PROFILES)).toEqual([]);
    const cover = clearable(
      { empty: { treatment: 'cover', carrier: 'plate' }, support: 5 },
      (x) => {
        x.body.supports.push({ shell: 5, triangles: 424 });
        x.carriers.push({
          ...x.carriers.find((c) => c.kind === 'fixture')!,
          id: 'plate',
          kind: 'cover',
        } as never);
        clearing(x);
      },
    );
    // Its own support goes with its removal, which is fine when cleared.
    expect(recipeErrors(cover, PROFILES)).toEqual([]);
    expect(
      resolvePlacements(cover, cover.assemblies[0]).find(
        (p) => p.path === 'left-torso',
      ),
    ).toMatchObject({ cleared: true });
  });

  it('a kept weapon at a cleared location needs its baked hardware declared', () => {
    const weapons = [
      { id: 'w-laser', name: 'Medium Laser', location: 'RIGHT_ARM' },
      { id: 'w-ml', name: 'Medium Laser', location: 'LEFT_TORSO' },
    ];
    const setup = (baked?: unknown) =>
      clearable({}, (x) => {
        if (baked) (x.body as Body).baked = baked;
        const a = clearing(x);
        (a as { occupants: unknown }).occupants = [
          { ...a.occupants[0], mountIds: ['w-laser'] },
        ];
        (a as { retained: string[] }).retained = ['w-ml'];
      });
    const plain = setup();
    expect(rosterErrors(plain, plain.assemblies[0], weapons)).toEqual([
      'Assembly wsp-1: w-ml is retained, but its print hardware at Left Torso is removed',
    ]);
    const declared = setup([
      {
        id: 'lt-laser',
        location: 'Left Torso',
        weapon: 'Medium Laser',
        shells: [{ shell: 7, triangles: 1 }],
      },
    ]);
    expect(recipeErrors(declared, PROFILES)).toEqual([]);
    expect(rosterErrors(declared, declared.assemblies[0], weapons)).toEqual([]);
  });
});

describe('stripping a synthetic print', () => {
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
  const recipe = (baked: unknown) => {
    const r = wasp();
    r.body = {
      ...r.body,
      source: { ...r.body.source, sha256: sha, shells: 3, triangles: 4 },
      remove: [{ shell: 2, triangles: 2, last: true }],
      supports: [{ shell: 1, triangles: 1 }],
    };
    (r.body as Body).baked = baked;
    return r;
  };

  it('fails loudly when a baked shell changed', () => {
    expect([
      ...stripSource(
        recipe([gun({ shells: [{ shell: 0, triangles: 1 }] })]),
        source,
      ),
    ]).toEqual([0, 1, 2, 3, 4, 5]);
    expect(() =>
      stripSource(
        recipe([gun({ shells: [{ shell: 0, triangles: 2 }] })]),
        source,
      ),
    ).toThrow('Shell 0 triangles changed: 1');
    expect(() => stripSource(recipe([fusedGun(3)]), source)).toThrow(
      'Baked weapon arm-gun is fused into missing shell 3',
    );
  });
});
