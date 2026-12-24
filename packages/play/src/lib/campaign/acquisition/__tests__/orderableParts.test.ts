import { CampaignType } from '@/types/campaign/CampaignType';
import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import { campaignOptionsWith } from '@/types/campaign/options/workingOptions';

import { orderableParts, partOrderRefusal } from '../orderableParts';

const campaign = (
  options: Partial<ReturnType<typeof createDefaultCampaignOptions>> = {},
  year = 3025,
) => ({
  campaignType: CampaignType.MERCENARY,
  currentDate: new Date(`${year}-01-01T00:00:00.000Z`),
  options: {
    ...createDefaultCampaignOptions(),
    useAcquisitionSystem: true,
    ...options,
  },
});

const ids = (...args: Parameters<typeof campaign>): readonly string[] =>
  orderableParts(campaign(...args)).map(({ partId }) => partId);

it('limits by technology level, as the Options page sets it', () => {
  const base = campaign();
  const options = campaignOptionsWith(base.options, 'techLevel', 0);
  expect(ids(options)).toContain('medium-laser');
  expect(ids(options)).not.toContain('er-large-laser');
  expect(ids()).toContain('er-large-laser');
});

it('leaves out Clan parts, but not parts of both sides', () => {
  const options = { allowClanEquipment: false };
  expect(ids()).toContain('clan-er-ppc');
  expect(ids(options)).not.toContain('clan-er-ppc');
  expect(ids(options)).toContain('srm-2');
  expect(partOrderRefusal(campaign(options), 'Clan ER PPC')).toMatch(/Clan/);
});

it('leaves out what nobody makes yet', () => {
  expect(ids()).not.toContain('mml-3');
  expect(ids({}, 3070)).toContain('mml-3');
  expect(ids({ limitByYear: false })).toContain('mml-3');
  // A campaign made on the real date stands before the first BattleMech.
  expect(ids({}, 2026)).toContain('mml-3');
});

it('has no limits where parts are found without a roll', () => {
  const off = { useAcquisitionSystem: false, techLevel: 0 };
  expect(ids(off)).toContain('mml-3');
});

it('never refuses a part the catalog does not know', () => {
  const strict = campaign({ techLevel: 0, allowClanEquipment: false });
  for (const typed of ['standard-armor-pt', 'internal-structure-ct', 'Gizmo'])
    expect(partOrderRefusal(strict, typed)).toBeUndefined();
});

it('lists each name once per side and no infantry gear', () => {
  const parts = orderableParts(campaign({ limitByYear: false }));
  const names = parts.map((part) => `${part.partName}|${part.techSide}`);
  expect(new Set(names).size).toBe(names.length);
  expect(names.join()).not.toMatch(/Infantry Kit|Parka|Chassis Mod|\[BA\]/);
});
