/**
 * The solo battle board's roster discloses only the player's own combat
 * profiles, with the movement and tonnage the engine starts the session with.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import type { ICampaignBattle } from '@/lib/campaign/battle/campaignBattle';

import { buildInteractiveSessionUnitMaps } from '@/engine/InteractiveSession.setup';
import {
  open,
  opponentId,
  playerId,
} from '@/lib/campaign/battle/__tests__/campaignBattleFixture';
import { soloPlayerView } from '@/lib/campaign/battle/soloPlayerView';

import { shotWeaponName, mountKey } from '../battleWeaponNames';
import { projectSoloRoster } from '../soloRoster';

let battle: ICampaignBattle;

beforeAll(() => {
  battle = open({ damaged: false });
});

describe('projectSoloRoster', () => {
  it('discloses only the player’s own units and weapons', () => {
    const view = soloPlayerView(battle);
    // The opponent is still on the board the player sees.
    expect(view.session.units.map((unit) => unit.id)).toEqual([
      playerId,
      opponentId,
    ]);
    const roster = projectSoloRoster(view.playerAdapted);
    expect({
      playerIds: [...roster.playerIds],
      movement: [...roster.movementByUnit.keys()],
      tonnage: [...roster.tonnageByUnit.keys()],
      weaponNames: roster.weaponNames,
    }).toEqual({
      playerIds: [playerId],
      movement: [playerId],
      tonnage: [playerId],
      weaponNames: {
        [mountKey(playerId, 'awesome-aws-8q-ppc-1')]: 'PPC',
        [mountKey(playerId, 'awesome-aws-8q-ppc-2')]: 'PPC',
        [mountKey(playerId, 'awesome-aws-8q-ppc-3')]: 'PPC',
        [mountKey(playerId, 'awesome-aws-8q-small-laser-1')]: 'Small Laser',
      },
    });
  });

  it('keeps the names of identically numbered mounts separate for each owner', () => {
    const [unit] = battle.deployment.playerAdapted;
    const [weapon] = unit.weapons;
    const names = projectSoloRoster([
      {
        ...unit,
        id: 'p1',
        weapons: [{ ...weapon, id: 'mount-1', name: 'PPC' }],
      },
      {
        ...unit,
        id: 'p2',
        weapons: [{ ...weapon, id: 'mount-1', name: 'Medium Laser' }],
      },
    ]).weaponNames;
    expect(shotWeaponName(names, 'p1', 'mount-1')).toBe('PPC');
    expect(shotWeaponName(names, 'p2', 'mount-1')).toBe('Medium Laser');
    expect(shotWeaponName(names, 'unrevealed', 'mount-1')).toBe('mount-1');
  });

  it('reads the movement and tonnage the engine starts the session with', () => {
    const { playerAdapted, opponentAdapted } = battle.deployment;
    const engine = buildInteractiveSessionUnitMaps(
      playerAdapted,
      opponentAdapted,
      battle.session.units,
    );
    const roster = projectSoloRoster(playerAdapted);
    expect(roster.movementByUnit.get(playerId)).toStrictEqual(
      engine.movementByUnit.get(playerId),
    );
    // The Awesome AWS-8Q's catalog 80 tons, not the 65t stand-in.
    expect(roster.tonnageByUnit.get(playerId)).toBe(80);
    expect(engine.tonnageByUnit.get(playerId)).toBe(80);
  });
});
