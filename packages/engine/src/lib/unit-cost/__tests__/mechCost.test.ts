/**
 * BattleMech C-bill price against real unit files and the real equipment
 * catalog. Every expected total is worked by hand from the pinned MegaMek rule
 * (48fcb2f64, cost/MekCostCalculator.java), never read back from the function.
 * Order of the hand sums: cockpit, life support, sensors, musculature,
 * structure, actuators, engine, gyro, jump jets, heat sinks, armor, then
 * weapons and equipment (with ammunition and Clan CASE).
 */
import fs from 'node:fs';
import path from 'node:path';

import { calculateMechCost, type IMechCostUnit } from '../mechCost';
import {
  createEquipmentPriceLookup,
  type IPricedEquipment,
} from '../priceLookup';

const DATA = path.join(process.cwd(), 'public/data');

function catalogItems(directory: string): IPricedEquipment[] {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    if (entry.isDirectory()) return catalogItems(file);
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as {
      items?: IPricedEquipment[];
    };
    return parsed.items ?? [];
  });
}

const priceOf = createEquipmentPriceLookup(
  catalogItems(path.join(DATA, 'equipment/official')),
);

function unit(file: string): IMechCostUnit {
  return JSON.parse(
    fs.readFileSync(path.join(DATA, 'units/battlemechs', file), 'utf8'),
  ) as IMechCostUnit;
}

const ATLAS = '2-star-league/standard/Atlas AS7-D.json';

/** Rename up to `limit` left torso slots, and empty the other matches. */
function withSlots(
  source: IMechCostUnit,
  from: string,
  to: string,
  limit = Number.POSITIVE_INFINITY,
): IMechCostUnit {
  let renamed = 0;
  const cells = source.criticalSlots?.LEFT_TORSO ?? [];
  return {
    ...source,
    criticalSlots: {
      ...source.criticalSlots,
      LEFT_TORSO: cells.map((cell) => {
        if (cell !== from) return cell;
        return renamed++ < limit ? to : null;
      }),
    },
  };
}

