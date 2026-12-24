/** @spec docs/miniature-weapon-mounts.md */
import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, repeatedParts } from '../bodies/build';
import { bounds, check } from '../bodies/measure';
import { encodeStl } from '../bodies/stlFile';
import { separateWeapons, written } from './bodyShapes.test-support';

describe('Hunchback, original body', () => {
  const build = () => BODIES.hunchback.make(new Map());
  it('requires no print and stands squarely in the gallery frame', () => {
    expect(BODIES.hunchback).toBeDefined();
    const { lo, hi } = bounds(written(build().flatMap((p) => p.mesh)));
    expect([lo[0], hi[0], lo[2], hi[2]]).toEqual([-44, 44, 0, 100]);
  });
  it('has one connected, closed body with each forearm laser removable', () => {
    const parts = build();
    expect(brokenParts(parts)).toEqual([]);
    expect(repeatedParts(parts)).toEqual([]);
    const body = written(parts.flatMap((p) => p.mesh));
    expect(check(body).open).toBe(0);
    expect(attachedGroups(body)).toHaveLength(1);
    expect(separateWeapons(parts)).toEqual([
      'WEAPON-laser-left',
      'WEAPON-laser-right',
    ]);
  });
  it('leaves the main socket flat for both the cannon and the launcher variants', () => {
    const parts = build();
    const port = parts.find((p) => p.name === 'mantlet-door')!;
    const { lo, hi } = bounds(port.mesh);
    expect(hi[0] - lo[0]).toBeCloseTo(10.8, 5);
    expect(hi[2] - lo[2]).toBeCloseTo(9.1, 5);
    const front = Math.max(
      ...parts
        .flatMap((p) => p.mesh.flat())
        .filter(([x, , z]) => x > 14 && x < 26.4 && z > 84)
        .map(([, y]) => y),
    );
    expect(front).toBeCloseTo(17, 5);
  });
  it('keeps the cab inside the cut defined by both windows and the collars outside', () => {
    const parts = build();
    const extent = (name: string) =>
      bounds(parts.find((p) => p.name === name)!.mesh);
    expect(extent('scope-glass').lo[0]).toBeCloseTo(-8.75);
    expect(extent('visor').hi[0]).toBeCloseTo(8.75);
    expect(extent('visor').lo[2]).toBeCloseTo(78.6);
    expect(extent('cab').lo[2]).toBeGreaterThan(74.6);
    expect(extent('cab').hi[0]).toBeLessThan(10.75);
    expect(extent('left-collar').hi[0]).toBeLessThan(-10.75);
    expect(extent('hump-root').lo[0]).toBeGreaterThan(10.75);
    expect(extent('hump-root').hi[2]).toBeLessThanOrEqual(84);
  });
  it('writes the same STL from the shared builder', () => {
    expect(encodeStl(build().flatMap((p) => p.mesh)).sha256).toBe(
      'b0298816ee85aa31eb30f949d41384d092ec8bbc79fad802aff79239681ee145',
    );
  });
});
