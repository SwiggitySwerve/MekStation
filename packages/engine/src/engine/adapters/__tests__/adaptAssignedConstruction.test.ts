/**
 * The synchronous pinned-construction adapter must match the async
 * `adaptUnit` custom path and the catalog data path it replaces.
 *
 * @spec openspec/specs/campaign-unit-combat-state/spec.md
 */
import type { IFullUnit } from '@/services/units/CanonicalUnitService';

import { GameSide } from '@/types/gameplay/GameSessionInterfaces';

import atlas from '../../../../../../public/data/units/battlemechs/2-star-league/standard/Atlas AS7-D.json';
import {
  adaptAssignedConstruction,
  adaptAssignedDesign,
} from '../adaptAssignedDesign';
import { adaptUnit, adaptUnitFromData } from '../CompendiumAdapter';

jest.mock('@/services/units/CanonicalUnitService', () => ({
  getCanonicalUnitService: () => ({
    getById: jest.fn().mockResolvedValue(null),
  }),
}));
jest.mock('@/services/units/CustomUnitApiService', () => ({
  customUnitApiService: { getById: jest.fn(), getVersion: jest.fn() },
}));

const saved: Record<string, unknown> = {
  ...atlas,
  id: 'custom-workbench-atlas',
  variant: 'Workbench',
  armor: {
    ...atlas.armor,
    allocation: { ...atlas.armor.allocation, LEFT_ARM: 30 },
  },
};
const canonical = atlas as unknown as IFullUnit;
const options = { side: GameSide.Opponent, position: { q: 2, r: 3 } };

it('adapts a pinned custom design exactly as adaptUnit reads it', async () => {
  const expected = await adaptUnit(saved.id as string, options, () => saved);
  const adapted = adaptAssignedConstruction(
    saved.id as string,
    { unitSource: 'custom', design: saved },
    options,
  );
  expect(adapted).toEqual(expected);
  expect(adapted.customUnitDefinition).toMatchObject({ id: saved.id });
});

it('adapts a pinned catalog design with the reference family', () => {
  const adapted = adaptAssignedConstruction(
    atlas.id,
    { unitSource: 'canonical', design: canonical },
    options,
  );
  expect(adapted).toEqual(
    adaptUnitFromData(canonical, { ...options, family: undefined }),
  );
  expect(adapted.customUnitDefinition).toBeUndefined();
});

it('keeps the async wrapper equal to the synchronous adapter', async () => {
  const assignment = {
    kind: 'bound',
    unitSource: 'custom',
    design: saved,
    digest: 'd',
  } as const;
  await expect(
    adaptAssignedDesign(saved.id as string, assignment),
  ).resolves.toEqual(adaptAssignedConstruction(saved.id as string, assignment));
});

it('refuses a design that does not match its reference', () => {
  expect(() =>
    adaptAssignedConstruction('custom-other', {
      unitSource: 'custom',
      design: saved,
    }),
  ).toThrow('Assigned design does not match custom-other.');
  expect(() =>
    adaptAssignedConstruction(atlas.id, {
      unitSource: 'custom',
      design: saved,
    }),
  ).toThrow(/does not match/);
});

it('refuses unsupported custom construction with the adaptUnit message', async () => {
  const quad = { ...saved, configuration: 'Quad' };
  const ref = saved.id as string;
  await expect(adaptUnit(ref, {}, () => quad)).rejects.toThrow(
    `Saved custom unit ${ref} is missing, invalid or unsupported for combat.`,
  );
  expect(() =>
    adaptAssignedConstruction(ref, { unitSource: 'custom', design: quad }),
  ).toThrow(
    `Saved custom unit ${ref} is missing, invalid or unsupported for combat.`,
  );
});

describe('shared custom construction guards', () => {
  const unsupported = (ref: string) =>
    `Saved custom unit ${ref} is missing, invalid or unsupported for combat.`;

  it('names the raw family-qualified reference in the refusal', async () => {
    const ref = `vehicles:${saved.id as string}`;
    const design = { ...saved, family: 'vehicles' };
    const reads: string[] = [];
    await expect(
      adaptUnit(ref, {}, (id) => {
        reads.push(id);
        return Promise.resolve(design);
      }),
    ).rejects.toThrow(unsupported(ref));
    expect(reads).toEqual([saved.id]);
    expect(() =>
      adaptAssignedConstruction(ref, { unitSource: 'custom', design }),
    ).toThrow(unsupported(ref));
  });

  it('refuses a malformed custom payload with the same message', async () => {
    const ref = saved.id as string;
    const design = { id: ref };
    await expect(adaptUnit(ref, {}, () => design)).rejects.toThrow(
      unsupported(ref),
    );
    expect(() =>
      adaptAssignedConstruction(ref, { unitSource: 'custom', design }),
    ).toThrow(unsupported(ref));
  });

  it('rejects an unsupported family before reading or parsing', async () => {
    const ref = `capital:${saved.id as string}`;
    const design = { ...saved, family: 'capital' };
    const read = jest.fn();
    await expect(adaptUnit(ref, {}, read)).rejects.toThrow(
      'Unsupported combat unit family: capital',
    );
    expect(read).not.toHaveBeenCalled();
    expect(() =>
      adaptAssignedConstruction(ref, { unitSource: 'custom', design }),
    ).toThrow('Unsupported combat unit family: capital');
  });

  it('keeps adapted field order with the snapshot last', async () => {
    const ref = `battlemechs:${saved.id as string}`;
    const fromRead = await adaptUnit(ref, options, () => saved);
    const pinned = adaptAssignedConstruction(
      ref,
      { unitSource: 'custom', design: saved },
      options,
    );
    expect(JSON.stringify(pinned)).toBe(JSON.stringify(fromRead));
    expect(Object.keys(pinned).at(-1)).toBe('customUnitDefinition');
    expect(pinned.customUnitDefinition).toMatchObject({
      id: saved.id,
      variant: 'Workbench',
    });
  });
});
