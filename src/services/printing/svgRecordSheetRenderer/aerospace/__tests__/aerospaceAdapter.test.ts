/**
 * Aerospace / conventional-fighter family adapter — unit tests.
 *
 * Covers `selectAerospaceTemplate` (both keys) and `bindAerospace`
 * (`PipCounts` for the 4 arcs).
 *
 * @spec openspec/changes/add-templated-vehicle-aero-proto-record-sheets/specs/record-sheet-export/spec.md
 *   (Requirement: Per-Family Record Sheet Adapters)
 */

import type {
  IAerospaceRecordSheetData,
  IRecordSheetHeader,
} from '@/types/printing';

import { AerospaceRecordSheetDataSchema } from '@/types/printing/RecordSheetSchemas';
import { AerospaceMotionType } from '@/types/unit/BaseUnitInterfaces';

import { extractAerospaceData } from '../../../recordsheet/dataExtractors.aerospace';
import { renderAerospaceSVG } from '../../aerospaceRenderer';
import { bindAerospace, computeAerospacePipCounts } from '../bindings';
import { selectAerospaceTemplate } from '../selectTemplate';

function header(
  overrides: Partial<IRecordSheetHeader> = {},
): IRecordSheetHeader {
  return {
    unitName: 'Shilone',
    chassis: 'Shilone',
    model: 'SL-15',
    tonnage: 65,
    techBase: 'Inner Sphere',
    rulesLevel: 'Standard',
    era: 'Succession Wars',
    role: 'Striker',
    battleValue: 1815,
    cost: 5_000_000,
    ...overrides,
  };
}

function aerospace(
  overrides: Partial<IAerospaceRecordSheetData> = {},
): IAerospaceRecordSheetData {
  return {
    unitType: 'aerospace',
    header: header(),
    structuralIntegrity: 8,
    fuelPoints: 400,
    safeThrust: 5,
    maxThrust: 8,
    heatSinks: {
      type: 'Single',
      count: 16,
      capacity: 16,
      integrated: 10,
      external: 6,
    },
    armorType: 'Standard Aerospace',
    armorArcs: [
      { arc: 'Nose', current: 70, maximum: 70 },
      { arc: 'Left Wing', current: 60, maximum: 60 },
      { arc: 'Right Wing', current: 60, maximum: 60 },
      { arc: 'Aft', current: 50, maximum: 50 },
    ],
    equipment: [],
    bombBaySlots: 0,
    ...overrides,
  };
}

describe('selectAerospaceTemplate', () => {
  it('maps an aerospace fighter to fighter_aerospace', () => {
    expect(selectAerospaceTemplate(aerospace({ isConventional: false }))).toBe(
      'fighter_aerospace',
    );
  });

  it('treats an omitted isConventional flag as aerospace', () => {
    expect(selectAerospaceTemplate(aerospace())).toBe('fighter_aerospace');
  });

  it('maps a conventional fighter to fighter_conventional', () => {
    expect(selectAerospaceTemplate(aerospace({ isConventional: true }))).toBe(
      'fighter_conventional',
    );
  });
});

describe('bindAerospace — PipCounts', () => {
  it('computes per-arc pip counts equal to the fighter armor stats', () => {
    const counts = computeAerospacePipCounts(aerospace());
    expect(counts).toEqual({ NOS: 70, LWG: 60, RWG: 60, AFT: 50 });
  });

  it('defaults absent arcs to zero', () => {
    const partial = aerospace({
      armorArcs: [{ arc: 'Nose', current: 30, maximum: 30 }],
    });
    expect(computeAerospacePipCounts(partial)).toEqual({
      NOS: 30,
      LWG: 0,
      RWG: 0,
      AFT: 0,
    });
  });

  it('binds text only to catalogued template IDs', () => {
    const { texts } = bindAerospace(aerospace());
    expect(texts.type).toBe('Shilone SL-15');
    expect(texts.tonnage).toBe('65');
    expect(texts.textSI).toBe('8');
    expect(texts.textArmor_NOS).toBe('70');
    expect(texts.hsType).toBe('Single');
    expect(texts.hsCount).toBe('16');
  });

  it('emits one pip fill per armed arc with the correct count', () => {
    const { pips } = bindAerospace(aerospace());
    const byGroup = Object.fromEntries(pips.map((p) => [p.groupId, p.count]));
    expect(byGroup.armorPipsNOS).toBe(70);
    expect(byGroup.armorPipsLWG).toBe(60);
    expect(byGroup.armorPipsRWG).toBe(60);
    expect(byGroup.armorPipsAFT).toBe(50);
  });
});

