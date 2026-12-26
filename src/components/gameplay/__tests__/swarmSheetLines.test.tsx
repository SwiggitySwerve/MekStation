/**
 * A unit's sheet says who swarms whom, and names no unit its viewer is not
 * told about.
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import { GameSide, type IGameSession } from '@/types/gameplay';
import { holdStatusLines } from '@/utils/gameplay/battlearmor/swarm';

import { TacticalUnitInspector } from '../TacticalUnitInspector/TacticalUnitInspector';

const squad = {
  kind: 'squad',
  state: {
    swarmingUnitId: 'mech',
    squadSize: 5,
    troopers: [{ alive: true, armorRemaining: 1 }],
  },
};

const unit = (id: string, side: GameSide, extra: object = {}) => ({
  id,
  side,
  position: { q: 0, r: 0 },
  armor: {},
  structure: {},
  destroyedLocations: [],
  pilotWounds: 0,
  heat: 0,
  ...extra,
});

const session = {
  config: {},
  units: [
    { id: 'squad', name: 'Elemental Squad', side: GameSide.Player },
    { id: 'mech', name: 'Awesome AWS-8Q', side: GameSide.Opponent },
  ],
  currentState: {
    turn: 1,
    units: {
      squad: unit('squad', GameSide.Player, { combatState: squad }),
      mech: unit('mech', GameSide.Opponent, { swarmedByUnitId: 'squad' }),
    },
  },
} as unknown as IGameSession;

const sheet = (
  unitId: string,
  viewerSide: GameSide | null,
  extra: Partial<React.ComponentProps<typeof TacticalUnitInspector>> = {},
) => (
  <TacticalUnitInspector
    inspectedUnitId={unitId}
    session={session}
    viewerPlayerId="viewer"
    viewerSide={viewerSide}
    opponentVisibilityScopes={{}}
    fogContact={null}
    {...extra}
  />
);

it('says on an enemy sheet which squad swarms it', () => {
  render(sheet('mech', GameSide.Player));
  expect(screen.getByText('Swarmed by Elemental Squad')).toBeInTheDocument();
  expect(screen.getByText('Rough intel')).toBeInTheDocument();
});

it('says on an enemy squad sheet which unit it swarms', () => {
  render(sheet('squad', GameSide.Opponent));
  expect(screen.getByText('Swarming Awesome AWS-8Q')).toBeInTheDocument();
});

it('names no opponent to a watcher who is told no names', () => {
  render(
    sheet('mech', null, {
      opponentVisibilityScopes: {
        [GameSide.Player]: 'silhouette',
        [GameSide.Opponent]: 'silhouette',
      },
    }),
  );
  expect(screen.queryByText(/Swarm/)).toBeNull();
});

it('says nothing about a unit that fog hides', () => {
  render(
    sheet('mech', GameSide.Player, {
      fogContact: { lastSeenTurn: 1, position: { q: 0, r: 0 } } as never,
    }),
  );
  expect(screen.queryByText(/Swarm/)).toBeNull();
});

it('leaves out a unit the roster it was given does not hold', () => {
  expect(holdStatusLines(session.currentState.units.mech, [])).toEqual([]);
});
