/**
 * A repair asks for armor and structure by the point; how hard they are to find
 * follows the unit that needs them. Letters by hand from MegaMek 48fcb2f64
 * ArmorType.java (createMekStealth: X X E D) and EquipmentType.java
 * (TA_STANDARD_STRUCTURE: C), before and after 3050.
 */
import type { ICampaign } from '@/types/campaign/Campaign';

import { createDefaultCampaignOptions } from '@/types/campaign/createDefaultCampaignOptions';

import { isOutOfUse } from '../../acquisition/partTechnology';
import { asOrdered } from '../../acquisition/searchPlaces';
import { createAcquisitionRequest } from '../../acquisition/shoppingList';
import { unitNewPrice } from '../../maxState/unitNewPrice';
import { orderRating } from '../orderedKind';

const limits = (unitId: string, armor: string, structure: string) => ({
  unitId,
  newPrice: unitNewPrice({
    unitType: 'BattleMech',
    techBase: 'INNER_SPHERE',
    tonnage: 50,
    engine: { type: 'FUSION', rating: 200 },
    gyro: { type: 'STANDARD' },
    cockpit: 'STANDARD',
    structure: { type: structure },
    armor: { type: armor, allocation: {} },
    movement: { walk: 4, jump: 0 },
    equipment: [],
    criticalSlots: {},
  }),
  maxArmorPerLocation: {},
  maxStructurePerLocation: {},
  maxAmmoPerBin: {},
});

const campaign = (year: number, ...needs: readonly [string, string][]) =>
  ({
    campaignType: 'mercenary',
    currentDate: new Date(`${year}-01-01T00:00:00.000Z`),
    options: { ...createDefaultCampaignOptions(), noExtinctParts: true },
    repairQueue: needs.map(([unitId, partId]) => ({
      ticketId: `${unitId}-${partId}`,
      unitId,
      status: 'queued',
      partsRequired: [{ partId, quantity: 5, matched: false }],
    })),
    unitMaxStates: {
      plain: limits('plain', 'STANDARD', 'STANDARD'),
      special: limits('special', 'STEALTH', 'ENDO_STEEL'),
    },
  }) as unknown as ICampaign;

const ARMOR = 'standard-armor-pt';
const ARM = 'internal-structure-left_arm';

it('rates armor and structure as those of the unit that needs them', () => {
  expect(orderRating(campaign(3055, ['plain', ARMOR]), ARMOR)).toEqual({
    availability: 'C',
  });
  expect(orderRating(campaign(3055, ['special', ARMOR]), ARMOR)).toEqual({
    availability: 'E',
    ratedAs: 'stealth-armor-points',
  });
  expect(orderRating(campaign(3055, ['special', ARM]), ARM)).toEqual({
    availability: 'E',
    ratedAs: 'left-arm-frame-50-tons-endo-steel-is',
  });
  // Nobody needs it now.
  expect(orderRating(campaign(3055), ARMOR)).toEqual({ availability: 'C' });
});

it('takes the hardest to find of several units', () => {
  const both = campaign(3055, ['plain', ARMOR], ['special', ARMOR]);
  expect(orderRating(both, ARMOR).ratedAs).toBe('stealth-armor-points');
});

it('bars an order for what is extinct on that day, by its own technology', () => {
  // Endo Steel is lost from 2850 to 3035 (createISEndoSteel).
  const order = (year: number) => {
    const now = campaign(year, ['special', ARM]);
    const { ratedAs, availability } = orderRating(now, ARM);
    return asOrdered(
      now,
      createAcquisitionRequest({
        partId: ARM,
        partName: ARM,
        quantity: 5,
        isConsumable: false,
        availability: availability!,
        ...(ratedAs && { ratedAs }),
      }),
    );
  };
  expect(order(3025)).toMatchObject({ barredWhenOrdered: true });
  expect(order(3055)).not.toHaveProperty('barredWhenOrdered');
  expect(isOutOfUse(campaign(3025), ARM, 3025)).toBe(false);
});
