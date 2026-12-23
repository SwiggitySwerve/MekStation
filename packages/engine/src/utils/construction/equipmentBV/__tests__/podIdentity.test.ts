// MegaMek 48fcb2f64, MiscType.java:4871-4886, AmmoType.java:10714-10944,15410-15418.
import { isAmmunitionEquipmentId } from '../catalogLoader';
import { getAmmunitionWeightEntry, getEquipmentEntry } from '../resolution';

it.each([
  'Anti-Personnel Pods (A-Pods)',
  'ISAnti-PersonnelPods(A-Pods)',
  'B-Pods',
  'M-Pods',
  'Chaff Pods',
  'Escape Pods',
])('does not infer ammunition from the plural in %s', (name) => {
  expect(isAmmunitionEquipmentId(name)).toBe(false);
});
it('resolves the native A-Pod name to its miscellaneous installation', () => {
  expect(getEquipmentEntry('Anti-Personnel Pods (A-Pods)')).toMatchObject({
    id: 'antipersonnelpod',
    weight: 0.5,
  });
});
it.each([
  'ISNarc Pods',
  'Narc Explosive Pods',
  'ISiNarcNemesisPods',
  'iNarc ECM Pods',
  'iNarc Haywire Pods',
  'Coolant Pod',
])('still recognizes %s as an ammunition bin', (name) => {
  expect(isAmmunitionEquipmentId(name)).toBe(true);
  expect(getAmmunitionWeightEntry(name)?.weight).toBe(1);
});
