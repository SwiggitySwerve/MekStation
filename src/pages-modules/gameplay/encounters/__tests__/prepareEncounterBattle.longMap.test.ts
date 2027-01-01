import type { IMapConfiguration } from '@/types/encounter';

import { SANDBOX_ONLY } from '@/utils/gameplay/rectangleDoors';

import { prepareEncounterBattle } from '../prepareEncounterBattle';

it('prepares no encounter on a long map', async () => {
  const mapConfig = {
    radius: 19,
    board: { radius: 19, halfWidth: 11, hexes: [] },
  } as unknown as IMapConfiguration;
  await expect(
    prepareEncounterBattle({ mapConfig } as Parameters<
      typeof prepareEncounterBattle
    >[0]),
  ).rejects.toThrow(SANDBOX_ONLY);
});
