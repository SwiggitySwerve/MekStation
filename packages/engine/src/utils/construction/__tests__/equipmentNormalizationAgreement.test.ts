import { normalizeEquipmentId } from '@/utils/construction/equipmentBV/normalization';

it.each([
  ['Ultra AC/5', 'uac-5'],
  ['Clan ER PPC', 'clan-er-ppc'],
  ['LB 10-X AC', 'lb-10-x-ac'],
  ['Rotary AC/5', 'rac-5'],
  ['Streak SRM Ammo', 'streak-srm-ammo'],
])('reads %s as its catalog id', (name, id) => {
  expect(normalizeEquipmentId(name)).toBe(id);
});
