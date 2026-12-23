/** Which 'Mechs can twist their torso, and how far, in a player's battle. */
import { describe, expect, it } from '@jest/globals';

import { Facing } from '@/types/gameplay';
import { hydrateGameSessionFromEvents } from '@/utils/gameplay/gameSession';
import {
  attackerArcContextFromUnitState,
  attackerSupportsTorsoTwist,
} from '@/utils/gameplay/weaponMountFiringArc';

import type { CatalogUnitFile } from './catalogBattle';

import { catalogBattle, readCatalogUnit } from './catalogBattle';

const BIPED = 'battlemechs/2-star-league/standard/Atlas AS7-D';
const QUAD = 'battlemechs/1-age-of-war/standard/Scorpion SCP-1N';
const EXTENDED_QUAD = 'battlemechs/4-clan-invasion/advanced/Tarantula ZPH-1';

/** The torso facing after the player twists a North-facing 'Mech. */
function twist(unit: string | CatalogUnitFile, to: Facing) {
  const { session } = catalogBattle(unit, 8);
  session.torsoTwist('attacker', to);
  const state = session.getSession().currentState.units.attacker;
  return {
    torso: state.secondaryFacing ?? state.facing,
    offersTwist: attackerSupportsTorsoTwist(
      attackerArcContextFromUnitState('attacker', state),
    ),
  };
}

describe('torso twist in a catalog battle', () => {
  it('turns a biped torso one hexside', () => {
    expect(twist(BIPED, Facing.Northeast)).toEqual({
      torso: Facing.Northeast,
      offersTwist: true,
    });
  });

  it("does not turn a four-legged 'Mech's torso", () => {
    expect(twist(QUAD, Facing.Northeast)).toEqual({
      torso: Facing.North,
      offersTwist: false,
    });
  });

  it('turns a quad with Extended Torso Twist one hexside', () => {
    expect(readCatalogUnit(EXTENDED_QUAD).quirks).toContain('ext_twist');
    expect(twist(EXTENDED_QUAD, Facing.Northwest)).toEqual({
      torso: Facing.Northwest,
      offersTwist: true,
    });
  });

  it('turns that quad no further than one hexside', () => {
    expect(twist(EXTENDED_QUAD, Facing.Southeast).torso).toBe(Facing.North);
  });

  it('does not offer a twist to a biped that cannot twist', () => {
    const rigid = { ...readCatalogUnit(BIPED), quirks: ['no_twist'] };
    expect(twist(rigid, Facing.Northeast)).toEqual({
      torso: Facing.North,
      offersTwist: false,
    });
  });
});

describe('a torso twisted last turn', () => {
  const TANK = 'vehicles/Demolisher Heavy Tank (Defensive)';

  it.each([
    ["a 'Mech", BIPED, 'torsoTwist'],
    ['a tank turret', TANK, 'pivotTurret'],
  ] as const)(
    'faces forward again without a recorded move: %s',
    (_name, unit, turn) => {
      const { session, nextWeaponPhase } = catalogBattle(unit, 5);
      const torso = () =>
        session.getSession().currentState.units.attacker.secondaryFacing;
      session[turn]('attacker', Facing.Northeast);
      expect(torso()).toBe(Facing.Northeast);

      // Nobody moves on the way to the next weapon phase.
      nextWeaponPhase();
      expect(torso()).toBe(Facing.North);
      session[turn]('attacker', Facing.Northwest);
      expect(torso()).toBe(Facing.Northwest);

      const { currentState, events, id } = session.getSession();
      expect(
        hydrateGameSessionFromEvents(id, events).currentState.units.attacker,
      ).toEqual(currentState.units.attacker);
    },
  );
});
