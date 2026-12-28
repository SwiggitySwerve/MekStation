import { adaptUnitFromData } from '@/engine/adapters/CompendiumAdapter';
import { GameSide, type IGameUnit, type IHexTerrain } from '@/types/gameplay';

import locust from '../../../../../../../public/data/units/battlemechs/1-age-of-war/standard/Locust LCT-1V.json';
import awesome from '../../../../../../../public/data/units/battlemechs/2-star-league/standard/Awesome AWS-8Q.json';
import { createCampaignBattle } from '../campaignBattle';

export const playerId = 'player-1-awesome-aws-8q';
export const opponentId = 'opponent-1-locust-lct-1v';
export const riderId = 'opponent-2-rider';

export function open({
  mapRadius = 9,
  seed = 10923,
  sequencedTurns = false,
  matchId = 'campaign-match-A',
  damaged = true,
  playerDesign = awesome as { id: string },
  /** Gear a launch reads from the design and states with the unit. */
  playerGear = {} as Partial<IGameUnit>,
  opponentDesign = locust as { id: string },
  hexTerrain = undefined as readonly IHexTerrain[] | undefined,
  /** A unit that starts inside the opponent. */
  riderDesign = undefined as { id: string } | undefined,
  turnLimit = 24,
  victoryConditions = ['destroy_all'],
  optionalRules = ['terrain:clear'],
} = {}) {
  const player = {
    ...adaptUnitFromData(JSON.parse(JSON.stringify(playerDesign))),
    id: playerId,
  };
  const opponent = {
    ...adaptUnitFromData(JSON.parse(JSON.stringify(opponentDesign)), {
      side: GameSide.Opponent,
    }),
    id: `opponent-1-${opponentDesign.id}`,
  };
  const rider = riderDesign && {
    ...adaptUnitFromData(JSON.parse(JSON.stringify(riderDesign)), {
      side: GameSide.Opponent,
    }),
    id: riderId,
  };
  const opponents = rider ? [opponent, rider] : [opponent];
  const gameUnits = [player, ...opponents].map((unit, index) => ({
    id: unit.id,
    side: unit.side!,
    unitRef: (unit === rider
      ? riderDesign!
      : index
        ? opponentDesign
        : playerDesign
    ).id,
    ...(unit === rider && { startAboard: opponent.id }),
    ...(!index && playerGear),
    name: index ? 'Defender' : 'Leader',
    pilotRef: ['vault-pilot-091', 'opfor-pilot', 'opfor-pilot-2'][index],
    gunnery: index ? 4 : 2,
    piloting: 4,
    ...(index || !damaged
      ? {}
      : {
          campaignCondition: {
            heat: 0,
            pilotWounds: 2,
            armor: { ...unit.armor, head: 5 },
            structure: unit.structure,
            ammo: {},
          },
        }),
  }));
  return createCampaignBattle({
    sequencedTurns,
    hexTerrain,
    matchId,
    startedAt: '2026-12-14T00:00:00.000Z',
    config: {
      mapRadius,
      turnLimit,
      victoryConditions,
      optionalRules,
      seed,
      houseRules: {
        baseId: 'mekstation',
        baseVersion: 1,
        sourceRevision: 4,
        values: { rangedPenaltyPerWound: 0, hullDownCover: 'replace' },
      },
      campaignId: 'company-A',
      scenarioId: 'scenario-A',
      encounterId: 'encounter-A',
      contractId: 'contract-A',
    },
    deployment: {
      playerAdapted: [player],
      opponentAdapted: opponents,
      gameUnits,
      unitManifest: { [playerId]: { rosterUnitId: 'chassis-17' } },
      forceId: 'command-lance',
      opponentForceId: 'raiders',
    },
  });
}
