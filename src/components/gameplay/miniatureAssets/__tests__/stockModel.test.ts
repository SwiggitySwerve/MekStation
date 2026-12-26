/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import { readFileSync } from 'node:fs';

import { stockModel, modelBody, mountBodyForBase } from '../catalog';
import { createModelLoader } from '../load';
import { assetFile, assetUrl } from '../pack';
import { itWithModels } from './modelFiles.test-support';

const atlas = 'atlas-as7-d';
it('binds exact variant files first and then the chosen model of this one body', () => {
  const argus = stockModel('argus-ags-6f')!;
  expect(argus.designId).toBe('argus-ags-6f');
  expect(stockModel('atlas-as7-k')?.id).toBe('atlas-r3');
  expect(stockModel('marauder-mad-3d', 'marauder-leaning')?.id).toBe(
    'marauder-leaning',
  );
  expect(stockModel(atlas, 'fitted')?.id).toBe('atlas-r3');
  expect(mountBodyForBase('nonexistent-base')).toBeUndefined();
  expect(stockModel(atlas, 'marauder-leaning')?.id).toBe('atlas-r3');
  expect(stockModel(atlas, '../../x')?.id).toBe('atlas-r3');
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
  expect(vp).toMatchObject({
    original: 'B-WendigoVPPrimeposed.stl',
    designId: 'wendigo-vp-prime',
    source: normal.source,
  });
  expect(stockModel('wendigo-vp-a')?.original).toBe('B-WendigoVPAposed.stl');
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
  'selects the credited source for %s by its stock code',
  (id, original, tons) => {
    expect(stockModel(id, undefined, tons)).toMatchObject({
      designId: id,
      original,
    });
  },
);
it('keeps artist interpretations and modular weapon options distinct from a maker code match', () => {
  expect(stockModel('anubis-abs-3t')?.original).toBe('anubis_3t.stl');
  expect(
    stockModel('anubis-abs-3t', 'anubis-abs-3t-unrestedguy')?.original,
  ).toBe('B-Anubis3T.stl');
  expect(stockModel('ostscout-ott-7j')?.id).toBe('ostscout-mid-jump');
  expect(stockModel('ostscout-ott-7j')?.designId).toBeUndefined();
  const metro = stockModel('urbanmech-um-r60')!;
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
  expect(automatic.designId).toBe('blackjack-bj2-ob');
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
    const models = ids.map((id) => stockModel(id));
    expect(models.map((model) => model?.designId)).toEqual(ids);
    expect(new Set(models.map((model) => model?.sourceHash)).size).toBe(
      ids.length,
    );
  }
  expect(stockModel('ares-ars-v1d-hephaestus')?.designId).toBe(
    'ares-ars-v1d-hephaestus',
  );
  expect(stockModel('ares-ars-v1e-apollo')?.designId).toBe('ares-ars-v1-zeus');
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
