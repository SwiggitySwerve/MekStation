import { createHash } from 'node:crypto';
import { closeSync, openSync, readFileSync, readSync } from 'node:fs';

import type { IMiniaturePack } from '@/components/gameplay/miniatureAssets/pack';

import { itWithModels } from '@/components/gameplay/miniatureAssets/__tests__/modelFiles.test-support';
import { decodeMiniature } from '@/components/gameplay/miniatureAssets/decode';
import {
  MechPartGroup as G,
  MechPartMaterial as M,
} from '@/components/gameplay/tabletop/mechKitParts';
import { workshopEntries } from '@/pages-modules/gameplay/miniatureWorkshopCatalog';

import { build } from '../build';
import {
  readRecipes,
  checkRecipes,
  modelTreatment,
  type IRecipe,
} from '../recipes';

// No source file is at hand here, so a build which starts to convert fails on
// reading one.
jest.mock('../sourceFiles', () => ({ findSourceFiles: () => new Map() }));

const readPack = (): IMiniaturePack =>
  JSON.parse(readFileSync('public/miniatures/manifest.json', 'utf8'));

/** Decodes the released file of one level and measures the model's height. */
function readLevel(
  asset: IMiniaturePack['bodies'][number]['models'][number],
  level: 'board' | 'studio',
) {
  const file = readFileSync(
    'public/miniatures/' + asset.id + '.' + level + '.glb',
  );
  const parts = decodeMiniature(new Uint8Array(file).buffer, {
    ...asset,
    level,
  });
  const height = Math.max(...parts.map((p) => p.center[2] + p.size[2] / 2));
  return { parts, height };
}

it('aligns each MetroMech pose to the same forward heading without changing its siblings', () => {
  const row = readRecipes().find((r) =>
    r.models.some((m) => m.id === 'urbanmech-metro-1'),
  )!;
  expect(row).toBeDefined();
  const frames = row.models.map((entry) => modelTreatment(row, 30, entry));
  expect(frames.map((f) => f.yaw ?? 0)).toEqual([0, -35, -26.7, 1.3]);
  expect(frames.every((f) => f.forward === '-x')).toBe(true);
  expect(row.treatment.yaw ?? 0).toBe(0);
});

