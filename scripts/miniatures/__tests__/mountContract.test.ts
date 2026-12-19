/**
 * Connection math and contract validation for weapon mounts. No prints.
 * @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md
 */
import { orient } from '@/components/gameplay/tabletop/mechMeshGround';

import { BODY_DIRECTORY, PROFILES, readBodyRecipe } from '../mounts/bodies';
import {
  applyFrame,
  approvalErrors,
  childFrame,
  childToBody,
  composeFrames,
  determinant,
  frameErrors,
  frameFromMatrix,
  IDENTITY_FRAME,
  invertFrame,
  isFrame,
  isMountRecipe,
  moduleToParent,
  mountRecipeSchema,
  recipeErrors,
  rotation,
  seatTilt,
  type IFrame,
  type IMountRecipe,
  type Vec3,
} from '../mounts/contract';

const wasp = () => readBodyRecipe(BODY_DIRECTORY + '/wasp-wsp-1l.json');
const clone = (r: IMountRecipe) =>
  JSON.parse(JSON.stringify(r)) as IMountRecipe;
const close = (a: readonly number[], b: readonly number[], digits = 10) =>
  a.forEach((v, i) => expect(v).toBeCloseTo(b[i], digits));
const errorsOf = (value: unknown) => {
  const parsed = mountRecipeSchema.safeParse(value);
  return parsed.success
    ? [...recipeErrors(parsed.data, PROFILES), ...approvalErrors(parsed.data)]
    : [
        'schema: ' +
          parsed.error.issues
            .map((i) => i.path.join('.') + ' ' + i.message)
            .join('; '),
      ];
};

describe('connection math', () => {
  const seat: IFrame = wasp().seats[0].rest;

  it('builds R = [forward × up, forward, up] with determinant +1', () => {
    const R = rotation(seat);
    expect(determinant(R)).toBeCloseTo(1, 12);
    close(R[1], seat.forward, 15);
    close(R[2], seat.up, 15);
  });

  it('places points as origin + scale × R × p, matching the shared orient', () => {
    const tilt = seatTilt(wasp().seats[0]);
    for (const p of [
      [1, 0, 0],
      [0.3, -2, 5],
      [-4, 1.5, 0.25],
    ] as Vec3[]) {
      const viaOrient = orient(
        [...p],
        tilt as Parameters<typeof orient>[1],
      ).map((v, k) => seat.origin[k] + v * seat.scale);
      close(applyFrame(seat, p), viaOrient, 12);
    }
  });

  it('resolves the WSP-3S lower child to the worked example', () => {
    const child = wasp().carriers.find((c) => c.id === 'twin-yoke')!.seats![0];
    const plug = IDENTITY_FRAME; // origin-centred +Y, +Z module
    const resolved = childToBody(
      IDENTITY_FRAME,
      moduleToParent(seat, plug),
      childFrame(child),
    );
    close(resolved.origin, [13.6326, 3.4533, 27.52], 4);
    expect(resolved.scale).toBeCloseTo(1.2056, 4);
    // The child factor scales the weapon, never its offset.
    close(
      composeFrames(seat, childFrame(child)).origin,
      applyFrame(seat, child.offset),
      12,
    );
  });

  it('inverts and composes frames', () => {
    const roundTrip = composeFrames(seat, invertFrame(seat));
    close(roundTrip.origin, [0, 0, 0], 10);
    close(roundTrip.forward, [0, 1, 0], 12);
    close(roundTrip.up, [0, 0, 1], 12);
    expect(roundTrip.scale).toBeCloseTo(1, 12);
  });

  it('accepts a uniform proper transform and rejects reflections, stretching and skew', () => {
    const R = rotation(seat).map((c) => c.map((v) => v * 2)) as unknown as [
      Vec3,
      Vec3,
      Vec3,
    ];
    expect(frameFromMatrix(R, [1, 2, 3]).scale).toBeCloseTo(2, 12);
    const mirrored: [Vec3, Vec3, Vec3] = [
      [-2, 0, 0],
      [0, 2, 0],
      [0, 0, 2],
    ];
    expect(() => frameFromMatrix(mirrored, [0, 0, 0])).toThrow('Reflection');
    const stretched: [Vec3, Vec3, Vec3] = [
      [1, 0, 0],
      [0, 1, 0],
      [0, 0, 2],
    ];
    expect(() => frameFromMatrix(stretched, [0, 0, 0])).toThrow(
      'Non-uniform scale',
    );
    const skewed: [Vec3, Vec3, Vec3] = [
      [1, 0, 0],
      [0.6, 0.8, 0],
      [0, 0, 1],
    ];
    expect(() => frameFromMatrix(skewed, [0, 0, 0])).toThrow('Skewed');
  });

  it('rejects invalid frames', () => {
    expect(isFrame(seat)).toBe(true);
    expect(frameErrors({ ...seat, origin: [NaN, 0, 0] })).toEqual([
      'Non-finite frame value',
    ]);
    expect(isFrame({ ...seat, scale: Infinity })).toBe(false);
    expect(isFrame({ ...seat, scale: 0 })).toBe(false);
    expect(isFrame({ ...seat, scale: -1 })).toBe(false);
    expect(isFrame({ ...seat, scale: [1, 1, 2] })).toBe(false);
    expect(frameErrors({ ...seat, forward: [0, 2, 0] })).toContain(
      'Forward is not a unit vector',
    );
    expect(
      frameErrors({ ...seat, up: [0, Math.SQRT1_2, Math.SQRT1_2] }),
    ).toContain('Forward and up are not perpendicular');
  });
});

