/**
 * Finds hardware in the way of the jets of a body.
 * @spec docs/miniature-weapon-mounts.md
 */
import { Box3, Triangle, Vector3 } from 'three';

import type { IMiniatureSurface } from '@/components/gameplay/miniatureAssets/format';

import { groupBounds } from '@/components/gameplay/miniatureAssets/surfaces';
import { MechPartGroup as G } from '@/components/gameplay/tabletop/mechKitParts';

import type { Vec3 } from '../bodies/mesh';

import { hasFaces } from './meshRays.test-support';

/** One outlet, in the units of a body 100 high. Each model keeps its own, and
 * its body test compares them with the STL. */
export interface IJet {
  /** The part of the body it is in. */
  readonly part: string;
  /** The middle of the open end. */
  readonly middle: Vec3;
  /** Which way it blows. */
  readonly out: Vec3;
  /** How far the open end reaches sideways, and across that. */
  readonly half: readonly [number, number];
  /** How long the way out has to stay free. */
  readonly reach: number;
}

/** From the soles to the highest tip. */
export function bodyHeight(surfaces: readonly IMiniatureSurface[]): number {
  const [upper, lower] = [G.Upper, G.Lower].map((g) =>
    groupBounds(surfaces, g),
  );
  if (!upper.has || !lower.has) throw Error('The body has no top or no legs');
  return upper.hi[2] - lower.lo[2];
}

/** Names the jets of a body which some hardware blocks. A box of free travel
 * lies behind each outlet. Whole faces are checked, as a long barrel can cross
 * the box between its corners. */
export function jetPaths(
  jets: readonly IJet[],
  surfaces: readonly IMiniatureSurface[],
): (hardware: readonly IMiniatureSurface[]) => string[] {
  if (!jets.length) throw Error('No jets to keep clear');
  const scale = bodyHeight(surfaces) / 100;
  const triangle = new Triangle();
  const paths = jets.map(({ part, middle, out, half, reach }) => {
    const [w, h] = half.map((v) => v * scale);
    if (!(w > 0 && h > 0 && reach > 0)) throw Error(`${part} has no size`);
    const plume = new Box3(
      new Vector3(-w, -h, 0),
      new Vector3(w, h, reach * scale),
    );
    const origin = new Vector3(...middle).multiplyScalar(scale);
    const axis = new Vector3(...out).normalize();
    const right = new Vector3()
      .crossVectors(axis, new Vector3(0, 0, 1))
      .normalize();
    const up = new Vector3().crossVectors(axis, right);
    const blocks = ({ positions, indices }: IMiniatureSurface) => {
      const project = (p: Vector3, i: number) => {
        p.fromArray(positions, indices[i] * 3).sub(origin);
        p.set(right.dot(p), up.dot(p), axis.dot(p));
      };
      for (let i = 0; i < indices.length; i += 3) {
        project(triangle.a, i);
        project(triangle.b, i + 1);
        project(triangle.c, i + 2);
        if (plume.intersectsTriangle(triangle)) return true;
      }
      return false;
    };
    return { part, blocks };
  });
  return (hardware) => {
    if (!hasFaces(hardware)) throw Error('No hardware to look for in the jets');
    return paths
      .filter(({ blocks }) => hardware.some(blocks))
      .map(({ part }) => part);
  };
}
