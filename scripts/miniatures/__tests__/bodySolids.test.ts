/** Check unarmed bodies at their actual display scale, after the GLB round trip.
 * @spec docs/miniature-weapon-mounts.md */
import type { MiniatureLevel } from '@/components/gameplay/miniatureAssets/format';

import { decodeBody } from '@/components/gameplay/miniatureAssets/decode';

import type { IPinnedInput } from '../sourceFiles';
import type { IIndexedMesh } from '../stl';

import { attachedGroups } from '../bodies/attach';
import { BODIES } from '../bodies/build';
import { isSolid } from '../bodies/measure';
import { fromIndexed } from '../bodies/mesh';
import { encodeStl } from '../bodies/stlFile';
import { prepareSculpture, TRIANGLE_TARGETS } from '../convert';
import { encodeMiniature } from '../encode';
import { modelTreatment, type IRecipe } from '../recipes';
import { enumerateShells } from '../sourceShells';
import { readStl } from '../stl';
import { describeBody } from './bodyFiles.test-support';

function checkBody(
  raw: IIndexedMesh,
  { original, sha256 }: IPinnedInput,
  id: string,
  tons: number,
  waist: number,
  levels: readonly MiniatureLevel[],
  pivot?: readonly [number, number],
): void {
  const entry = { id, name: id, original, sha256 };
  const row: IRecipe = {
    referenceId: id,
    sourceId: id,
    source: { title: '', author: '', listing: '', license: '' },
    treatment: {
      forward: '+y',
      waist,
      cockpit: [0, 0, 90, 5, 5],
      pivot: pivot && [...pivot],
      useSourceOrigin: !pivot,
    },
    models: [entry],
  };
  const profile = modelTreatment(row, tons, entry);
  const count = enumerateShells(raw.positions, raw.indices).length;
  it.each(levels)(
    '%s keeps every source shell attached, closed and facing out',
    async (level) => {
      const target = TRIANGLE_TARGETS[level];
      const surfaces = await prepareSculpture(raw, profile, target);
      const identity = { id, sourceHash: sha256, level };
      const bytes = encodeMiniature(surfaces, { ...identity, credit: id });
      const decoded = decodeBody(bytes, identity);
      const mesh = decoded.surfaces.flatMap(fromIndexed);
      expect(mesh.length).toBeLessThanOrEqual(target);
      const groups = attachedGroups(mesh);
      expect(groups.map((g) => g.length)).toEqual([count]);
      expect(
        groups[0].filter((s) => !isSolid(s.mesh)).map((s) => s.lo),
      ).toEqual([]);
    },
    30000,
  );
}

describeBody('griffin', ({ raw, body }) =>
  checkBody(raw, body, 'griffin-original', 55, 54, ['board', 'studio']),
);
describeBody('vindicator', ({ raw, body }) =>
  checkBody(raw, body, 'vindicator-original', 45, 57.98, ['board', 'studio']),
);
describeBody('phoenixhawk', ({ raw, body }) =>
  checkBody(
    raw,
    body,
    'phoenix-hawk-original',
    45,
    62,
    ['board', 'studio'],
    [0.005, 2.876],
  ),
);
describeBody('enforcer', ({ raw, body }) =>
  checkBody(raw, body, 'enforcer-original', 50, 60.5, ['board']),
);
describeBody('hatchetman', ({ raw, body }) =>
  checkBody(raw, body, 'hatchetman-original', 45, 62, ['board']),
);

for (const [name, original, tons, waist, pivot] of [
  ['commando', 'Commando-COM-2D.stl', 25, 51],
  ['rifleman', 'Rifleman-RFL-3N.stl', 60, 61.85, [0, -2.3]],
  ['spider', 'Spider-SDR-5V.stl', 30, 55.12, [0.78, -0.928]],
] as const) {
  describe(name + ' body', () => {
    const parts = BODIES[name].make(new Map());
    const { bytes, sha256 } = encodeStl(parts.flatMap((p) => p.mesh));
    checkBody(
      readStl(bytes),
      { original, sha256 },
      name + '-original',
      tons,
      waist,
      ['board'],
      pivot,
    );
  });
}
