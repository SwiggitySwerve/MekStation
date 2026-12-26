/**
 * What an encounter row says about each side when its slot is filled. The
 * missing and empty pills are covered by the encounter list page test.
 */
import { render, screen } from '@testing-library/react';
import React from 'react';

import { EncounterCard } from '@/components/gameplay/encounters/EncounterCard';
import {
  EncounterStatus,
  PilotSkillTemplate,
  TerrainPreset,
  type IEncounter,
} from '@/types/encounter';

const encounter: IEncounter = {
  id: 'enc-1',
  name: 'Ridge Skirmish',
  status: EncounterStatus.Draft,
  playerForce: {
    forceId: 'alpha',
    forceName: 'Alpha Lance',
    totalBV: 5400,
    unitCount: 4,
  },
  mapConfig: {
    radius: 6,
    terrain: TerrainPreset.Clear,
    playerDeploymentZone: 'south',
    opponentDeploymentZone: 'north',
  },
  victoryConditions: [],
  optionalRules: [],
  createdAt: '2026-05-01T00:00:00.000Z',
  updatedAt: '2026-05-08T12:00:00.000Z',
};

describe('EncounterCard force pills', () => {
  it('names both forces when both slots hold one', () => {
    render(
      <EncounterCard
        href="/gameplay/encounters/enc-1"
        encounter={{
          ...encounter,
          opponentForce: {
            forceId: 'star',
            forceName: 'Smoke Jaguar Star',
            totalBV: 5800,
            unitCount: 5,
          },
        }}
      />,
    );

    expect(screen.getByText('Player: Alpha Lance')).toBeInTheDocument();
    expect(screen.getByText('Opponent: Smoke Jaguar Star')).toBeInTheDocument();
  });

  it('leaves the mission out of the names a campaign stored', () => {
    render(
      <EncounterCard
        href="/gameplay/encounters/enc-1"
        encounter={{
          ...encounter,
          playerForce: {
            ...encounter.playerForce!,
            forceName: 'Gray Dawn Ridge Skirmish Lance',
          },
          opponentForce: {
            ...encounter.playerForce!,
            forceName: 'Ridge Skirmish OpFor',
          },
        }}
      />,
    );

    expect(screen.getByText('Player: Gray Dawn')).toBeInTheDocument();
    expect(screen.getByText('Opponent: OpFor')).toBeInTheDocument();
  });

  it('reports a generated opponent instead of an empty slot', () => {
    render(
      <EncounterCard
        href="/gameplay/encounters/enc-1"
        encounter={{
          ...encounter,
          opForConfig: {
            targetBVPercent: 100,
            pilotSkillTemplate: PilotSkillTemplate.Veteran,
          },
        }}
      />,
    );

    expect(screen.getByText('OpFor: Generated')).toBeInTheDocument();
    expect(screen.queryByText('No Opponent')).not.toBeInTheDocument();
  });
});

describe('EncounterCard text on a phone', () => {
  it('wraps a long force name instead of leaving the card', () => {
    render(
      <EncounterCard href="/gameplay/encounters/enc-1" encounter={encounter} />,
    );

    expect(screen.getByText('Player: Alpha Lance')).toHaveClass(
      '!whitespace-normal',
      'max-w-full',
    );
  });

  it.each([
    'contract-1798224273879-3y4qiy1',
    'mission-0b8f7a52-5f0e-4c55-9f3a-2f4d8f1c7e11',
  ])('leaves the internal id %s out of a campaign mission', (id) => {
    render(
      <EncounterCard
        href="/gameplay/encounters/enc-1"
        encounter={{
          ...encounter,
          description: `Campaign mission ${id} for The Long Way Home.`,
        }}
      />,
    );

    expect(
      screen.getByText('Campaign mission for The Long Way Home.'),
    ).toBeInTheDocument();
  });

  it('shows a description somebody wrote as it is', () => {
    const description = 'Campaign mission 3 for the contract-holders.';
    render(
      <EncounterCard
        href="/gameplay/encounters/enc-1"
        encounter={{ ...encounter, description }}
      />,
    );

    expect(screen.getByText(description)).toBeInTheDocument();
  });
});

it('goes back into the running battle this browser holds', () => {
  const card = (battleHref?: string) => (
    <EncounterCard
      href="/gameplay/encounters/enc-1"
      encounter={encounter}
      battleHref={battleHref}
    />
  );
  const { rerender } = render(card());
  expect(screen.getAllByRole('link')).toEqual([
    screen.getByRole('link', { name: 'Ridge Skirmish' }),
  ]);
  rerender(card('/gameplay/games/battle-1'));
  expect(screen.getByRole('link', { name: 'Continue Battle' })).toHaveAttribute(
    'href',
    '/gameplay/games/battle-1',
  );
});
