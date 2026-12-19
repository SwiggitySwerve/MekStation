/** @spec openspec/changes/render-battle-miniatures/specs/unit-sprite-system/spec.md */
import {
  indexWorkshop,
  modelConfiguration,
  workshopRoster,
} from '@/components/gameplay/miniatureWorkshop/catalog';
import { getNodeCanonicalUnitService } from '@/services/units/NodeCanonicalUnitService';

import {
  createBodyResolver,
  resolveBody,
  resolveCustomBody,
} from '../resolveBody';

const units = getNodeCanonicalUnitService().getIndexSync({
  family: 'battlemechs',
  strict: true,
});
const atlas = units.find((unit) => unit.id === 'atlas-as7-d')!;
const atlasBody = workshopRoster.find(
  (recipe) => recipe.referenceId === 'atlas-as7-d',
)!;
const sibling = units.find(
  (unit) =>
    unit.chassis === atlas.chassis &&
    unit.tonnage === atlas.tonnage &&
    unit.id !== atlas.id,
)!;
const matched = (id: string) => ({ recipe: atlasBody, tonnage: 100, id });
const noWait = async () => {};

function counted(entries: readonly (typeof units)[number][] = units) {
  const load = jest.fn(async () => entries);
  return { load, ...createBodyResolver({ load, wait: noWait }) };
}