it('rejects an unrelated design in a body and two defaults for the same body', () => {
  const models = readRecipes();
  const atlas = models.find((m) => m.referenceId === 'atlas-as7-d')!;
  expect(atlas.models[0].original).toBe('BT_Atlas_R3_Sarna_net.stl');
  const roster = workshopEntries();
  expect(() => checkRecipes(models, roster)).not.toThrow();
  const changed: IRecipe = {
    ...atlas,
    models: [{ ...atlas.models[0], designId: 'locust-lct-1v' }],
  };
  expect(() => checkRecipes([changed], roster)).toThrow(/design/i);
  expect(() =>
    checkRecipes(
      [
        { ...atlas, default: atlas.models[0].id },
        {
          ...atlas,
          default: 'test-copy',
          models: [{ ...atlas.models[0], id: 'test-copy' }],
        },
      ],
      roster,
    ),
  ).toThrow(/default/i);
});
it('indexes the current canonical roster and every conversion without modifying stock records', () => {
  const pack = readPack();
  const roster = new Map(workshopEntries().map((entry) => [entry.id, entry]));
  const all = readRecipes().flatMap((r) => r.models);
  const models = pack.bodies.flatMap((body) => body.models);
  expect(models.map((m) => m.id).sort()).toEqual(all.map((m) => m.id).sort());
  expect(new Set(models.map((m) => m.id)).size).toEqual(models.length);
  for (const body of pack.bodies) {
    const current = roster.get(body.referenceId)!;
    expect(body.tonnage).toBe(current.tonnage);
    expect(body.variantIds).toEqual(current.variantIds);
    expect(body.models.map((m) => m.id)).toContain(body.defaultModel);
    for (const model of body.models) {
      const origin = all.find((m) => m.id === model.id)!;
      expect(model.sourceHash).toEqual(origin.sha256);
      expect(model.armorHash).toBe(origin.stockArmor);
      expect(pack.sources[model.source].license).toMatch(
        /^https:\/\/creativecommons\.org\//,
      );
      expect(model.original).toBe(origin.original);
      expect(model.designId).toBe(origin.designId);
    }
  }
});
itWithModels.each(['board', 'studio'] as const)(
  'keeps the %s knee assemblies and planted feet on the base when the torso turns',
  (level) => {
    const pack = readPack();
    // Each print has a different clear space between its hanging weapons.
    // For Malice the lower side panels are leg armour.
    const clearances: Record<string, number> = {
      'arctic-fox-af1a': 0.23,
      'avalanche-avl-1ob': 0.23,
      'argus-ags-2d': 0.23,
      'coyotl-prime': 0.23,
      'pouncer-prime': 0.23,
      'shadow-cat-iii-b': 0.23,
      'wendigo-prime': 0.23,
      'wendigo-vp-prime': 0.23,
      'hitotsume-kozo-hkz-1f': 0.2,
      'whitworth-pose-1': 0.23,
      'whitworth-pose-2': 0.23,
      'shiro-sh-2p': 0.17,
      'malice-mal-yz': 0.4,
    };
    const assets = pack.bodies.flatMap((b) => b.models);
    const misplaced: string[] = [];
    for (const [id, inboard] of Object.entries(clearances)) {
      const asset = assets.find((m) => m.id === id);
      if (!asset) {
        misplaced.push(id + ' missing');
        continue;
      }
      const { parts, height } = readLevel(asset, level);
      const waist = Math.max(
        ...parts
          .filter((p) => p.group === G.Lower)
          .map((p) => p.center[2] + p.size[2] / 2),
      );
      // The outer weapons of these prints can dip past the waist. Only
      // hips and knees occupy the inner column below the bearing.
      for (const p of parts) {
        if (p.group !== G.Upper) continue;
        const v = p.skin.positions;
        for (let i = 0; i < v.length; i += 3) {
          const x = Math.abs(p.center[0] + p.size[0] * v[i]) / height;
          const z = (p.center[2] + p.size[2] * v[i + 2]) / height;
          if (z < 0.035 || (x < inboard && z < waist / height - 0.055)) {
            misplaced.push(id);
            break;
          }
        }
      }
    }
    expect([...new Set(misplaced)]).toEqual([]);
  },
);
itWithModels.each(['board', 'studio'] as const)(
  'keeps the ground-length blade on Shiro 1V separate from both %s ankles',
  (level) => {
    const pack = readPack();
    const asset = pack.bodies
      .flatMap((b) => b.models)
      .find((m) => m.id === 'shiro-sh-1v')!;
    const { parts, height } = readLevel(asset, level);
    // The trailing end of the polearm touches the floor on the positive-X
    // side. Nothing on the other side below knee height should turn.
    const low: number[] = [];
    for (const p of parts) {
      if (p.group !== G.Upper) continue;
      const v = p.skin.positions;
      for (let i = 0; i < v.length; i += 3) {
        const z = (p.center[2] + p.size[2] * v[i + 2]) / height;
        if (z < 0.17) low.push((p.center[0] + p.size[0] * v[i]) / height);
      }
    }
    expect(low.length).toBeGreaterThan(0);
    expect(Math.min(...low)).toBeGreaterThan(0.15);
  },
);
itWithModels.each(['board', 'studio'] as const)(
  'loads the supplied Atlas %s with its original hash and distinct skull, visor and armor',
  (level) => {
    const pack = readPack();
    const atlas = pack.bodies.find((b) => b.referenceId === 'atlas-as7-d')!
      .models[0];
    const file = readFileSync(
      'public/miniatures/' + atlas.id + '.' + level + '.glb',
    );
    expect(atlas.sourceHash).toBe(
      '9138a55a2a9ac6e65413ed05146c4ddd8c398c19722996d263160fe88347a810',
    );
    expect(createHash('sha256').update(file).digest('hex')).toBe(
      atlas[level].sha256,
    );
    const mesh = decodeMiniature(new Uint8Array(file).buffer, {
      ...atlas,
      level,
    });
    const materials = mesh.map((p) => p.material);
    expect(materials).toEqual(
      expect.arrayContaining([M.Armor, M.Eye, M.Helmet, M.Weapon, M.Frame]),
    );
    expect(
      mesh.reduce((count, p) => count + p.skin.indices.length / 3, 0),
    ).toEqual(atlas[level].triangles);
  },
);

