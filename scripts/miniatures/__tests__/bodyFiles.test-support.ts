/**
 * The STL files of sculpted bodies are in the models repository, not here.
 * A test of a real body reads its file from the folder named in
 * MEKSTATION_MINIATURE_BODIES and is skipped when it is not there. With
 * MEKSTATION_REQUIRE_MODELS=1 a missing or changed file is an error.
 */
import { readFileSync } from 'node:fs';

import type { IPart } from '../bodies/mesh';
import type { IIndexedMesh } from '../stl';

import { splitParts, type ISculptedBody } from '../bodies/sculpted';
import { SCULPTED } from '../bodies/sculptedBodies';
import { findSourceFiles } from '../sourceFiles';
import { readStl } from '../stl';

/** Where the pinned STL of `body` is, or undefined when a test may skip it. */
export function bodyFile(
  body: ISculptedBody,
  // Read by name: the jest-dom skip list refuses process.env as a whole.
  env: Readonly<Record<string, string | undefined>> = {
    MEKSTATION_MINIATURE_BODIES: process.env.MEKSTATION_MINIATURE_BODIES,
    MEKSTATION_REQUIRE_MODELS: process.env.MEKSTATION_REQUIRE_MODELS,
  },
): string | undefined {
  try {
    const folder = env.MEKSTATION_MINIATURE_BODIES;
    if (!folder)
      throw Error(
        'Set MEKSTATION_MINIATURE_BODIES to the bodies folder of the models repository',
      );
    return findSourceFiles([folder], [body]).get(body.sha256);
  } catch (error) {
    if (env.MEKSTATION_REQUIRE_MODELS === '1') throw error;
    return undefined;
  }
}

export interface IBodyUnderTest {
  readonly body: ISculptedBody;
  readonly file: string;
  /** The STL as the converter reads it. */
  readonly raw: IIndexedMesh;
  readonly parts: readonly IPart[];
}

/** `describe` for tests that need the real STL of one sculpted body. */
export function describeBody(
  name: string,
  tests: (loaded: IBodyUnderTest) => void,
): void {
  const body = SCULPTED[name];
  const file = bodyFile(body);
  if (file === undefined) {
    describe.skip(name + ' body', () => it.todo('needs the STL of ' + name));
    return;
  }
  const raw = readStl(readFileSync(file));
  describe(name + ' body', () =>
    tests({ body, file, raw, parts: splitParts(body, raw) }),
  );
}
