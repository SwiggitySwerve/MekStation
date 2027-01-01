import type { IMapConfiguration } from '@/types/encounter';

import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';

import { prepareEncounterBattle } from '../prepareEncounterBattle';

it.each([
  ['long', { radius: 19, halfWidth: 11 }],
  ['wide', { radius: 10, halfWidth: 20 }],
])('prepares no encounter on a %s map', async (_shape, size) => {
  const mapConfig = {
    radius: size.radius,
    board: { ...size, hexes: [] },
  } as unknown as IMapConfiguration;
  await expect(
    prepareEncounterBattle({ mapConfig } as Parameters<
      typeof prepareEncounterBattle
    >[0]),
  ).rejects.toThrow(SANDBOX_ONLY);
});