describe('contract validation', () => {
  it('accepts the reviewed Wasp recipe', () => {
    expect(errorsOf(wasp())).toEqual([]);
    expect(isMountRecipe(wasp(), PROFILES)).toBe(true);
  });

  it('rejects an unknown connection version', () => {
    expect(errorsOf({ ...wasp(), connectionVersion: 2 })[0]).toMatch(
      /^schema: connectionVersion/,
    );
  });

  it('rejects an unknown profile or revision', () => {
    const r = clone(wasp());
    (r.seats[0].profile as { revision: number }).revision = 2;
    expect(errorsOf(r).join('\n')).toMatch(
      /Seat right-elbow: unknown profile weapon-plug@2/,
    );
    const s = clone(wasp());
    (s.carriers[1].plug as { id: string }).id = 'shoulder-bearing';
    expect(errorsOf(s).join('\n')).toMatch(
      /unknown profile shoulder-bearing@1/,
    );
  });

  it('rejects a reflected (negative) or non-uniform child scale', () => {
    const r = clone(wasp()) as unknown as {
      carriers: { seats?: { factor: unknown }[] }[];
    };
    r.carriers[1].seats![0].factor = -0.74;
    expect(errorsOf(r)[0]).toMatch(/^schema: carriers\.1\.seats\.0\.factor/);
    r.carriers[1].seats![0].factor = [0.74, 0.74, 0.8];
    expect(errorsOf(r)[0]).toMatch(/^schema: carriers\.1\.seats\.0\.factor/);
  });

  it('rejects a non-finite value', () => {
    const r = clone(wasp()) as unknown as {
      seats: { source: { roll: number } }[];
    };
    r.seats[0].source.roll = Infinity;
    expect(errorsOf(r)[0]).toMatch(/^schema: seats\.0\.source\.roll/);
  });

  it('rejects rest axes that do not follow the measured tilt', () => {
    const r = clone(wasp());
    (r.seats[0].source as { roll: number }).roll = -15;
    expect(errorsOf(r).join('\n')).toMatch(/rest axes do not match/);
  });

  it('rejects a child shifted by 0.125 local units', () => {
    const r = clone(wasp());
    const offset = r.carriers[1].seats![0].offset as number[];
    offset[2] += 0.125;
    expect(errorsOf(r).join('\n')).toMatch(
      /Approval 3s: placements changed since review/,
    );
    expect(isMountRecipe(r, PROFILES)).toBe(false);
  });

  it('rejects a reused mount ID', () => {
    const r = clone(wasp());
    const children = r.assemblies[2].occupants[0].children as unknown as {
      mountIds: string[];
    }[];
    children[1].mountIds = [...children[0].mountIds];
    expect(errorsOf(r).join('\n')).toMatch(
      /mount ID used twice wasp-wsp-3s-er-medium-laser-1/,
    );
  });

  it('rejects a seat with two occupants', () => {
    const r = clone(wasp());
    const occupants = r.assemblies[0].occupants as unknown[];
    occupants.push({
      seat: 'right-elbow',
      module: 'pulse.s2',
      mountIds: ['extra-1'],
    });
    expect(errorsOf(r).join('\n')).toMatch(
      /seat with two occupants right-elbow/,
    );
  });

  it('rejects an undeclared empty port', () => {
    const r = clone(wasp());
    (r.assemblies[2].occupants[0].children as unknown[]).pop();
    expect(errorsOf(r).join('\n')).toMatch(
      /undeclared empty port right-elbow\/upper/,
    );
  });

  it('rejects a carrier cycle', () => {
    const r = clone(wasp());
    (r.carriers[1].seats![1].allowed as string[]).push('twin-yoke');
    const children = r.assemblies[2].occupants[0].children as unknown[];
    children[1] = { seat: 'upper', carrier: 'twin-yoke', children: [] };
    expect(errorsOf(r).join('\n')).toMatch(/schema|carrier cycle/);
    children[1] = {
      seat: 'upper',
      carrier: 'twin-yoke',
      children: [{ seat: 'lower', module: 'laser.er.s2', mountIds: ['x-1'] }],
    };
    expect(errorsOf(r).join('\n')).toMatch(
      /carrier cycle at right-elbow\/upper/,
    );
  });

  it('rejects an occupant the seat does not allow or a mismatched plug', () => {
    const r = clone(wasp());
    (r.assemblies[0].occupants[0] as { module: string }).module = 'gauss.s2';
    expect(errorsOf(r).join('\n')).toMatch(
      /gauss\.s2 is not allowed at right-elbow/,
    );
  });
});
