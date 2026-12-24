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
        encounter={{
          ...encounter,
          opponentForce: {
            forceId: 'star',
            forceName: 'Smoke Jaguar Star',
            totalBV: 5800,
            unitCount: 5,
          },
        }}
        onClick={() => {}}
      />,
    );

    expect(screen.getByText('Player: Alpha Lance')).toBeInTheDocument();
    expect(screen.getByText('Opponent: Smoke Jaguar Star')).toBeInTheDocument();
  });

  it('reports a generated opponent instead of an empty slot', () => {
    render(
      <EncounterCard
        encounter={{
          ...encounter,
          opForConfig: {
            targetBVPercent: 100,
            pilotSkillTemplate: PilotSkillTemplate.Veteran,
          },
        }}
        onClick={() => {}}
      />,
    );

    expect(screen.getByText('OpFor: Generated')).toBeInTheDocument();
    expect(screen.queryByText('No Opponent')).not.toBeInTheDocument();
  });
});
