/**
 * One real unit for each BattleMech pricing rule that is easy to miss. The hand
 * sums follow MegaMek 48fcb2f64 (cost/MekCostCalculator.java) in the order of
 * mechCost.test.ts.
 */
import { calculateMechCost } from '../mechCost';
import { priceOf, unit } from './mechCost.test-helpers';

describe('calculateMechCost rules', () => {
  it.each([
    // 200000 + 50000 + 40000 + 40000 + 8000 + 23200 + 160000 + 600000
    // + 144000 (6 x 6 x 20 x 200) + 0 (10 single sinks) + full head ejection 1725000 (MekCostCalculator.java:124) + 60000
    // 2 RL 15 60000 + ER medium 80000 + their 2 shots 3000
    // 3193200 x 1.20
    [
      'full head ejection',
      '4-clan-invasion/advanced/Stinger STG-5R.json',
      3_831_840,
    ],
    // 200000 + 50000 + 60000 + 60000 + 48000 + 34800 + 300000 + 600000 + 0
    // + 2000 + 60000 = 1414800
    // 3 ML 120000 + 2 LRM 5 60000 + 2 Artemis IV 200000 + 2 Artemis-capable
    // bins at twice 30000 (AmmoType.java:16857-16864); 1914800 x 1.30
    [
      'Artemis-capable rounds',
      '4-clan-invasion/advanced/Hammer HMR-3M.json',
      2_489_240,
    ],
    // 200000 + 50000 + 120000 + 120000 + 24000 + 69600 + 960000 + 900000
    // + 432000 (prototype improved jets pay 200: 6 x 6 x 60 x 200,
    // Mek.java:2015-2031) + 10000 (15 single sinks) + 100000
    // small laser 11250 + PPC 200000 + ML 40000 + LRM 10 100000 + ammo 60000
    // + 5 prototype double sinks at 18000; 3486850 x 1.60
    [
      'prototype jets and sinks',
      '3-succession-wars/standard/Super-Griffin GRF-2N-X.json',
      5_578_960,
    ],
    // 700000 + 50000 + 110000 + 110000 + 22000 + 77000 + 2420000 + 900000
    // + 132000 (jump booster, 4 x 4 x 55 x 150, not charged again as an item)
    // + 60000 + 135000; ER medium 80000 + medium X-pulse 110000 + C3 master
    // 1500000 + ER large 200000; 6606000 x 1.55
    [
      'a mechanical jump booster',
      '6-dark-age/standard/Thunder Fox TFT-C3.json',
      10_239_300,
    ],
    // 200000 + 50000 + 100000 + 800000 + 80000 + 58000 + 3333333.33 + 900000
    // + 160000 (jump 5, less 1 for modular armor: 4 x 4 x 50 x 200) + 60000
    // + 105000; weapons and equipment 649000; 6495333.33 x 1.50
    [
      'jump jets under modular armor',
      '6-dark-age/standard/Trebuchet TBT-XK7.json',
      9_743_000,
    ],
    // 200000 + 50000 + 40000 + 40000 + 32000 + 18000 + 533333.33 + 300000
    // + 100000 + 60000 (10 double) + 70000 = 1443333.33
    // 10 compact sinks at 3000 (MiscType.java:6960-6991) + MML 5 75000 + bins
    // 57000 + ER small 11250 + re-engineered small 25000 + CASE 50000
    // 1691583.33 x 1.20
    [
      'compact heat sinks',
      '6-dark-age/standard/Hornet HNT-181.json',
      2_029_900,
    ],
    // 200000 + 50000 + 140000 + 140000 + 112000 + 75600 + 6533333.33
    // + 1200000 + 0 + 72000 + 140000; weapons and ammunition 1023250
    // + 3 CASE: two mounted and one the loader adds (Mek.java:3391-3420)
    // 9836183.33 x 1.70, rounded up to the cent
    [
      'the Clan CASE that loading adds',
      '3-succession-wars/standard/Excalibur EXC-B2b-EC.json',
      16_721_511.67,
    ],
    // 200000 + 50000 + 60000 + 60000 + 48000 + 42000 + 360000 + 600000 + 0
    // + 60000 + 60000 = 1540000; lasers 280000 + 4 LMG 20000 + ammo 500
    // + robotic control 20000 (30 t: 1.5 t x 10000 + 5000); 1860500 x 1.30
    [
      'gear with no critical slot',
      '5-civil-war/experimental/Revenant UBM-1A.json',
      2_418_650,
    ],
  ])('prices %s', (_, file, total) => {
    expect(calculateMechCost(unit(file), priceOf)).toEqual({
      total,
      unpriced: [],
    });
  });
});
