/**
 * Pure owner unit tests for `supportArmorEdit.ts` across ground Support Vehicle
 * (`number | null`) and Fixed-Wing Support (`number | undefined` + patchwork
 * metadata) edit contracts.
 *
 * Pinned upstream authority:
 * - MegaMek 48fcb2f64a1b3f2d575707ce5653dad64927b587:
 *   SupportTank.java:67-76, SupportVTOL.java:64-73, FixedWingSupport.java:84-93,
 *   BLKFile.java:484-532,921,1061, TestSupportVehicle.java:630-639
 * - MegaMekLab 62bf19360382049e2e6a1e8f24e859e27bdc5878:
 *   SVArmorTab.java:132-151,172-179
 */
import { ArmorTypeEnum } from '@/types/construction/ArmorType';
import { usesFixedWingBarArmor } from '@/types/construction/SupportArmorCodes';
import {
  editSupportArmorType,
  editSupportBarMaterialRating,
  editSupportProtectionRating,
} from '@/types/construction/supportArmorEdit';
import { getSupportArmorBarRating } from '@/utils/construction/vehicle/armor';

describe('editSupportProtectionRating', () => {
  it('preserves implicit BAR material when protection diverges or clears, and normalizes when matching again', () => {
    // Ground (number | null): same BAR 10 -> split 6 -> absent null -> back to same BAR 10
    const split = editSupportProtectionRating(
      {
        isSupport: true,
        armorType: ArmorTypeEnum.STANDARD,
        usesBarArmor: true,
        barRating: 10 as number | null,
        barMaterialRating: undefined,
      },
      6,
    );
    expect(split).toEqual({ barRating: 6, barMaterialRating: 10 });

    const cleared = editSupportProtectionRating(
      {
        isSupport: true,
        armorType: ArmorTypeEnum.STANDARD,
        usesBarArmor: true,
        barRating: 10 as number | null,
        barMaterialRating: undefined,
      },
      null,
    );
    expect(cleared).toEqual({ barRating: null, barMaterialRating: 10 });

    const rejoined = editSupportProtectionRating(
      {
        isSupport: true,
        armorType: ArmorTypeEnum.STANDARD,
        usesBarArmor: true,
        barRating: 6 as number | null,
        barMaterialRating: 10,
      },
      10,
    );
    expect(rejoined).toEqual({ barRating: 10, barMaterialRating: undefined });
  });

  it('composes usesFixedWingBarArmor for legacy FWS undefined usesBarArmor and undefined absent protection', () => {
    const legacyFws = {
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: undefined as boolean | undefined,
      barRating: 10 as number | undefined,
      barMaterialRating: undefined as number | undefined,
    };
    const usesBar = usesFixedWingBarArmor(
      legacyFws,
      legacyFws.armorType === ArmorTypeEnum.STANDARD,
    );
    expect(usesBar).toBe(true);

    expect(
      editSupportProtectionRating(
        {
          isSupport: true,
          armorType: legacyFws.armorType,
          usesBarArmor: usesBar,
          barRating: legacyFws.barRating,
          barMaterialRating: legacyFws.barMaterialRating,
        },
        6,
      ),
    ).toEqual({ barRating: 6, barMaterialRating: 10 });

    expect(
      editSupportProtectionRating(
        {
          isSupport: true,
          armorType: legacyFws.armorType,
          usesBarArmor: usesBar,
          barRating: legacyFws.barRating,
          barMaterialRating: legacyFws.barMaterialRating,
        },
        undefined,
      ),
    ).toEqual({ barRating: undefined, barMaterialRating: 10 });
  });

  it('never materializes barMaterialRating on non-BAR, Patchwork, or per-arc patchwork states', () => {
    expect(
      editSupportProtectionRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.COMMERCIAL,
          usesBarArmor: false,
          barRating: 5 as number | null,
        },
        8,
      ),
    ).toEqual({ barRating: 8 });

    expect(
      editSupportProtectionRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.PATCHWORK,
          usesBarArmor: true,
          barRating: 10 as number | null,
        },
        6,
      ),
    ).toEqual({ barRating: 6 });

    expect(
      editSupportProtectionRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: true,
          barRating: 10 as number | undefined,
          hasPatchworkDetails: true,
        },
        6,
      ),
    ).toEqual({ barRating: 6 });
  });

  it('never erases a malformed explicit barMaterialRating when protection changes', () => {
    const patch = editSupportProtectionRating(
      {
        isSupport: true,
        armorType: ArmorTypeEnum.STANDARD,
        usesBarArmor: true,
        barRating: 6 as number | null,
        barMaterialRating: 11,
      },
      7,
    );
    expect(patch).toEqual({ barRating: 7 });
    expect(patch).not.toHaveProperty('barMaterialRating');
  });

  it('returns null (no-op) for non-support units, invalid ratings, and unchanged values', () => {
    expect(
      editSupportProtectionRating(
        {
          isSupport: false,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: false,
          barRating: null as number | null,
        },
        6,
      ),
    ).toBeNull();

    for (const bad of [0, 1, 11, 5.5, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(
        editSupportProtectionRating(
          {
            isSupport: true,
            armorType: ArmorTypeEnum.STANDARD,
            usesBarArmor: true,
            barRating: 10 as number | null,
          },
          bad,
        ),
      ).toBeNull();
    }

    expect(
      editSupportProtectionRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: true,
          barRating: 10 as number | null,
        },
        10,
      ),
    ).toBeNull();
  });
});

