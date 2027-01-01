import type { ISandboxResets } from '@/types/battlefield/SandboxSetup';

import { resetsLine, resetsShort } from '../resetWords';

const resets = (
  unitLost: ISandboxResets['unitLost'],
  damage = false,
  heat = false,
  ammo = false,
): ISandboxResets => ({ unitLost, eachTurn: { damage, heat, ammo } });

it('says the resets that are on in short words', () => {
  expect(resetsLine(resets('restart', true))).toBe(
    'Damage Each Round, Restart on Unit Loss',
  );
  expect(resetsLine(resets('nothing', true, true, true))).toBe(
    'Damage, Heat and Ammo Each Round',
  );
  expect(resetsLine(resets('respawn', false, true, true))).toBe(
    'Heat and Ammo Each Round, Respawn on Unit Loss',
  );
  expect(resetsLine(resets('restart'))).toBe('Restart on Unit Loss');
});

it('says that there is none where none is on', () => {
  expect(resetsLine(resets('nothing'))).toBe('No Resets');
  expect(resetsLine(undefined)).toBe('No Resets');
});

it('says them shorter for a phone, with every one of them', () => {
  expect(resetsShort(resets('restart', true))).toBe('Damage, Restart');
  expect(resetsShort(resets('respawn', true, true, true))).toBe(
    'Damage, Heat, Ammo, Respawn',
  );
  expect(resetsShort(resets('nothing'))).toBe('No Resets');
  expect(resetsShort(undefined)).toBe('No Resets');
});