describe('bindAerospace & renderAerospaceSVG — small FWS kg mass formatting (PrintEntity.java:433-438)', () => {
  it.each([
    ['Boomerang Spotter Plane', 4.999, '4,999 kg'],
    ['Light FWS Drone', 0.5, '500 kg'],
  ] as const)(
    'prints genuine < 5 t Fixed-Wing Support %s (%s t) in native kg without double units',
    (_label, tonnage, expectedKg) => {
      const data = aerospace({
        isConventional: true,
        isFixedWingSupport: true,
        header: header({ tonnage }),
      });
      const parsed = AerospaceRecordSheetDataSchema.parse(data);
      expect(parsed.isFixedWingSupport).toBe(true);
      expect(parsed.header.tonnage).toBe(tonnage);

      const { texts } = bindAerospace(parsed);
      expect(texts.tonnage).toBe(expectedKg);

      const svg = renderAerospaceSVG(parsed);
      expect(svg).toContain(`>${expectedKg} · Inner Sphere · BV 1,815<`);
      expect(svg).not.toContain(`${expectedKg}t`);
      expect(svg).not.toContain(`${tonnage}t`);
    },
  );

  it('keeps 5 t medium Fixed-Wing Support in ton-standard formatting, never kg', () => {
    const data = aerospace({
      isConventional: true,
      isFixedWingSupport: true,
      header: header({ tonnage: 5 }),
    });
    const parsed = AerospaceRecordSheetDataSchema.parse(data);
    expect(bindAerospace(parsed).texts.tonnage).toBe('5');
    const svg = renderAerospaceSVG(parsed);
    expect(svg).toContain('>5t · Inner Sphere · BV 1,815<');
    expect(svg).not.toContain('5,000 kg');
  });

  it.each([false, undefined] as const)(
    'never falsely classifies non-FWS fighter (isFixedWingSupport=%s) as kg or exposes sub-hundredth tons',
    (isFixedWingSupport) => {
      const data = aerospace({
        isConventional: true,
        isFixedWingSupport,
        barRating: 6,
        header: header({ tonnage: 4.999 }),
      });
      expect(bindAerospace(data).texts.tonnage).toBe('5');
      const svg = renderAerospaceSVG(data);
      expect(svg).toContain('>5t · Inner Sphere · BV 1,815<');
      expect(svg).not.toContain('4,999 kg');
      expect(svg).not.toContain('4.999');
    },
  );

  it('never classifies a Small Craft as kg even if isFixedWingSupport is erroneously set', () => {
    const data = aerospace({
      smallCraftMotionType: AerospaceMotionType.AERODYNE,
      isFixedWingSupport: true,
      header: header({ tonnage: 4.999 }),
    });
    expect(bindAerospace(data).texts.tonnage).toBe('5');
    const svg = renderAerospaceSVG(data);
    expect(svg).toContain('>5t · Inner Sphere · BV 1,815<');
    expect(svg).not.toContain('4,999 kg');
  });

  it('hides sub-hundredth tons on non-small-support aerospace sheets while keeping 0.01 t rounding', () => {
    const mediumFws = aerospace({
      isConventional: true,
      isFixedWingSupport: true,
      header: header({ tonnage: 5.004 }),
    });
    expect(bindAerospace(mediumFws).texts.tonnage).toBe('5');
    expect(renderAerospaceSVG(mediumFws)).toContain('>5t ·');
    expect(renderAerospaceSVG(mediumFws)).not.toContain('5.004');

    const fighterDown = aerospace({
      header: header({ tonnage: 65.004 }),
    });
    expect(bindAerospace(fighterDown).texts.tonnage).toBe('65');
    expect(renderAerospaceSVG(fighterDown)).toContain('>65t ·');
    expect(renderAerospaceSVG(fighterDown)).not.toContain('65.004');

    const fighterUp = aerospace({
      header: header({ tonnage: 65.005 }),
    });
    expect(bindAerospace(fighterUp).texts.tonnage).toBe('65.01');
    expect(renderAerospaceSVG(fighterUp)).toContain('>65.01t ·');
  });

  it('prints unavailable for non-finite, non-positive, or sub-displayable tonnages', () => {
    const cases: Array<{ tonnage: number; isFixedWingSupport?: boolean }> = [
      { tonnage: 0, isFixedWingSupport: true },
      { tonnage: -1, isFixedWingSupport: true },
      { tonnage: Number.NaN, isFixedWingSupport: true },
      { tonnage: Number.POSITIVE_INFINITY, isFixedWingSupport: true },
      { tonnage: 0.0004, isFixedWingSupport: true },
      { tonnage: 0, isFixedWingSupport: false },
      { tonnage: -5, isFixedWingSupport: false },
      { tonnage: Number.NaN, isFixedWingSupport: false },
      { tonnage: 0.004, isFixedWingSupport: false },
    ];
    for (const { tonnage, isFixedWingSupport } of cases) {
      const data = aerospace({
        isConventional: true,
        isFixedWingSupport,
        header: header({ tonnage }),
      });
      expect(bindAerospace(data).texts.tonnage).toBe('unavailable');
      const svg = renderAerospaceSVG(data);
      expect(svg).toContain('>unavailable · Inner Sphere · BV 1,815<');
      expect(svg).not.toContain('unavailablet');
      expect(svg).not.toContain('0 kg');
    }
  });

  it('extractAerospaceData preserves explicit FWS flag and blocks it for small craft', () => {
    const base = {
      id: 'a-1',
      name: 'Boomerang',
      chassis: 'Boomerang',
      model: 'Spotter Plane',
      tonnage: 4.999,
      techBase: 'Inner Sphere',
      rulesLevel: 'Standard',
      era: 'Succession Wars',
      isConventional: true,
      barRating: 5,
    };
    const fws = extractAerospaceData({ ...base, isFixedWingSupport: true });
    expect(fws.isFixedWingSupport).toBe(true);
    expect(bindAerospace(fws).texts.tonnage).toBe('4,999 kg');

    const nonFws = extractAerospaceData(base);
    expect(nonFws.isFixedWingSupport).toBe(false);
    expect(bindAerospace(nonFws).texts.tonnage).toBe('5');

    const smallCraft = extractAerospaceData({
      ...base,
      isFixedWingSupport: true,
      smallCraftMotionType: AerospaceMotionType.AERODYNE,
    });
    expect(smallCraft.isFixedWingSupport).toBe(false);
    expect(bindAerospace(smallCraft).texts.tonnage).toBe('5');
  });
});
