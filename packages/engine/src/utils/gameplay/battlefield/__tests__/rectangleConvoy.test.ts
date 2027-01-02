/** A convoy's road on the long and wide maps, in the generator and when stored. */
import type { Landform } from '@/types/battlefield/SiteProfile';
import type { EncounterMission } from '@/types/scenario/BattleMission';

import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';
import {
  createEncounterGrid,
  hexTerrainFromGrid,
} from '@/utils/gameplay/sessionTerrain';

import { asImportedBoard } from '../asBoard';
import { siteProfile } from '../climate';
import { hasConvoyRoad } from '../convoyWay';
import { generateBattlefield } from '../generate';
import { guaranteeFaults } from '../guarantees';
import { encounterNeeds } from '../prepare';

const LANDFORMS = [
  'plain',
  'hills',
  'valley',
  'canyon',
  'mountain_side',
  'mountain_climb',
  'mountain_climb from the top',
] as const;
const SEEDS = Array.from({ length: 2 }, (_, n) => n + 1);

describe.each(Object.entries(RECTANGLE_SIZES))(
  'a convoy on a generated %s map',
  (_, size) => {
    it.each(LANDFORMS)('drives its road over a %s', (name) => {
      const landform = name.split(' ')[0] as Landform;
      const failed: unknown[] = [];
      for (const seed of SEEDS) {
        const attacker = seed % 2 === 0 ? 'player' : 'opponent';
        const mission: EncounterMission = { kind: 'convoy', attacker };
        const needs = encounterNeeds(size, { mission });
        const row = needs.rows![attacker === 'player' ? 'south' : 'north'];
        const site = {
          ...siteProfile(undefined, seed, { landform }, size),
          // The finished map is turned round, and its road with it.
          ...(name !== landform && { high: 'south' as const }),
          settlement: 'none' as const,
        };
        const made = generateBattlefield({ site, seed, ...size }, needs);
        if (!made.ok) {
          failed.push({ seed, faults: made.faults });
          continue;
        }
        const { hexes } = made.battlefield;
        if (!hasConvoyRoad(hexes, size, row))
          failed.push({ seed, road: false });
        const faults = guaranteeFaults(hexes, size, needs.rows!);
        if (faults.length > 0) failed.push({ seed, faults });
        // Stored and opened again, the battle lays no second road over it.
        const grid = createEncounterGrid({
          ...size,
          board: asImportedBoard(hexes, size, 'Saved'),
          mission,
        });
        expect(hexTerrainFromGrid(grid).length).toBe(hexes.length);
        expect(
          hexTerrainFromGrid(grid).filter(
            ({ elevation }, i) => elevation !== hexes[i]!.elevation,
          ),
        ).toEqual([]);
      }
      expect(failed).toEqual([]);
    });
  },
);
