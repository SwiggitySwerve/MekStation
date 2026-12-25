/** The technology facts the app hands to MegaMek's check of a large craft. */
import fixtures from '@/services/units/handlers/__tests__/fixtures/source-load-legality.json';
import { importBLKDefinition } from '@/services/units/importBLKDefinition';
import { TechBase } from '@/types/enums/TechBase';

import { resolveAdvancedAerospaceEquipmentTech } from '../advancedTechnologyEquipment';

const factOf = (lookupToken: string, clan = false) =>
  resolveAdvancedAerospaceEquipmentTech({
    lookupToken,
    rawLine: lookupToken,
    location: 'Nose',
    isAmmoTokenHint: false,
    unitTech: {
      chassisTechBase: clan ? TechBase.CLAN : TechBase.INNER_SPHERE,
      isClan: clan,
      isMixedTech: false,
      compoundTechLevel: clan ? 2 : 1,
      fallbackPrefix: clan ? 'Clan ' : 'IS ',
    },
  });

// The values are what MegaMek 0.51.01.1 answers for each name.
it.each([
  ['ISERMediumLaser', 'IS', 3052, -1, 1],
  ['CLERMediumLaser', 'CLAN', -1, 2817, 1],
  ['Ammo AR10 Barracuda', 'ALL', 2535, 2535, 1],
  ['ISERPPC', 'ALL', 2735, 2735, 1],
] as const)(
  'gives %s the facts of MegaMek',
  (name, techBase, introIS, introClan, level) => {
    expect(factOf(name)).toMatchObject({
      status: 'resolved',
      fact: {
        isAmmo: name.startsWith('Ammo'),
        techBase,
        introIS,
        introClan,
        minRulesLevelIS: level,
        minRulesLevelClan: level,
        minRulesLevelAny: level,
      },
    });
  },
);

it('has no facts for an unknown item, or for the twin of a shared record', () => {
  expect(factOf('No Such Item')).toEqual({ status: 'unavailable' });
  expect(factOf('ISArtemisIV').status).toBe('resolved');
  expect(factOf('CLArtemisIV', true)).toEqual({ status: 'unavailable' });
});

/** The Clan Bus S-7AC with other items in its nose. */
async function openBus(year: number, items: readonly string[]) {
  const fixture = fixtures.nativeValidity.rows.find((row) =>
    row.path.endsWith('/Bus S-7AC.blk'),
  );
  if (!fixture) throw new Error('Missing pinned Bus S-7AC');
  const text = fixture.content
    .replace(/<year>\s*\d+/i, `<year>\n${year}`)
    .replace(
      /<Nose Equipment>[\s\S]*?<\/Nose Equipment>/i,
      `<Nose Equipment>\n${items.join('\n')}\n</Nose Equipment>`,
    );
  const result = await importBLKDefinition(text);
  if (!result.success) throw new Error(result.error.message);
  const source = result.data.definition.blkSource as {
    diagnostics?: { errors: readonly string[] };
  };
  return source.diagnostics?.errors.filter((error) =>
    error.startsWith('Equipment illegal'),
  );
}

it('opens a craft with an item it cannot have, and says so', async () => {
  // Without a Clan item too new for the year MegaMek does not look further.
  expect(
    await openBus(2816, ['CLERMediumLaser', 'ISMediumPulseLaser']),
  ).toEqual([expect.stringContaining('Medium Pulse Laser')]);
  expect(
    await openBus(2817, ['CLERMediumLaser', 'ISMediumPulseLaser']),
  ).toEqual([]);
  expect(await openBus(2816, ['CLERMediumLaser'])).toEqual([]);
  expect(
    await openBus(2816, ['CLERMediumLaser', 'No Such Item', 'CLArtemisIV']),
  ).toEqual([]);
});
