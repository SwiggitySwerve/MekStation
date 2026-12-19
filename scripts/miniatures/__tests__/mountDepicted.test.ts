/**
 * A recipe may list non-weapon items its mount physically shows. Each must
 * be among the stock design's own recorded fittings, judged by the battle
 * gate's functions, or no viewer could ever load the mount.
 * @spec openspec/changes/roll-out-prepared-weapon-mounts/specs/tactical-map-interface/spec.md
 */
import { readFileSync } from 'node:fs';

import type {
  IMiniatureAsset,
  IMountTrial,
} from '@/components/gameplay/miniatureAssets/pack';

import { BODY_DIRECTORY, PROFILES, readBodyRecipe } from '../mounts/bodies';
import { mountTrialEntry } from '../mounts/build';
import { depictedErrors, stockErrors, stockRoster } from '../mounts/checks';
import {
  parseMountRecipe,
  type IAssembly,
  type IMountRecipe,
} from '../mounts/contract';

jest.mock('@/services/equipment/EquipmentFileReader', () => ({
  readJsonFile: async (file: string) =>
    JSON.parse(
      jest
        .requireActual<typeof import('node:fs')>('node:fs')
        .readFileSync(
          jest
            .requireActual<typeof import('node:path')>('node:path')
            .join(process.cwd(), 'public/data/equipment/official', file),
          'utf8',
        ),
    ),
}));
jest.setTimeout(60_000);

const wasp = () =>
  JSON.parse(
    JSON.stringify(readBodyRecipe(BODY_DIRECTORY + '/wasp-wsp-1l.json')),
  ) as IMountRecipe;
const tag = (name: string, location: string) => [
  { family: 'sensor', name, location },
];
const depicting = (
  r: IMountRecipe,
  id: string,
  depicted: IAssembly['depicted'],
  stockId?: string,
): IAssembly => {
  const a = r.assemblies.find((x) => x.id === id)!;
  return { ...a, ...(stockId ? { stockId } : {}), depicted };
};

describe('depicted fittings', () => {
  it('accepts the TAG a Wasp WSP-3S records in its head', async () => {
    const r = wasp();
    const a = depicting(r, 'wsp-3s', tag('ISTAG', 'Head'));
    const roster = await stockRoster('wasp-wsp-3s', 20);
    expect(depictedErrors(a, roster)).toEqual([]);
    expect(stockErrors(r, a, roster)).toEqual([]);
    expect(() =>
      parseMountRecipe(
        { ...r, assemblies: r.assemblies.map((x) => (x.id === a.id ? a : x)) },
        PROFILES,
      ),
    ).not.toThrow();
  });

  it('rejects a name the fittings do not carry and a wrong location', async () => {
    const r = wasp();
    const roster = await stockRoster('wasp-wsp-3s', 20);
    expect(
      depictedErrors(depicting(r, 'wsp-3s', tag('TAG', 'Head')), roster),
    ).toEqual([
      "Assembly wsp-3s: depicted TAG at Head is not among wasp-wsp-3s's recorded fittings (ISTAG at Head)",
    ]);
    expect(
      stockErrors(
        r,
        depicting(r, 'wsp-3s', tag('ISTAG', 'Right Torso')),
        roster,
      ),
    ).toEqual([
      "Assembly wsp-3s: depicted ISTAG at Right Torso is not among wasp-wsp-3s's recorded fittings (ISTAG at Head)",
    ]);
  });

  it('rejects any depiction on a design whose fittings cannot bind', async () => {
    // The Raven RVN-3L's NARC has no bound cell, so the session records no
    // fittings at all for it.
    const roster = await stockRoster('raven-rvn-3l', 35);
    expect(roster.fittings).toBeUndefined();
    expect(
      depictedErrors(
        depicting(
          wasp(),
          'wsp-3s',
          tag('ISTAG', 'Right Torso'),
          'raven-rvn-3l',
        ),
        roster,
      ),
    ).toEqual([
      'Assembly wsp-3s: depicts fittings, but raven-rvn-3l records none the game can bind',
    ]);
  });

  it('rejects a malformed list in the recipe', () => {
    const r = wasp();
    const bad = (depicted: unknown) => ({
      ...r,
      assemblies: [{ ...r.assemblies[0], depicted }, ...r.assemblies.slice(1)],
    });
    expect(() => parseMountRecipe(bad([]), PROFILES)).toThrow();
    expect(() =>
      parseMountRecipe(
        bad([{ family: 'sensor', name: 5, location: 'Head' }]),
        PROFILES,
      ),
    ).toThrow();
    expect(() =>
      parseMountRecipe(bad(tag('ISTAG', 'Nowhere')), PROFILES),
    ).toThrow(/depicted ISTAG at Nowhere/);
  });
});

describe('manifest entry', () => {
  const installed: {
    models: (IMiniatureAsset & { mountTrial: IMountTrial })[];
  } = JSON.parse(readFileSync('public/miniature-mounts/manifest.json', 'utf8'));

  it('keeps the installed entries byte for byte and adds depicted last when present', () => {
    const r = wasp();
    const [first] = installed.models.filter(
      (m) => m.mountTrial.baseId === 'wasp-wsp-1l',
    );
    const approval = r.approvals.find(
      (p) => p.stockId === first.mountTrial.stockId,
    )!;
    const assembly = r.assemblies.find((a) => a.id === approval.assembly)!;
    expect(JSON.stringify(mountTrialEntry(approval, r.body.id, assembly))).toBe(
      JSON.stringify(first.mountTrial),
    );
    const depicted = tag('ISTAG', 'Head');
    expect(
      Object.entries(
        mountTrialEntry(approval, r.body.id, { ...assembly, depicted }),
      ),
    ).toEqual([...Object.entries(first.mountTrial), ['depicted', depicted]]);
  });
});
