/**
 * Deep trace units in the 1-2% band to find which BV component is off.
 * Compare DEF vs OFF contribution to the error.
 */
import { hasBvBreakdown, loadBvValidationReport } from './bv-analysis-helpers';

const report = loadBvValidationReport();

const valid = report.allResults.filter(hasBvBreakdown);
const near = valid.filter(
  (x) => Math.abs(x.percentDiff) > 1 && Math.abs(x.percentDiff) <= 2,
);

// For each unit in the 1-2% band, compute what the DEF and OFF would need to be
console.log('=== 1-2% BAND: DEF vs OFF CONTRIBUTION ===');
console.log(
  'Unit                                    pctDiff  ref    calc   def    off    cockpit  defNeeded  offNeeded  defErr  offErr',
);

// Better approach: look at units where we can compare specific components
// Focus on simple units (no halved weapons) to minimize complexity
console.log('\n=== SIMPLE UNIT TRACES (1-2% band, no halved weapons) ===');
const simple = near.filter((x) => (x.breakdown?.halvedWeaponCount || 0) === 0);
console.log(
  `Simple units (no halved weapons): ${simple.length}/${near.length}`,
);

// For simple units, the OFF should be: weaponBV * speedFactor + ammoBV * speedFactor + physicalBV + weightBonus
// Check if there's a consistent overcount in OFF vs DEF
for (const r of simple
  .sort((a, b) => b.percentDiff - a.percentDiff)
  .slice(0, 15)) {
  const b = r.breakdown;
  const diff = r.calculatedBV - r.indexBV;
  console.log(
    `  ${r.unitId.padEnd(40)} diff=${diff.toString().padStart(4)} (${r.percentDiff.toFixed(1).padStart(5)}%) def=${b.defensiveBV?.toFixed(0)} off=${b.offensiveBV?.toFixed(0)} wBV=${b.weaponBV?.toFixed(0)} aBV=${b.ammoBV} pBV=${b.physicalWeaponBV?.toFixed(0)} SF=${b.speedFactor} DF=${b.defensiveFactor} HE=${b.heatEfficiency}`,
  );
}
console.log('  --- undercalculated ---');
for (const r of simple
  .sort((a, b) => a.percentDiff - b.percentDiff)
  .slice(0, 15)) {
  const b = r.breakdown;
  const diff = r.calculatedBV - r.indexBV;
  console.log(
    `  ${r.unitId.padEnd(40)} diff=${diff.toString().padStart(4)} (${r.percentDiff.toFixed(1).padStart(5)}%) def=${b.defensiveBV?.toFixed(0)} off=${b.offensiveBV?.toFixed(0)} wBV=${b.weaponBV?.toFixed(0)} aBV=${b.ammoBV} pBV=${b.physicalWeaponBV?.toFixed(0)} SF=${b.speedFactor} DF=${b.defensiveFactor} HE=${b.heatEfficiency}`,
  );
}

// Also check: CLAN undercalculated pattern
console.log('\n=== CLAN UNDERCALCULATED IN 1-2% BAND ===');
const clanUnder = near.filter(
  (x) => x.percentDiff < -1 && x.breakdown?.techBase === 'CLAN',
);
for (const r of clanUnder.sort((a, b) => a.percentDiff - b.percentDiff)) {
  const b = r.breakdown;
  const diff = r.calculatedBV - r.indexBV;
  console.log(
    `  ${r.unitId.padEnd(40)} diff=${diff.toString().padStart(4)} (${r.percentDiff.toFixed(1).padStart(5)}%) def=${b.defensiveBV?.toFixed(0)} off=${b.offensiveBV?.toFixed(0)} wBV=${b.weaponBV?.toFixed(0)} aBV=${b.ammoBV} SF=${b.speedFactor} DF=${b.defensiveFactor} HE=${b.heatEfficiency} halved=${b.halvedWeaponCount}`,
  );
}
