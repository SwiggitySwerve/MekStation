import { readFileSync } from 'node:fs';

import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

import manifest from '../../../../../public/miniatures/manifest.json';
import {
  availableModels,
  stockModel,
  modelBody,
  mountBodyForBase,
} from '../catalog';
import { automaticModel } from '../gallery';
import { createModelLoader } from '../load';
import { assetFile, assetUrl } from '../pack';
import { itWithModels } from './modelFiles.test-support';

const atlas = 'atlas-as7-d';

/** The 'Mechs with an unarmed body modelled for MekStation: the chassis, its
 * weight, the body and the number of versions of that weight. */
const UNARMED_BODIES = [
  ['Awesome', 80, 'awesome-original', 17],
  ['Banshee', 95, 'banshee-original', 20],
  ['BattleMaster', 85, 'battlemaster-original', 32],
  ['Buster', 50, 'buster-original', 7],
  ['Carbine', 30, 'carbine-original', 13],
  ['Centurion', 50, 'centurion-original', 25],
  ['Cicada', 40, 'cicada-original', 10],
  ['Commando', 25, 'commando-original', 24],
  ['Crosscut', 30, 'crosscut-original', 18],
  ['Crusader', 65, 'crusader-original', 29],
  ['Dig King', 35, 'dig-king-original', 2],
  ['Dragon', 60, 'dragon-original', 11],
  ['Enforcer', 50, 'enforcer-original', 4],
  ['Grasshopper', 70, 'grasshopper-original', 13],
  ['Griffin', 55, 'griffin-original', 23],
  ['Harvester Ant', 20, 'harvester-ant-original', 4],
  ['Hatchetman', 45, 'hatchetman-original', 15],
  ['Heavy Lifter', 60, 'heavy-lifter-original', 3],
  ['Hunchback', 50, 'hunchback-original', 22],
  ['Inquisitor', 35, 'inquisitor-original', 2],
  ['Lumberjack', 70, 'lumberjack-original', 3],
  ['Phoenix Hawk', 45, 'phoenix-hawk-original', 35],
  ['Powerman', 35, 'powerman-original', 5],
  ['Quasit', 45, 'quasit-original', 3],
  ['Quickdraw', 60, 'quickdraw-original', 15],
  ['Rifleman', 60, 'rifleman-original', 25],
  ['Scavenger', 80, 'scavenger-original', 2],
  ['Spider', 30, 'spider-original', 16],
  ['Stalker', 85, 'stalker-original', 14],
  ['Uni', 70, 'uni-original', 4],
  ['Valkyrie', 30, 'valkyrie-original', 16],
  ['Vindicator', 45, 'vindicator-original', 12],
  ['Zeus', 80, 'zeus-original', 13],
] as const;

it('defaults every version to the unarmed body of its own weight', async () => {
  const units = await getNodeCanonicalUnitService().getIndex({
    family: 'battlemechs',
    strict: true,
  });
  for (const [chassis, tonnage, body, count] of UNARMED_BODIES) {
    const versions = units.filter(
      (u) => u.chassis === chassis && u.tonnage === tonnage,
    );
    expect([chassis, versions.length]).toEqual([chassis, count]);
    for (const { id } of versions) {
      const automatic = stockModel(id, undefined, tonnage);
      expect([id, automatic?.id, automatic?.unarmed]).toEqual([id, body, true]);
      expect(availableModels(id, tonnage).map((model) => model.id)).toContain(
        body,
      );
    }
    // Another weight under the same name never takes this body.
    const others = units.filter(
      (u) => u.chassis === chassis && u.tonnage !== tonnage,
    );
    for (const other of others)
      expect(availableModels(other.id).map((m) => m.id)).not.toContain(body);
  }
});

/** The game lets a version listed here be drawn by a print without weapons,
 * so the list must say what the game itself finds: a TAG is a weapon to it. */
it('lists a version as unarmed exactly when the game finds no weapon on it', () => {
  const service = getNodeCanonicalUnitService();
  const options = { family: 'battlemechs' as const, strict: true };
  // The battle looks a version up on its own body, so each body's list is
  // compared, not all of them together.
  let unarmed = 0;
  for (const body of manifest.bodies) {
    const none = body.variantIds.filter((id) => {
      const unit = service.getByIdSync(id, options)!;
      return adaptUnitFromData(unit, options).weapons.length === 0;
    });
    unarmed += none.length;
    const listed = 'emptyRosterIds' in body ? body.emptyRosterIds! : [];
    expect([body.referenceId, listed]).toEqual([body.referenceId, none]);
  }
  expect(unarmed).toBe(63);
});