describe('resolveBody', () => {
  it('returns the recipe, index tonnage and matched bare id', async () => {
    const { resolveBody: resolve } = counted();
    expect(workshopRoster).toHaveLength(754);
    expect(await resolve('atlas-as7-d')).toEqual(matched('atlas-as7-d'));
    expect(await resolve('battlemechs:atlas-as7-d')).toEqual(
      matched('atlas-as7-d'),
    );
    expect(await resolve(sibling.id)).toEqual(matched(sibling.id));
    expect((await resolve('atlas-as7-d'))?.recipe).toBe(atlasBody);
  });

  it('matches indexWorkshop for every strict index unit', async () => {
    const { resolveBody: resolve } = counted();
    const index = indexWorkshop(units);
    const wrong: string[] = [];
    for (const unit of units) {
      const expected = index.get(unit.chassis)!.get(unit.tonnage)!;
      const got = await resolve(
        unit.id,
        unit.tonnage,
        modelConfiguration(expected.stance),
      );
      if (
        got?.recipe !== expected ||
        got.tonnage !== unit.tonnage ||
        got.id !== unit.id
      )
        wrong.push(unit.id);
    }
    expect(wrong).toEqual([]);
  });

  it('falls back on a known mass or configuration conflict', async () => {
    const { resolveBody: resolve } = counted();
    expect(await resolve('atlas-as7-d', 100, 'Biped')).toEqual(
      matched('atlas-as7-d'),
    );
    expect(await resolve('atlas-as7-d', 95)).toBeUndefined();
    expect(await resolve('atlas-as7-d', 100, 'Quad')).toBeUndefined();
    expect(await resolve('atlas-as7-d', undefined, 'Quad')).toBeUndefined();
  });

  it('never matches names, aliases or approximate ids', async () => {
    const { resolveBody: resolve } = counted();
    for (const reference of [
      'Atlas',
      'atlas',
      'Atlas AS7-D',
      'ATLAS-AS7-D',
      'atlas-as7',
      'nope-x1',
    ])
      expect(await resolve(reference)).toBeUndefined();
  });

  it('does not load for unsupported families, malformed refs or invalid keys', async () => {
    const { load, resolveBody: resolve } = counted();
    for (const reference of [
      '',
      ' ',
      ' atlas-as7-d',
      'atlas-as7-d ',
      'battlemechs:',
      'vehicles:atlas-as7-d',
      'aerospace:x',
      'foo:atlas-as7-d',
      'atlas as7',
    ])
      expect(await resolve(reference)).toBeUndefined();
    expect(await resolve('atlas-as7-d', 0)).toBeUndefined();
    expect(await resolve('atlas-as7-d', Number.NaN)).toBeUndefined();
    expect(await resolve('atlas-as7-d', 100, 'biped')).toBeUndefined();
    expect(await resolve('atlas-as7-d', 100, 'Wheeled')).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it('retries with backoff, falls back, and reloads on a later call', async () => {
    const load = jest.fn(async () => {
      throw new Error('offline');
    });
    const wait = jest.fn(async (_ms: number) => {});
    const { resolveBody: resolve, resolveCustomBody: custom } =
      createBodyResolver({ load, wait, attempts: 3 });
    expect(await resolve('atlas-as7-d')).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(3);
    const delays = wait.mock.calls.map(([ms]) => ms);
    expect(delays).toHaveLength(2);
    expect(delays[1]).toBeGreaterThan(delays[0]);
    expect(await custom('Atlas', 100, 'Biped')).toBeUndefined();
    expect(load).toHaveBeenCalledTimes(6);
  });

  it('recovers from a transient failure and from an incomplete index', async () => {
    let calls = 0;
    const transient = createBodyResolver({
      wait: noWait,
      load: async () => {
        calls++;
        if (calls === 1) throw new Error('blip');
        return units;
      },
    });
    expect(await transient.resolveBody('atlas-as7-d')).toEqual(
      matched('atlas-as7-d'),
    );
    expect(await transient.resolveBody('atlas-as7-d')).toEqual(
      matched('atlas-as7-d'),
    );
    expect(calls).toBe(2);

    let partial = 0;
    const incomplete = createBodyResolver({
      wait: noWait,
      load: async () => (++partial <= 3 ? [] : units),
    });
    expect(await incomplete.resolveBody('atlas-as7-d')).toBeUndefined();
    expect(await incomplete.resolveBody('atlas-as7-d')).toEqual(
      matched('atlas-as7-d'),
    );
    expect(partial).toBe(4);
  });

  it('treats a repeated index id as ambiguous', async () => {
    const { resolveBody: resolve } = counted([
      ...units,
      { ...atlas, tonnage: 95 },
    ]);
    expect(await resolve('atlas-as7-d')).toBeUndefined();
    expect(await resolve('locust-lct-1v')).toBeDefined();
  });
});

describe('resolveCustomBody', () => {
  it('matches exact chassis, tonnage and configuration only', async () => {
    const { resolveCustomBody: custom } = counted();
    expect(await custom(atlas.chassis, 100, 'Biped')).toBe(atlasBody);
    expect(await custom(atlas.chassis, 95, 'Biped')).toBeUndefined();
    expect(await custom(atlas.chassis, 100, 'Quad')).toBeUndefined();
    expect(
      await custom(atlas.chassis.toUpperCase(), 100, 'Biped'),
    ).toBeUndefined();
    expect(await custom('Atlas IX', 100, 'Biped')).toBeUndefined();
    expect(await custom('Atlas AS7-D', 100, 'Biped')).toBeUndefined();
  });

  it('resolves every indexed chassis and tonnage', async () => {
    const { resolveCustomBody: custom } = counted();
    const wrong: string[] = [];
    for (const [chassis, bodies] of indexWorkshop(units))
      for (const [tonnage, recipe] of bodies)
        if (
          (await custom(
            chassis,
            tonnage,
            modelConfiguration(recipe.stance),
          )) !== recipe
        )
          wrong.push(chassis + ' ' + tonnage);
    expect(wrong).toEqual([]);
  });

  it('does not load for invalid keys', async () => {
    const { load, resolveCustomBody: custom } = counted();
    expect(await custom('', 100, 'Biped')).toBeUndefined();
    expect(await custom(' Atlas', 100, 'Biped')).toBeUndefined();
    expect(await custom('Atlas ', 100, 'Biped')).toBeUndefined();
    expect(await custom('Atlas', 0, 'Biped')).toBeUndefined();
    expect(await custom('Atlas', Number.NaN, 'Biped')).toBeUndefined();
    expect(await custom('Atlas', 100, 'biped')).toBeUndefined();
    expect(load).not.toHaveBeenCalled();
  });

  it('shares one successful load with stock lookups', async () => {
    const { load, resolveBody: resolve, resolveCustomBody: custom } = counted();
    await expect(
      Promise.all([
        resolve('atlas-as7-d'),
        resolve('battlemechs:atlas-as7-d'),
        custom(atlas.chassis, 100, 'Biped'),
      ]),
    ).resolves.toEqual([
      matched('atlas-as7-d'),
      matched('atlas-as7-d'),
      atlasBody,
    ]);
    await resolve(sibling.id);
    expect(load).toHaveBeenCalledTimes(1);
  });
});

it('shared resolvers reject unsupported input without fetching', async () => {
  const original = globalThis.fetch;
  const fetchSpy = jest.fn(async () => {
    throw new Error('no fetch');
  });
  globalThis.fetch = fetchSpy as unknown as typeof fetch;
  try {
    expect(await resolveBody('vehicles:x')).toBeUndefined();
    expect(await resolveBody('')).toBeUndefined();
    expect(await resolveCustomBody('', 100, 'Biped')).toBeUndefined();
    expect(await resolveCustomBody('Atlas', 100, 'Wheeled')).toBeUndefined();
    expect(fetchSpy).not.toHaveBeenCalled();
  } finally {
    globalThis.fetch = original;
  }
});
