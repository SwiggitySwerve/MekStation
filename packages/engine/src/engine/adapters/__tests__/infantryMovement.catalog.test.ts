/**
 * Movement points and motive modes the adapter reads from real catalog
 * platoons and squads (MegaMek `ConvInfantry.getWalkMP`/`getJumpMP`,
 * `BattleArmor.getWalkMP`/`getJumpMP`, at 48fcb2f64).
 */
import { describe, expect, it } from '@jest/globals';
import { readdirSync } from 'node:fs';
import path from 'node:path';

import { calculateMovement } from '../CompendiumAdapter.movement';
import { catalogUnit, UNITS } from './catalogTurnUnit.test-support';

/** `[walkMP, runMP, jumpMP, motive mode]` of one catalog unit. */
function movement(rel: string): readonly [number, number, number, string] {
  const state = calculateMovement({ ...catalogUnit(rel) });
  return [
    state.walkMP,
    state.runMP,
    state.jumpMP,
    state.movementMode ?? 'walk',
  ];
}

describe('platoon movement points', () => {
  it.each([
    ['clan-foot-infantry-ad-hoc-point', [1, 1, 0, 'walk']],
    ['assault-commando-ebon-magistrate-shock-troops', [0, 0, 0, 'walk']],
    ['anti-mech-jump-infantry-third-ueda-infantry', [1, 1, 3, 'walk']],
    ['bandit-motorized-point-rifle', [3, 3, 0, 'walk']],
    [
      'bridge-builder-engineers-take-the-time-iii-chi;-forty-eighth-division',
      [3, 3, 0, 'tracked'],
    ],
    ['clan-mechanized-wheeled-point-laser-advanced', [4, 4, 0, 'wheeled']],
    ['clan-mechanized-hover-point-er-laser-advanced', [5, 5, 0, 'hover']],
    ['clan-field-artillery-arrow-iv', [1, 1, 0, 'tracked']],
    // Flies on its jump MP; infantry in the air do not jump.
    [
      'vtol-infantry-hachiman-taro-enterprise-extraction-force',
      [5, 5, 0, 'vtol'],
    ],
    ['frogmen-blue-water-marine-response-teams-frogmen', [1, 1, 0, 'umu']],
    ['mechanized-sub-platoon-srm-scuba', [3, 3, 0, 'submarine']],
    ['beast-infantry-horse-auto-rifle', [3, 3, 0, 'walk']],
    ['beast-infantry-aerial', [6, 6, 0, 'vtol']],
    ['beast-infantry-orca-gyrojet-support-laser', [5, 5, 0, 'submarine']],
    // Swims and walks: the land MP, in the mode that enters both.
    ['beast-infantry-hipposaur-auto-rifle-auto-cannon', [1, 1, 0, 'umu']],
  ] as const)('%s', (unit, expected) => {
    expect(movement(`infantry/${unit}.json`)).toEqual(expected);
  });

  it('gives every catalog platoon that is not on foot at least 1 MP', () => {
    const stuck = readdirSync(path.join(UNITS, 'infantry'))
      .filter((file) => file !== 'index.json')
      .filter((file) => {
        const [walk, , jump, mode] = movement(`infantry/${file}`);
        return walk === 0 && jump === 0 && mode !== 'walk';
      });
    expect(stuck).toEqual([]);
  });
});

describe('battle armor movement points', () => {
  it.each([
    [
      'myomer booster, medium: walk +2',
      'Buraq Fast Battle Armor (Hunter-Killer)(Sqd4)',
      [7, 7, 0, 'walk'],
    ],
    [
      'mechanical jump booster: walk +1 and jump 1',
      'Ailette Rescue PA(L) (Sqd4)',
      [2, 2, 1, 'walk'],
    ],
    ['partial wing: jump +1', 'Djinn Battle Armor (Sqd4)', [1, 1, 4, 'walk']],
    [
      'jump booster: jump +1',
      'Fusilier Battle Armor (Sqd4)',
      [1, 1, 2, 'walk'],
    ],
    [
      'heavy myomer +1, detachable pack -2 and no jump',
      'Elemental II Battle Armor X(Sqd4)',
      [1, 1, 0, 'walk'],
    ],
    [
      'medium detachable pack -3, never left at 0',
      "Se'irim Medium Battle Armor (Capture Team)(Sqd4)",
      [1, 1, 0, 'walk'],
    ],
    [
      'Inner Sphere body missile launcher: no jump',
      'Asura Medium Battle Armor (SRM)(Sqd4)',
      [1, 1, 0, 'walk'],
    ],
    [
      'Clan squads are never burdened',
      "Afreet Medium Battle Armor (Hell's Horses)(Sqd4)",
      [1, 1, 4, 'walk'],
    ],
    ['VTOL flies', 'Sylph Battle Armor (Upgrade)(Sqd6)', [5, 5, 0, 'vtol']],
    [
      'UMU MP is not jump MP',
      'Sea Fox Amphibious Armor (Sqd4)',
      [3, 3, 1, 'umu'],
    ],
  ] as const)('%s', (_rule, unit, expected) => {
    expect(movement(`battlearmor/${unit}.json`)).toEqual(expected);
  });

  it('leaves no catalog squad without ground or jump MP', () => {
    const stuck = readdirSync(path.join(UNITS, 'battlearmor'))
      .filter((file) => file !== 'index.json')
      .filter((file) => {
        const [walk, , jump] = movement(`battlearmor/${file}`);
        return walk === 0 && jump === 0;
      });
    expect(stuck).toEqual([]);
  });
});
