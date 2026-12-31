import type { ISandboxResets } from '@/types/battlefield/SandboxSetup';

import { resetsLine } from '../resetWords';

const resets = (
  unitLost: ISandboxResets['unitLost'],
  damage = false,
  heat = false,
  ammo = false,
): ISandboxResets => ({ unitLost, eachTurn: { damage, heat, ammo } });

it('says the resets that are on in one line', () => {
  expect(resetsLine(resets('restart', true))).toBe(
    'Damage restored each round. Starts again after a loss.',
  );
  expect(resetsLine(resets('nothing', true, true, true))).toBe(
    'Damage, heat and ammo restored each round.',
  );
  expect(resetsLine(resets('respawn', false, true, true))).toBe(
    'Heat and ammo restored each round. Lost units respawn.',
  );
});

it('says that there is none where none is on', () => {
  expect(resetsLine(resets('nothing'))).toBe('No automatic resets.');
  expect(resetsLine(undefined)).toBe('No automatic resets.');
});
