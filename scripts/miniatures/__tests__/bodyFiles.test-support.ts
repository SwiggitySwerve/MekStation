/**
 * @spec docs/miniature-weapon-mounts.md
 * Use the local builder for procedural bodies. The models repository holds
 * the other body STLs.
 * A test of a real body reads its file from the folder named in
 * MEKSTATION_MINIATURE_BODIES. It is skipped when that is not set, unless
 * MEKSTATION_REQUIRE_MODELS=1. A folder without the pinned file is an error.
 */
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import type { IPart } from '../bodies/mesh';
import type { IIndexedMesh } from '../stl';

import { attachedGroups } from '../bodies/attach';
import { BODIES, brokenParts, buildBody, repeatedParts } from '../bodies/build';
import { bounds, check } from '../bodies/measure';
import { splitParts, type ISculptedBody } from '../bodies/sculpted';
import { SCULPTED } from '../bodies/sculptedBodies';
import { encodeStl } from '../bodies/stlFile';
import { findSourceFiles } from '../sourceFiles';
import { readStl } from '../stl';
import { sharedPlanes } from './bodySurface.test-support';

/** Where the pinned STL of `body` is, or undefined when a test may skip it. */
export function bodyFile(
  body: ISculptedBody,
  // Read by name: the jest-dom skip list refuses process.env as a whole.
  env: Readonly<Record<string, string | undefined>> = {
    MEKSTATION_MINIATURE_BODIES: process.env.MEKSTATION_MINIATURE_BODIES,
    MEKSTATION_REQUIRE_MODELS: process.env.MEKSTATION_REQUIRE_MODELS,
  },
): string | undefined {
  const folder = env.MEKSTATION_MINIATURE_BODIES;
  if (folder) return findSourceFiles([folder], [body]).get(body.sha256);
  if (env.MEKSTATION_REQUIRE_MODELS === '1')
    throw Error(
      'Set MEKSTATION_MINIATURE_BODIES to the bodies folder of the models repository',
    );
  return undefined;
}

export interface IBodyUnderTest {
  readonly body: ISculptedBody;
  /** The pinned STL. A body that code here builds has none. */
  readonly file?: string;
  /** The STL as the converter reads it. */
  readonly raw: IIndexedMesh;
  readonly parts: readonly IPart[];
}

/** `describe` for tests of one real body: its pinned STL, or what the code here
 * builds. */
export function describeBody(
  name: string,
  tests: (loaded: IBodyUnderTest) => void,
): void {
  const body = SCULPTED[name];
  const { inputs, make } = BODIES[name];
  const file = inputs && bodyFile(body);
  if (inputs && file === undefined) {
    describe.skip(name + ' body', () => it.todo('needs the STL of ' + name));
    return;
  }
  const raw = readStl(
    file === undefined
      ? encodeStl(make(new Map()).flatMap((p) => p.mesh)).bytes
      : readFileSync(file),
  );
  describe(name + ' body', () =>
    tests({ body, file, raw, parts: splitParts(body, raw) }),
  );
}

/** Check the actual sculpt and the app's parts.json. The undersides of the
 * feet are hidden against the ground. A sculpt can opt into checking them too. */
export function describeSoundBody(
  name: string,
  list: unknown,
  { ignoreGround = true }: { readonly ignoreGround?: boolean } = {},
): void {
  describeBody(name, ({ body, file, parts }) => {
    if (!file) throw Error('Expected a pinned STL for ' + name);
    const mesh = parts.flatMap((p) => p.mesh);

    it('has the same list of parts as the models repository', () => {
      const own = readFileSync(join(dirname(file), 'parts.json'), 'utf8');
      expect(JSON.parse(own)).toEqual(list);
    });

    it('is one connected body of closed solids with no doubled faces', () => {
      expect(brokenParts(parts)).toEqual([]);
      expect(repeatedParts(parts)).toEqual([]);
      expect(check(mesh).open).toBe(0);
      expect(attachedGroups(mesh)).toHaveLength(1);
    });

    it('stands on the ground, 100 high', () => {
      expect(bounds(mesh).lo[2]).toBeCloseTo(0, 4);
      expect(bounds(mesh).hi[2]).toBeCloseTo(100, 4);
    });

    it('keeps different paints off the same visible plane', () => {
      expect(sharedPlanes({ body, parts }, { ignoreGround })).toEqual([]);
    });

    it('comes back from the body builder with the same bytes', () => {
      const dir = mkdtempSync(join(tmpdir(), 'body-'));
      try {
        const path = join(dir, 'built.stl');
        buildBody(name, path, [file], BODIES);
        expect(readFileSync(path).equals(readFileSync(file))).toBe(true);
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
}