/** The copyright line of a GLB, read without its mesh. */
function headerCopyright(path: string): string {
  const file = openSync(path, 'r');
  try {
    const head = Buffer.alloc(20);
    readSync(file, head, 0, 20, 0);
    const json = Buffer.alloc(head.readUInt32LE(12));
    readSync(file, json, 0, json.length, 20);
    return JSON.parse(json.toString('utf8')).asset.copyright;
  } finally {
    closeSync(file);
  }
}

itWithModels(
  'ends each model file’s credit with the adaptation sentence, or with the note for MekStation’s own work',
  () => {
    const pack = readPack();
    const wrong: string[] = [];
    for (const model of pack.bodies.flatMap((body) => body.models)) {
      const source = pack.sources[model.source];
      for (const level of ['board', 'studio']) {
        const credit = headerCopyright(
          'public/miniatures/' + model.id + '.' + level + '.glb',
        );
        const adapted = credit.includes(
          'Each adaptation retains the source terms.',
        );
        const right =
          source.author === 'MekStation'
            ? !adapted && !!source.note && credit.endsWith(source.note)
            : adapted;
        if (!right) wrong.push(model.id + '.' + level);
      }
    }
    expect(wrong).toEqual([]);
  },
  60000,
);

describe('a partial build', () => {
  const committed = readFileSync('public/miniatures/manifest.json', 'utf8');
  const nothing = new Set<string>();

  it('writes the committed manifest from the recipes and installed entries', async () => {
    const written: Record<string, string> = {};
    await build(
      [],
      (name, data) => {
        written[name] = data.toString('utf8');
      },
      { models: nothing, installed: readPack() },
    );
    expect(Object.keys(written)).toEqual(['manifest.json']);
    expect(written['manifest.json']).toBe(committed);
  });

  /** The installed manifest after `change`, kept whole by a partial build. */
  const keeping = (
    change: (installed: IMiniaturePack) => void,
    models = nothing,
    save: (name: string, data: Buffer) => void = () => undefined,
  ) => {
    const installed = readPack();
    change(installed);
    return build([], save, { models, installed });
  };
  const bodyOf = (pack: IMiniaturePack, id: string) =>
    pack.bodies.find((body) => body.models.some((m) => m.id === id))!;
  const modelOf = (pack: IMiniaturePack, id: string) =>
    bodyOf(pack, id).models.find((m) => m.id === id)!;
  const set = (target: object, field: string, value: unknown) =>
    Object.assign(target, { [field]: value });

  it('refuses kept files which carry another adaptation sentence', async () => {
    const save = jest.fn();
    await expect(
      keeping(
        (pack) => set(pack, 'changes', 'Changed another way.'),
        nothing,
        save,
      ),
    ).rejects.toThrow(/Name it in --models/);
    expect(save).not.toHaveBeenCalled();
  });

  it('refuses an installed entry which was not built from its recipe', async () => {
    await expect(
      keeping((pack) =>
        set(modelOf(pack, 'zeus-original'), 'sourceHash', '0'.repeat(64)),
      ),
    ).rejects.toThrow(/zeus-original/);
  });

  it('refuses to reuse a body with a changed armor reduction or damage plan', async () => {
    await expect(
      keeping((pack) =>
        set(modelOf(pack, 'atlas-original'), 'armorHash', '0'.repeat(64)),
      ),
    ).rejects.toThrow(/atlas-original/);
  });

  // @spec docs/miniature-weapon-mounts.md
  it('refuses a stale automatic armor assignment before writing any files', async () => {
    const save = jest.fn();
    await expect(
      keeping(
        (pack) =>
          set(modelOf(pack, 'preta-l4r4-original'), 'automaticFor', [
            'preta-c-prt-o-invictus',
          ]),
        nothing,
        save,
      ),
    ).rejects.toThrow(/preta-l4r4-original/);
    expect(save).not.toHaveBeenCalled();
  });

  it.each(['title', 'author', 'listing', 'license'])(
    'refuses a kept model whose files name another %s',
    async (field) => {
      await expect(
        keeping((pack) =>
          set(
            pack.sources[modelOf(pack, 'zeus-original').source],
            field,
            'other',
          ),
        ),
      ).rejects.toThrow(/zeus-original/);
    },
  );

  // The Cicada's files name the maker of the design and say that the licence
  // covers MekStation's changes only.
  it.each(['originalAuthor', 'licenseCovers'])(
    'refuses a kept adaptation whose files would lose its %s',
    async (field) => {
      await expect(
        keeping((pack) =>
          set(
            pack.sources[modelOf(pack, 'cicada-original').source],
            field,
            undefined,
          ),
        ),
      ).rejects.toThrow(/cicada-original/);
    },
  );

  it('refuses a kept model whose files name another source file', async () => {
    await expect(
      keeping((pack) =>
        set(modelOf(pack, 'zeus-original'), 'original', 'other.stl'),
      ),
    ).rejects.toThrow(/zeus-original/);
  });

  it('refuses a kept model whose files name another second source file', async () => {
    const id = readPack()
      .bodies.flatMap((body) => body.models)
      .find((m) => m.attachment)!.id;
    await expect(
      keeping((pack) =>
        set(modelOf(pack, id).attachment!, 'original', 'other.stl'),
      ),
    ).rejects.toThrow(new RegExp(id));
  });

  // The files of MekStation's own 3D work end their credit with its note.
  it('refuses a kept model of own work whose note says something else', async () => {
    await expect(
      keeping((pack) =>
        set(pack.sources['awesome-original'], 'note', 'Another note.'),
      ),
    ).rejects.toThrow(/awesome-original/);
  });

  it('refuses a kept model built with another second part', async () => {
    const id = readPack()
      .bodies.flatMap((body) => body.models)
      .find((m) => m.attachment)!.id;
    await expect(
      keeping((pack) =>
        set(modelOf(pack, id).attachment!, 'sha256', '0'.repeat(64)),
      ),
    ).rejects.toThrow(new RegExp(id));
  });

  it('converts and writes nothing when a later model is refused', async () => {
    const recipes = readRecipes();
    const first = recipes[0].models[0].id;
    const last = recipes[recipes.length - 1].models[0].id;
    const save = jest.fn();
    await expect(
      keeping(
        (pack) => set(modelOf(pack, last), 'sourceHash', '0'.repeat(64)),
        new Set([first]),
        save,
      ),
    ).rejects.toThrow('no entry for this recipe of ' + last);
    expect(save).not.toHaveBeenCalled();
  });

  it('works out the versions without weapons again', async () => {
    let written = '';
    await keeping(
      (pack) =>
        set(bodyOf(pack, 'zeus-original'), 'emptyRosterIds', ['zeus-zeu-6s']),
      nothing,
      (_name, data) => (written = data.toString('utf8')),
    );
    expect(written).toBe(committed);
  });
});

it('has section cuts for every body modelled without guns', () => {
  // Read by path: importing the cut writer would pull every gallery builder
  // into the tests a pull request runs.
  const cuts = JSON.parse(
    readFileSync(
      'src/components/gameplay/miniatureHierarchy/data/unarmedBodyCuts.json',
      'utf8',
    ),
  ) as object;
  const bare = readRecipes()
    .flatMap((row) => row.models)
    .filter((model) => model.bare)
    .map((model) => model.id);
  expect(Object.keys(cuts).sort()).toEqual(bare.sort());
});