it('keeps the unarmed default within the correct weight profile', () => {
  expect(stockModel('phoenix-hawk-pxh-1')?.id).toBe('phoenix-hawk-original');
  expect(stockModel('rifleman-rfl-3n')?.id).toBe('rifleman-original');
  expect(stockModel('rifleman-rfl-1n')?.id).toBe('rifleman-50t-original');
  expect(stockModel('griffin-grf-1a', undefined, 60)?.id).toBe(
    'griffin-60t-original',
  );
  expect(stockModel('griffin-grf-1n', undefined, 55)?.id).toBe(
    'griffin-original',
  );
  expect(stockModel('griffin-grf-1a', undefined, 55)).toBeUndefined();
});

/** The versions of the 50 ton Centurion which have a print to themselves. */
const CENTURION_PRINTS = ['o', 'oa', 'ob', 'oc', 'od', 'oe'].map(
  (code) => 'centurion-cn11-' + code,
);

it('defaults every 50 ton Centurion to its body and honors explicit prints', async () => {
  const units = await getNodeCanonicalUnitService().getIndex({
    family: 'battlemechs',
    strict: true,
  });
  const versions = units
    .filter((u) => u.chassis === 'Centurion' && u.tonnage === 50)
    .map((u) => u.id);
  const others = versions.filter((id) => !CENTURION_PRINTS.includes(id));
  expect([versions.length, others.length]).toEqual([25, 19]);
  for (const id of CENTURION_PRINTS) {
    expect(stockModel(id)?.id).toBe('centurion-original');
    expect(stockModel(id, id)?.id).toBe(id);
    expect(stockModel(id, 'centurion-original')?.id).toBe('centurion-original');
  }
  for (const id of others) {
    expect([id, stockModel(id)?.id]).toEqual([id, 'centurion-original']);
    // The print these versions showed before stays one of their choices.
    expect([id, stockModel(id, 'centurion-cn11-o')?.id]).toEqual([
      id,
      'centurion-cn11-o',
    ]);
    expect(availableModels(id).map((m) => m.id)).toContain('centurion-cn11-o');
  }
});
// @spec docs/miniature-weapon-mounts.md
it('defaults to the unarmed body without losing saved gallery choices', () => {
  const defaults = new Set<string>();
  let covered = 0;
  let assigned = 0;
  for (const body of manifest.bodies) {
    const base = body.models.find((model) => model.id === body.defaultModel);
    if (!base || !('unarmed' in base) || !base.unarmed) continue;
    defaults.add(base.id);
    const overrides = new Map<string, string>();
    for (const model of body.models) {
      if (!('automaticFor' in model)) continue;
      for (const id of model.automaticFor ?? []) {
        expect(body.variantIds).toContain(id);
        expect(overrides.has(id)).toBe(false);
        overrides.set(id, model.id);
        assigned++;
      }
    }
    for (const id of body.variantIds) {
      covered++;
      expect(
        stockModel(id, undefined, body.tonnage, body.referenceId)?.id,
      ).toBe(overrides.get(id) ?? base.id);
      for (const model of body.models)
        expect(
          stockModel(id, model.id, body.tonnage, body.referenceId)?.id,
        ).toBe(model.id);
    }
  }
  expect(defaults.size).toBe(754);
  expect(covered).toBe(4263);
  expect(assigned).toBe(172);
});
// @spec docs/miniature-weapon-mounts.md
it('chooses the Pompier cockpit and arms independently of the weapon roster', () => {
  for (const id of ['pompier-gm-3a-firemech', 'pompier-gm-3ht-firemech'])
    expect(stockModel(id)?.id).toBe('pompier-original');
  for (const id of ['pompier-gm-3cd-firemech', 'pompier-gm-4p-policemech'])
    expect(stockModel(id)?.id).toBe('pompier-standard-original');
  expect(stockModel('pompier-gm-fl-firemech')?.id).toBe(
    'pompier-standard-l4r4-original',
  );
});
// @spec docs/miniature-weapon-mounts.md
it('chooses armor by exact stock ID and keeps saved appearances ahead of Automatic', () => {
  const design = 'preta-c-prt-od-luminos';
  const reference = 'preta-c-prt-o-invictus';
  expect(stockModel(design)?.id).toBe('preta-l4r4-original');
  expect(stockModel(design, 'unknown')?.id).toBe('preta-l4r4-original');
  expect(stockModel('preta-c-prt-oe-eminus')?.id).toBe('preta-l4r3-original');
  expect(stockModel(reference)?.id).toBe('preta-original');
  expect(stockModel(design, 'preta-original')?.id).toBe('preta-original');
  expect(stockModel(design, design)?.designId).toBe(design);
  expect(stockModel(design, undefined, 45, 'other')).toBeUndefined();
  expect(stockModel(design, undefined, 50, reference)).toBeUndefined();
});