describe('calculateMechCost', () => {
  it('matches the published price of the Atlas AS7-D', () => {
    // 200000 + 50000 + 200000 + 200000 + 40000 + 116000 + 2000000 + 900000
    // + 0 + 20000 + 190000 (19 t) = 3916000
    // 4 ML 160000 + LRM 20 250000 + SRM 6 80000 + AC/20 300000
    // + ammo (2 x 10000 + 2 x 30000 + 27000) = 897000
    // 4813000 x 2.00 (100 t) = 9626000, the Master Unit List price.
    expect(calculateMechCost(unit(ATLAS), priceOf)).toEqual({
      total: 9_626_000,
      unpriced: [],
    });
  });

  it('matches the published price of the Locust LCT-1V', () => {
    // 200000 + 50000 + 40000 + 40000 + 8000 + 18000 (no lower arms)
    // + 213333.33 + 600000 + 0 + 0 + 40000 (4 t)
    // 2 MG 10000 + ML 40000 + MG ammo 1000 = 51000
    // 1260333.33 x 1.20 (20 t) = 1512400
    expect(
      calculateMechCost(
        unit('1-age-of-war/standard/Locust LCT-1V.json'),
        priceOf,
      ),
    ).toEqual({ total: 1_512_400, unpriced: [] });
  });

  it('prices a Clan omni with Clan CASE (Mad Cat Prime, the Timber Wolf)', () => {
    // 200000 + 50000 + 150000 + 150000 + 120000 (endo) + 75000
    // + 7500000 (XL 375) + 1200000 + 0 + 102000 (17 doubles)
    // + 240000 (12 t ferro at 20000) = 9787000
    // 2 ER large 400000 + 2 ER medium 160000 + 2 LRM 20 500000
    // + pulse 60000 + 2 MG 10000 + LRM ammo 60000 + MG ammo 1000
    // + Clan CASE in both side torsos 100000 = 1291000
    // 11078000 x 1.25 (omni) x 1.75 (75 t) = 24233125
    expect(
      calculateMechCost(
        unit('3-succession-wars/advanced/Mad Cat Prime.json'),
        priceOf,
      ),
    ).toEqual({ total: 24_233_125, unpriced: [] });
  });

  it('prices an XL, endo steel, double heat sink design (Hermes II HER-5SA)', () => {
    // 200000 + 50000 + 80000 + 80000 + 64000 + 43200 (one hand) + 2560000
    // + 900000 + 0 + 60000 (10 doubles, none free) + 80000 = 4117200
    // flamer 7500 + large pulse 175000 + Ultra AC/5 200000 + ammo 9000 = 391500
    // 4508700 x 1.40 = 6312180
    expect(
      calculateMechCost(
        unit('5-civil-war/advanced/Hermes II HER-5SA.json'),
        priceOf,
      ),
    ).toEqual({ total: 6_312_180, unpriced: [] });
  });

  it('prices jump jets (Griffin GRF-1N)', () => {
    // 200000 + 50000 + 110000 + 110000 + 22000 + 63800 + 1008333.33
    // + 900000 + 275000 (5 x 5 x 55 x 200) + 4000 + 95000 = 2838133.33
    // PPC 200000 + LRM 10 100000 + 2 t ammo 60000 = 360000
    // 3198133.33 x 1.55 = 4957106.666..., rounded up to the cent
    expect(
      calculateMechCost(
        unit('1-age-of-war/standard/Griffin GRF-1N.json'),
        priceOf,
      ),
    ).toEqual({ total: 4_957_106.67, unpriced: [] });
  });

  it('prices a quad (Goliath GOL-1H)', () => {
    // 200000 + 50000 + 160000 + 160000 + 32000 + 112000 (four legs)
    // + 1706666.67 + 1200000 + 0 + 14000 + 145000
    // 2 LRM 10 200000 + 2 MG 10000 + PPC 200000 + ammo 1000 + 60000 = 471000
    // 4250666.67 x 1.80 = 7651200
    expect(
      calculateMechCost(
        unit('2-star-league/standard/Goliath GOL-1H.json'),
        priceOf,
      ),
    ).toEqual({ total: 7_651_200, unpriced: [] });
  });

  it('prices a weight-dependent hatchet (Hatchetman HCT-3F)', () => {
    // 200000 + 50000 + 90000 + 90000 + 18000 + 52200 + 540000 + 600000
    // + 144000 + 2000 + 65000 = 1851200
    // 2 ML 80000 + AC/10 200000 + hatchet 15000 (3 t)
    // + 2 t ammo at 6000 (AmmoType.java:4653) = 307000
    // 2158200 x 1.45 = 3129390
    expect(
      calculateMechCost(
        unit('3-succession-wars/standard/Hatchetman HCT-3F.json'),
        priceOf,
      ),
    ).toEqual({ total: 3_129_390, unpriced: [] });
  });

  it('prices an armor the editor cannot select (industrial)', () => {
    // Atlas with industrial armor: 304 points / 10.72 = 28.5 t at 5000
    // = 142500, where Standard is 190000: (4813000 - 47500) x 2
    const atlas = unit(ATLAS);
    const result = calculateMechCost(
      { ...atlas, armor: { ...atlas.armor, type: 'INDUSTRIAL' } },
      priceOf,
    );
    expect(result).toEqual({ total: 9_531_000, unpriced: [] });
  });

  it('sizes an Inner Sphere torpedo tube as its own launcher, not the Clan one', () => {
    // MegaMek prices and sizes an SRT 6 as an SRM 6, so the total holds
    // (weapons/srts/innerSphere/ISSRT6.java: two slots, 80000).
    const atlas = withSlots(unit(ATLAS), 'SRM 6', 'SRT 6');
    expect(calculateMechCost(atlas, priceOf)).toEqual({
      total: 9_626_000,
      unpriced: [],
    });
  });

  it.each([
    ['a null signature system', 'Mek Null Signature System', 1_400_000],
    ['a void signature system', 'Mek Void Signature System', 2_000_000],
    ['a chameleon shield', 'Chameleon Light Polarization Shield', 600_000],
    ['a dumper', 'Dumper (Rear)', 5_000],
    ['an ejection seat', 'Ejection Seat (Industrial Mech)', 25_000],
    ['a sprayer', 'MechSprayer', 1_000],
    ['an ER flamer', 'ER Flamer', 15_000],
    ['fluid gun ammunition', 'ISFluidGun Ammo', 500],
    ['nail gun ammunition', 'IS Ammo Nail/Rivet - Full', 300],
    ['shaped-charge mortar shells', 'Clan Ammo SC Mortar-4', 28_000],
  ])('prices %s', (_, name, price) => {
    // Added to the Atlas's head: (4813000 + price) x 2
    const atlas = unit(ATLAS);
    const slots = atlas.criticalSlots ?? {};
    const result = calculateMechCost(
      {
        ...atlas,
        criticalSlots: { ...slots, HEAD: [...(slots.HEAD ?? []), name] },
      },
      priceOf,
    );
    expect(result).toEqual({ total: 9_626_000 + 2 * price, unpriced: [] });
  });

  it('adds the single shot of a one-shot launcher', () => {
    // SRM 6 (80000) becomes an SRM 4 (OS) launcher 30000 plus its bin 27000:
    // (4813000 - 23000) x 2
    const atlas = withSlots(unit(ATLAS), 'SRM 6', 'ISSRM4OS', 1);
    expect(calculateMechCost(atlas, priceOf)).toEqual({
      total: 9_580_000,
      unpriced: [],
    });
  });

  it('applies the good reputation quirk before the weight multiplier', () => {
    // 9626000 x 1.1f (1.10000002384...), rounded up to the cent
    const atlas = { ...unit(ATLAS), quirks: ['good_rep_1'] };
    expect(calculateMechCost(atlas, priceOf).total).toBe(10_588_600.23);
  });

  it('names what the price lookup does not know instead of counting it as free', () => {
    const result = calculateMechCost(unit(ATLAS), (id, kind) =>
      id === 'ac-20' ? undefined : priceOf(id, kind),
    );
    // Atlas without the 300000 AC/20: (4813000 - 300000) x 2
    expect(result).toEqual({ total: 9_026_000, unpriced: ['Autocannon/20'] });
  });

  it('names a system the price lookup does not know', () => {
    const atlas = unit(ATLAS);
    const result = calculateMechCost(
      {
        ...atlas,
        criticalSlots: {
          ...atlas.criticalSlots,
          HEAD: ['Mek Null Signature System'],
        },
      },
      (id, kind) =>
        id === 'mek-null-signature-system' ? undefined : priceOf(id, kind),
    );
    expect(result.unpriced).toEqual(['Mek Null Signature System']);
  });

  // Each total is (systems + structure + weapons and equipment) x weight
  // multiplier; systems are listed as cockpit + life support + sensors +
  // musculature + structure + actuators + engine + gyro + jets + sinks + armor.
  it.each([
    // 100000 + 50000 + 40000 + 40000 + 6000 + 23200 + 53333.33 + 300000
    // + 0 + 0 + 4500 = 617033.33
    // Large Laser 100000 + booby trap 100000 + drone operating system
    // 30000 (MiscType.java:728: 20/10 + 0.5 = 2.5 t x 10000 + 5000)
    // 847033.33 x 1.05 (industrial, 20 t)
    [
      'a drone operating system',
      '4-clan-invasion/standard/Shugosha LAW-QM1 Q-Mech.json',
      889_385,
    ],
    // 200000 + 50000 + 100000 + 100000 + 320000 + 70000 + 4000000 + 900000
    // + 0 + 72000 + 180000 = 5992000
    // 5 Clan ER medium 400000 + ram plate 50000 (MiscType.java:849: 5 t)
    // + 3 spikes 7500 + Clan MASC 300 x 2 x 1000
    // 7049500 x 1.50
    ['a ram plate', '6-dark-age/standard/Rhino Unknown.json', 10_574_250],
    // 200000 + 50000 + 100000 + 100000 + 80000 + 54000 + 4000000 + 900000
    // + 0 + 66000 + 135000 = 5685000
    // C3 launcher 400000 + 4 bins of C3 sensors 400000 + ER PPC 300000
    // + pulse 60000 + probe 500000 + Angel ECM 750000 + TAG 50000
    // 8145000 x 1.50
    ['C3 sensors', '5-civil-war/standard/Tessen TSN-X-4.json', 12_217_500],
    // 100000 + 50000 + 120000 + 120000 + 18000 + 84000 + 960000 + 900000
    // + 0 + 0 + 95000 = 2447000
    // 4 MG 20000 + ammo 1000 + 4 RL 20 180000 + their 4 shots 8000
    // (AmmoType.java:10399-10428) + chainsaw 100000 + backhoe 50000
    // + 2 ML 80000; 2886000 x 1.15 (industrial, 60 t)
    [
      'the shot of a prototype rocket launcher',
      '3-succession-wars/standard/Daedalus GTX2 (Militarized).json',
      3_318_900,
    ],
    // 200000 + 50000 + 70000 + 70000 + 56000 + 40600 + 571666.67 + 900000
    // + 0 + 60000 + 130000 = 2148266.67
    // 4 ER medium 320000 + probe 500000 + supercharger 245 x 10000
    // + 2 shoulder turrets, each 2 t of weapons: 0.5 t x 10000
    // (MiscType.java:544-567); 5428266.67 x 1.35
    [
      'shoulder turrets',
      '5-civil-war/standard/Stiletto STO-6X.json',
      7_328_160,
    ],
    // 175000 + 50000 + 140000 + 140000 + 112000 + 98000 + 1306666.67
    // + 900000 + 0 + 60000 + 125000 = 3106666.67
    // 2 light PPC 300000 + 2 capacitors 300000 + improved heavy gauss 700000
    // + CASE II 175000 + 2 bins 40000 + C3 slave 250000 + quad turret with
    // 6 t of weapons: 1 t x 10000; 4881666.67 x 1.70
    [
      'a quad turret',
      '5-civil-war/experimental/Barghest BGS-4X.json',
      8_298_833.34,
    ],
    // 750000 + 50000 + 120000 + 960000 + 96000 + 69600 + 1200000 + 1800000
    // + 0 + 4000 + 600000 = 5649600
    // hoist 50000 + 2 ML 80000 + ECM 200000 + PPC 200000 + TAG 50000
    // + head turret, mounted in the center torso, with the 7 t head PPC:
    // 1 t x 10000; 6239600 x 1.60
    ['a head turret', '5-civil-war/standard/Quickdraw QKD-8X.json', 9_983_360],
    // 200000 + 50000 + 60000 + 60000 + 9000 + 34800 + 240000 + 600000
    // + 96000 (4 UMU) + 0 + armor by location (MekCostCalculator.java:139-142:
    // reactive arms 16/16 t x 30000, reflective side torsos 16/16 t x 30000,
    // heavy industrial rest 32/16 t x 10000) = 1429800
    // sealing 6750 + ER small 11250 + SRT 6 (2 slots, one tube) 80000 + ammo 27000
    // + HarJel 120000; 1674800 x 1.075 (industrial, 30 t)
    [
      'patchwork armor',
      '5-civil-war/standard/Spindrift Aquatic SecurityMech SDT-1.json',
      1_800_410,
    ],
    // One structure type in every location is priced on the unit's tonnage
    // (MekCostCalculator.java:89; Mek.java:969-974).
    // 200000 + 50000 + 120000 + 120000 + 24000 + 64800 + 960000 + 900000
    // + 0 + 8000 + 90000 = 2536800
    // 4 ML 160000 + PPC 200000 + LRM 20 250000 + 2 bins 60000
    // 3206800 x 1.60
    [
      'locations of different tonnage with one structure type',
      '3-succession-wars/standard/Hybrid Rifleman RFL-3N (Sneede).json',
      5_130_880,
    ],
  ])('prices %s', (_, file, total) => {
    expect(calculateMechCost(unit(file), priceOf)).toEqual({
      total,
      unpriced: [],
    });
  });

  it('leaves locations with different structure types unpriced', () => {
    const gustav = unit('5-civil-war/standard/Schwerer Gustav Unknown.json');
    expect(calculateMechCost(gustav, priceOf).unpriced).toContain(
      'mixed internal structure',
    );
  });

  it('leaves patchwork ferro of unknown technology unpriced', () => {
    // Zeus-X arms and legs are reactive (2); 1 is ferro-fibrous, whose points
    // per ton differ between Inner Sphere and Clan.
    const zeus = unit('4-clan-invasion/standard/Zeus-X ZEU-X.json');
    const result = calculateMechCost(
      {
        ...zeus,
        techBase: 'MIXED',
        armor: {
          ...zeus.armor!,
          typeByLocation: { ...zeus.armor?.typeByLocation, HEAD: 1 },
        },
      },
      priceOf,
    );
    expect(result.unpriced).toEqual(['armor PATCHWORK']);
  });

  it('names a component it cannot identify', () => {
    const result = calculateMechCost(
      { ...unit(ATLAS), cockpit: 'HOLOGRAPHIC' },
      priceOf,
    );
    expect(result.unpriced).toEqual(['cockpit HOLOGRAPHIC']);
  });
});
