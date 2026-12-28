import { GameSide, type IGameConfig, type IGameUnit } from '@/types/gameplay';

export function makeConfig(): IGameConfig {
  return {
    mapRadius: 5,
    turnLimit: 30,
    victoryConditions: ['elimination'],
    optionalRules: [],
  };
}

export function makeUnits(
  playerOverrides: Partial<IGameUnit> = {},
): readonly IGameUnit[] {
  return [
    {
      id: 'player-1',
      name: 'Atlas',
      side: GameSide.Player,
      unitRef: 'atlas-as7-d',
      pilotRef: 'pilot-a',
      gunnery: 4,
      piloting: 5,
      ...playerOverrides,
    },
    {
      id: 'opponent-1',
      name: 'Marauder',
      side: GameSide.Opponent,
      unitRef: 'marauder-mad-3r',
      pilotRef: 'pilot-b',
      gunnery: 4,
      piloting: 5,
    },
  ];
}