it('ignores armed overrides and keeps ordinary maker matches and fallbacks', () => {
  const design = 'preta-c-prt-od-luminos';
  const body = modelBody(design)!;
  const models = body.models.map((model) =>
    model.automaticFor ? { ...model, unarmed: undefined } : model,
  );
  expect(automaticModel({ ...body, models }, design)?.id).toBe(
    body.defaultModel,
  );
  const ordinary = { ...body, defaultModel: body.referenceId };
  expect(automaticModel(ordinary, design)?.id).toBe(design);
  const withoutMatch = {
    ...ordinary,
    models: body.models.filter((m) => m.designId !== design),
  };
  expect(automaticModel(withoutMatch, design)?.id).toBe(body.referenceId);
});

it('uses the unarmed default or an exact print and restricts choices to this body', () => {
  expect(stockModel('argus-ags-6f')?.id).toBe('argus-original');
  expect(stockModel('argus-ags-6f', 'argus-ags-6f')?.designId).toBe(
    'argus-ags-6f',
  );
  expect(stockModel('anzu-zu-j70')?.id).toBe('anzu-original');
  expect(stockModel('anzu-zu-j70', 'anzu-zu-j70')?.designId).toBe(
    'anzu-zu-j70',
  );
  expect(stockModel('atlas-as7-k')?.id).toBe('atlas-original');
  expect(stockModel('marauder-mad-3d', 'marauder-leaning')?.id).toBe(
    'marauder-leaning',
  );
  expect(stockModel(atlas, 'fitted')?.id).toBe('atlas-original');
  expect(mountBodyForBase('nonexistent-base')).toBeUndefined();
  expect(stockModel(atlas, 'marauder-leaning')?.id).toBe('atlas-original');
  expect(stockModel(atlas, '../../x')?.id).toBe('atlas-original');
  expect(modelBody('rifleman-rfl-1n')?.tonnage).toBe(50);
  // A made-up version finds no body, though its chassis has one.
  expect(modelBody('rifleman-rfl-0-made-up')).toBeUndefined();
  expect(modelBody('vehicles:atlas-as7-d')).toBeUndefined();
  expect(modelBody('Atlas')).toBeUndefined();
  expect(modelBody('constructor')).toBeUndefined();
  expect(() => assetFile('../atlas', 'board')).toThrow();
});
it('keeps same-mass chassis from one maker listing separate and binds both VP designs', () => {
  const normal = stockModel('wendigo-prime')!;
  const vp = stockModel('wendigo-vp-prime')!;
  expect(normal.id).toBe('wendigo-original');
  expect(vp.id).toBe('wendigo-vp-original');
  const maker = stockModel('wendigo-prime', 'wendigo-prime')!;
  expect(stockModel('wendigo-vp-prime', 'wendigo-vp-prime')).toMatchObject({
    original: 'B-WendigoVPPrimeposed.stl',
    designId: 'wendigo-vp-prime',
    source: maker.source,
  });
  expect(stockModel('wendigo-vp-a', 'wendigo-vp-a')?.original).toBe(
    'B-WendigoVPAposed.stl',
  );
  expect(stockModel('wendigo-vp-prime', normal.id)).toBe(vp);
  expect(stockModel('wendigo-prime', vp.id)).toBe(normal);
  expect(modelBody('wendigo-vp-a', 50, 'wendigo-prime')).toBeUndefined();
  expect(modelBody('wendigo-vp-a')?.variantIds).toEqual([
    'wendigo-vp-prime',
    'wendigo-vp-a',
  ]);
});
it.each([
  ['catapult-cplt-c1', 'B-CatapultC1.stl', 65],
  ['catapult-ii-cplt-l7', 'B-Catapult2L7.stl', 70],
  ['jenner-jr7-d', 'B-Jenner7D.stl', 35],
  ['jenner-jr10-x', 'B-Jenner10-X.stl', 35],
  ['victor-vtr-9b', 'B-Victor9B.stl', 80],
  ['centurion-cn11-oa', 'B-CenturionOmni OA.stl', 50],
  ['titan-ii-ti-2pa', 'B-Titan2PA.stl', 100],
  ['fire-falcon-prime', 'Fire_falcon_prime.stl', 25],
  ['black-hawk-ku-bhku-oa', 'BlackHawkKU_Afull.stl', 60],
  ['wasp-wsp-1l', 'Wasp_1L_full.stl', 20],
  ['shootist-st-8a', 'B-Shootist8A.stl', 70],
  ['shootist-st-8c', 'B-Shootist8C.stl', 70],
  ['shootist-st-9c', 'B-Shootist9C.stl', 70],
  ['anubis-abs-3l', 'B-Anubis3L.stl', 30],
  ['anubis-abs-3mc', 'B-Anubis3MC.stl', 30],
  ['anubis-abs-3r', 'B-Anubis3R.stl', 30],
  ['anubis-abs-5z', 'B-Anubis5Z.stl', 30],
  ['hornet-hnt-171', 'Hornet_Complete.stl', 20],
] as const)(
  'keeps the credited print for %s selectable by its stock code',
  (id, original, tons) => {
    const print = availableModels(id, tons).find((m) => m.designId === id)!;
    expect(stockModel(id, print.id, tons)).toMatchObject({
      designId: id,
      original,
    });
  },
);
it('keeps artist interpretations and modular weapon options distinct from a maker code match', () => {
  expect(stockModel('anubis-abs-3t')?.id).toBe('anubis-original');
  expect(stockModel('anubis-abs-3t', 'anubis-abs-3t')?.original).toBe(
    'anubis_3t.stl',
  );
  expect(
    stockModel('anubis-abs-3t', 'anubis-abs-3t-unrestedguy')?.original,
  ).toBe('B-Anubis3T.stl');
  expect(stockModel('ostscout-ott-7j', 'ostscout-mid-jump')?.id).toBe(
    'ostscout-mid-jump',
  );
  expect(
    stockModel('ostscout-ott-7j', 'ostscout-mid-jump')?.designId,
  ).toBeUndefined();
  const metro = stockModel('urbanmech-um-r60', 'urbanmech-metro-1')!;
  expect(metro?.id).toBe('urbanmech-metro-1');
  expect(metro.designId).toBeUndefined();
  expect(
    modelBody('urbanmech-um-r60', 30, 'urbanmech-iic-unknown'),
  ).toBeUndefined();
  expect(modelBody('black-hawk-ku-bhku-o', 50)).toBeUndefined();
  expect(stockModel('black-hawk-ku-bhku-o')?.designId).toBeUndefined();
  const choices = [1, 2, 3, 4].map((gun) => {
    const id = 'panther-alley-cat-' + gun;
    const choice = stockModel('panther-pnt-9r', id)!;
    expect(choice?.id).toBe(id);
    expect(choice.designId).toBeUndefined();
    return choice.sourceHash;
  });
  expect(new Set(choices).size).toBe(4);
  const automatic = stockModel('blackjack-bj2-ob')!;
  expect(automatic.id).toBe('blackjack-50t-original');
  expect(stockModel('blackjack-bj2-ob', 'blackjack-bj2-ob')?.designId).toBe(
    'blackjack-bj2-ob',
  );
  const alternate = stockModel('blackjack-bj2-ob', 'blackjack-omni-kit-b')!;
  expect(alternate?.original).toBe('Blackjack-Omni-B.stl');
  expect(alternate.designId).toBeUndefined();
  expect(stockModel('blackjack-bj2-ob')).toBe(automatic);
});
it('isolates Omni and successor models from their namesakes', () => {
  const c1 = stockModel('catapult-cplt-c1')!;
  const l7 = stockModel('catapult-ii-cplt-l7')!;
  expect(stockModel('catapult-cplt-c1', l7.id)).toBe(c1);
  expect(stockModel('catapult-ii-cplt-l7', c1.id)).toBe(l7);
  expect(modelBody('centurion-cn10-b', 55, 'centurion-cn9-a')).toBeUndefined();
  expect(modelBody('blackjack-bj2-o')?.tonnage).toBe(50);
  expect(modelBody('blackjack-bj-1', 45, 'blackjack-bj2-o')).toBeUndefined();
  expect(modelBody('firestarter-fs9-o')?.tonnage).toBe(45);
  expect(
    modelBody('firestarter-fs9-h', 35, 'firestarter-fs9-o'),
  ).toBeUndefined();
});
it('distinguishes assembled turret variants and leaves the unmatched Ares on its shared sculpt', () => {
  for (const family of ['boreas', 'notos']) {
    const ids = ['prime', 'a', 'b', 'c', 'd'].map(
      (code) => family + '-' + code,
    );
    const models = ids.map((id) => stockModel(id, id));
    expect(models.map((model) => model?.designId)).toEqual(ids);
    expect(new Set(models.map((model) => model?.sourceHash)).size).toBe(
      ids.length,
    );
  }
  expect(
    stockModel('ares-ars-v1d-hephaestus', 'ares-ars-v1d-hephaestus')?.designId,
  ).toBe('ares-ars-v1d-hephaestus');
  expect(stockModel('ares-ars-v1a-hera')?.id).toBe('ares-l4r2-original');
  expect(stockModel('ares-ars-v1e-apollo')?.id).toBe('ares-original');
});
itWithModels(
  'uses one same-origin request for simultaneous copies and verifies a file even on an HTTP success',
  async () => {
    const model = stockModel(atlas)!;
    const data = readFileSync(
      'public/miniatures/' + assetFile(model.id, 'board'),
    );
    const ok = (bytes: Uint8Array) => ({
      ok: true,
      arrayBuffer: async () => new Uint8Array(bytes).buffer,
    });
    const changed = Uint8Array.from(data);
    changed[changed.length - 4] ^= 1;
    const get = jest
      .fn()
      .mockResolvedValueOnce(ok(changed))
      .mockResolvedValue(ok(data));
    const load = createModelLoader(get);
    await expect(load(model, 'board')).rejects.toThrow(/integrity/i);
    const [one, two] = await Promise.all([
      load(model, 'board'),
      load(model, 'board'),
    ]);
    expect(one).toBe(two);
    expect(await load(model, 'board')).toBe(one);
    expect(one?.[0].skin.indices.length).toBeGreaterThan(0);
    expect(get).toHaveBeenCalledTimes(2);
    expect(get.mock.calls[0][0]).toBe(assetUrl(model, 'board'));
    expect(get.mock.calls[0][1]).toMatchObject({
      mode: 'same-origin',
      redirect: 'error',
    });
  },
);
it('ends the request for a file the server does not have, and asks again next time', async () => {
  // The page never reads a refused file's body. Left open, that request
  // stays in flight behind the service worker and the page never goes idle.
  const model = stockModel(atlas)!;
  const get = jest.fn().mockResolvedValue({
    ok: false,
    arrayBuffer: async () => new ArrayBuffer(0),
  });
  const load = createModelLoader(get);
  await expect(load(model, 'board')).rejects.toThrow(/unavailable/i);
  expect(get.mock.calls[0][1].signal.aborted).toBe(true);
  await expect(load(model, 'board')).rejects.toThrow(/unavailable/i);
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[1][1].signal.aborted).toBe(true);
});
it('cancels the network request only after all consumers withdraw, then permits a fresh request', async () => {
  const model = stockModel(atlas)!;
  const get = jest.fn(
    (_url: string, { signal }: { signal: AbortSignal }) =>
      new Promise<never>((_, reject) => {
        signal.addEventListener('abort', () => reject(signal.reason));
      }),
  );
  const a = new AbortController(),
    b = new AbortController(),
    c = new AbortController();
  const load = createModelLoader(get);
  const first = load(model, 'studio', a.signal);
  const second = load(model, 'studio', b.signal);
  a.abort();
  expect(get.mock.calls[0][1].signal.aborted).toBe(false);
  await expect(first).resolves.toBeUndefined();
  b.abort();
  expect(get.mock.calls[0][1].signal.aborted).toBe(true);
  const third = load(model, 'studio', c.signal);
  expect(get).toHaveBeenCalledTimes(2);
  c.abort();
  await expect(second).resolves.toBeUndefined();
  await expect(third).resolves.toBeUndefined();
  await expect(load(model, 'board', a.signal)).resolves.toBeUndefined();
  expect(get).toHaveBeenCalledTimes(2);
});
