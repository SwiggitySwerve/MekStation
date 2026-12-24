import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';
import {
  priceCellId,
  unitPriceGroup,
} from '@/types/campaign/options/priceGroups';
import { usedPriceShare } from '@/types/campaign/options/usedPrices';
import {
  campaignOptionSections,
  campaignPresetValue,
} from '@/types/campaign/options/workingOptions';

import { partPriceMultiplier, unitPriceMultiplier } from '../equipmentPrice';
import { groupMayBuy, groupMultiplier } from '../priceSettings';

const union = {
  unitType: 'DropShip',
  tonnage: 3_600,
  motionType: 'SPHEROID',
  techBase: 'INNER_SPHERE',
};

describe('the narrowest price that is set', () => {
  const cell = (group: string) => priceCellId(group, 'innerSphere');

  it('replaces the wider ones, and never multiplies with them', () => {
    const options = {
      innerSphereUnitPriceMultiplier: 2,
      priceGroups: { [cell('dropShip')]: { multiplier: 3 } },
    };
    expect(unitPriceMultiplier(options, union)).toBe(3);
    const narrower = {
      ...options,
      priceGroups: {
        ...options.priceGroups,
        [cell('dropShip/spheroid/medium')]: { multiplier: 0 },
      },
    };
    expect(unitPriceMultiplier(narrower, union)).toBe(0);
    // Another size, another kind and another technology keep the wider price.
    expect(unitPriceMultiplier(narrower, { ...union, tonnage: 16_000 })).toBe(
      3,
    );
    expect(
      unitPriceMultiplier(narrower, { ...union, unitType: 'WarShip' }),
    ).toBe(2);
    expect(unitPriceMultiplier(narrower, { ...union, techBase: 'CLAN' })).toBe(
      1,
    );
  });

  it('says which group decided', () => {
    const priceGroups = {
      [cell('dropShip')]: { multiplier: 3, mayBuy: false },
    };
    expect(
      groupMultiplier(
        { priceGroups },
        'dropShip/aerodyne/small',
        'innerSphere',
      ),
    ).toEqual({ value: 3, from: 'dropShip' });
    expect(
      groupMayBuy({ priceGroups }, 'dropShip/aerodyne', 'innerSphere'),
    ).toEqual({ value: false, from: 'dropShip' });
    expect(groupMayBuy({ priceGroups }, 'warShip', 'innerSphere')).toEqual({
      value: true,
      from: 'units',
    });
  });

  it.each([
    [{ unitType: 'BattleMech', tonnage: 35 }, 'mech/light'],
    [{ unitType: 'BattleMech', tonnage: 36 }, 'mech/medium'],
    [{ unitType: 'BattleMech', tonnage: 105 }, 'mech/superheavy'],
    [{ unitType: 'WarShip', tonnage: 750_000 }, 'warShip/large'],
    [{ unitType: 'Support Vehicle', tonnage: 80 }, 'supportVehicle'],
    [{ unitType: 'BATTLEARMOR' }, 'battleArmor'],
  ])('puts %j in its group', (design, group) => {
    expect(unitPriceGroup(design)).toBe(group);
  });
});

describe('a campaign from before units and parts had their own prices', () => {
  const old = {
    clanPriceMultiplier: 2,
    mixedTechPriceMultiplier: 1.5,
    usedEquipmentMultiplier: 0.4,
  };

  it('pays what it paid before', () => {
    expect(unitPriceMultiplier(old, { techBase: 'CLAN' })).toBe(2);
    expect(unitPriceMultiplier(old, { techBase: 'MIXED' })).toBe(1.5);
    expect(unitPriceMultiplier(old, { techBase: 'INNER_SPHERE' })).toBe(1);
    expect(partPriceMultiplier(old, 'CLERMediumLaser')).toBe(2);
    // A Clan laser on a mixed unit took both.
    expect(
      partPriceMultiplier(old, 'CLERMediumLaser', { techBase: 'MIXED' }),
    ).toBe(3);
    expect(usedPriceShare(old, 'D')).toBe(0.4);
    expect(usedPriceShare(old, 'A')).toBeCloseTo(0.08);
  });

  it('shows those prices on the Options page and in a preset file', () => {
    const {
      clanUnitPriceMultiplier: _unit,
      clanPartPriceMultiplier: _part,
      usedPriceQualityD: _used,
      ...before
    } = createDefaultCampaignOptions();
    const shown = new Map(
      campaignOptionSections({ ...before, ...old })
        .flatMap(({ fields }) => fields)
        .map(({ id, value }) => [id, value]),
    );
    expect(shown.get('clanUnitPriceMultiplier')).toBe(2);
    expect(shown.get('clanPartPriceMultiplier')).toBe(2);
    expect(shown.get('usedPriceQualityD')).toBe(0.4);
    expect(campaignPresetValue(old, 'clanUnitPriceMultiplier')).toBe(2);
  });
});