describe('editSupportBarMaterialRating', () => {
  it('switches into uniform BAR from non-BAR or Patchwork and normalizes matching ratings', () => {
    expect(
      editSupportBarMaterialRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.PATCHWORK,
          usesBarArmor: false,
          barRating: 10,
          hasPatchworkDetails: true,
        },
        7,
      ),
    ).toEqual({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: 7,
    });

    expect(
      editSupportBarMaterialRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.COMMERCIAL,
          usesBarArmor: false,
          barRating: 5,
        },
        5,
      ),
    ).toEqual({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: undefined,
    });

    // Clearing patchwork details even when material matches existing protection is NOT a no-op
    expect(
      editSupportBarMaterialRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: true,
          barRating: 10,
          hasPatchworkDetails: true,
        },
        10,
      ),
    ).toEqual({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: true,
      barMaterialRating: undefined,
    });
  });

  it('returns null on no-ops, invalid material ratings, and non-support units, and clears explicit overrides', () => {
    expect(
      editSupportBarMaterialRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: true,
          barRating: 10,
          barMaterialRating: undefined,
        },
        10,
      ),
    ).toBeNull();

    expect(
      editSupportBarMaterialRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: true,
          barRating: 6,
          barMaterialRating: 10,
        },
        10,
      ),
    ).toBeNull();

    expect(
      editSupportBarMaterialRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: true,
          barRating: 6,
          barMaterialRating: 10,
        },
        undefined,
      ),
    ).toEqual({ barMaterialRating: undefined });

    expect(
      editSupportBarMaterialRating(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: true,
          barRating: 10,
          barMaterialRating: undefined,
        },
        undefined,
      ),
    ).toBeNull();

    expect(
      editSupportBarMaterialRating(
        {
          isSupport: false,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: false,
          barRating: null,
        },
        7,
      ),
    ).toBeNull();

    for (const bad of [0, 1, 11, 4.5, Number.NaN]) {
      expect(
        editSupportBarMaterialRating(
          {
            isSupport: true,
            armorType: ArmorTypeEnum.STANDARD,
            usesBarArmor: true,
            barRating: 10,
          },
          bad,
        ),
      ).toBeNull();
    }
  });
});

describe('editSupportArmorType', () => {
  it('assigns uniform non-BAR default rating on support units and preserves barRating on Patchwork', () => {
    expect(
      editSupportArmorType(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: false,
          barRating: null as number | null,
        },
        ArmorTypeEnum.STANDARD,
        getSupportArmorBarRating,
      ),
    ).toEqual({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: false,
      barMaterialRating: undefined,
      barRating: 10,
    });

    expect(
      editSupportArmorType(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: true,
          barRating: 7 as number | null,
          barMaterialRating: 2,
        },
        ArmorTypeEnum.COMMERCIAL,
        getSupportArmorBarRating,
      ),
    ).toEqual({
      armorType: ArmorTypeEnum.COMMERCIAL,
      usesBarArmor: false,
      barMaterialRating: undefined,
      barRating: 5,
    });

    // Legacy FWS with usesBarArmor: undefined still transitions to explicit false
    expect(
      editSupportArmorType(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: undefined,
          barRating: 10 as number | undefined,
        },
        ArmorTypeEnum.STANDARD,
        getSupportArmorBarRating,
      ),
    ).toEqual({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: false,
      barMaterialRating: undefined,
      barRating: 10,
    });

    // Patchwork clears BAR material without fabricating barRating: 10
    expect(
      editSupportArmorType(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: true,
          barRating: 6 as number | null,
          barMaterialRating: 2,
        },
        ArmorTypeEnum.PATCHWORK,
        getSupportArmorBarRating,
      ),
    ).toEqual({
      armorType: ArmorTypeEnum.PATCHWORK,
      usesBarArmor: false,
      barMaterialRating: undefined,
    });
  });

  it('returns null on no-op armor type edits and clears extra metadata when present', () => {
    expect(
      editSupportArmorType(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: false,
          barRating: 10 as number | null,
          barMaterialRating: undefined,
        },
        ArmorTypeEnum.STANDARD,
        getSupportArmorBarRating,
      ),
    ).toBeNull();

    expect(
      editSupportArmorType(
        {
          isSupport: true,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: false,
          barRating: 10 as number | undefined,
          barMaterialRating: undefined,
          hasExtraArmorMetadata: true,
        },
        ArmorTypeEnum.STANDARD,
        getSupportArmorBarRating,
      ),
    ).toEqual({
      armorType: ArmorTypeEnum.STANDARD,
      usesBarArmor: false,
      barMaterialRating: undefined,
      barRating: 10,
    });

    expect(
      editSupportArmorType(
        {
          isSupport: false,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: undefined,
          barRating: null as number | null,
        },
        ArmorTypeEnum.STANDARD,
        getSupportArmorBarRating,
      ),
    ).toBeNull();

    expect(
      editSupportArmorType(
        {
          isSupport: false,
          armorType: ArmorTypeEnum.STANDARD,
          usesBarArmor: undefined,
          barRating: null as number | null,
        },
        ArmorTypeEnum.FERRO_FIBROUS_IS,
        getSupportArmorBarRating,
      ),
    ).toEqual({
      armorType: ArmorTypeEnum.FERRO_FIBROUS_IS,
    });
  });
});
