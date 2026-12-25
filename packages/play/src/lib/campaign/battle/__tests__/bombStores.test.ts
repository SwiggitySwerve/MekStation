/** What a launch tells the company's aircraft about the bombs in stores. */
import type { IAdaptedUnit } from '@/engine/types';
import type { ICampaign } from '@/types/campaign/Campaign';
import type { IPartsInventoryItem } from '@/types/campaign/PartsInventory';
import type { ICombatOutcome } from '@/types/combat/CombatOutcome';
import type { IGameUnit } from '@/types/gameplay';

import { GameSide } from '@/types/gameplay';

import { withCampaignConditions } from '../battleCondition';
import { storedBombs, withoutUsedBombs } from '../bombStores';

const design = (id: string, bombCapacity?: number) =>
  ({
    id,
    armor: {},
    structure: {},
    ammoConstruction: [],
    aerospaceInit: { bombCapacity },
  }) as unknown as IAdaptedUnit;

const unit = (id: string, side: GameSide) =>
  ({ id, side, name: id, gunnery: 4, piloting: 5 }) as IGameUnit;

const lot = (partId: string, quantity: number) =>
  ({ inventoryId: partId, partId, quantity }) as IPartsInventoryItem;

const stores = [
  lot('ammo-stores-0-bomb-he', 7),
  lot('ammo-stores-0-bomb-cluster', 2),
  lot('medium-laser', 1),
];

const launch = (partsInventory: readonly IPartsInventoryItem[] | undefined) =>
  withCampaignConditions(
    {
      gameUnits: [
        unit('bomber', GameSide.Player),
        unit('escort', GameSide.Player),
        unit('enemy', GameSide.Opponent),
      ],
      playerAdapted: [design('bomber', 10), design('escort')],
      opponentAdapted: [design('enemy', 10)],
      unitManifest: {
        bomber: { rosterUnitId: 'roster-1' },
        escort: { rosterUnitId: 'roster-2' },
      },
    },
    undefined,
    [],
    {
      campaign: { options: {}, partsInventory } as unknown as ICampaign,
      crew: [],
    },
  ).map(({ campaignCondition }) => campaignCondition?.bombs);

it('tells only an own aircraft that can carry bombs what the stores hold', () => {
  expect(launch(stores)).toEqual([{ he: 7, cluster: 2 }, undefined, undefined]);
  for (const none of [undefined, [lot('medium-laser', 1)]])
    expect(launch(none)).toEqual([undefined, undefined, undefined]);
});

it('counts the weapons for bomb points like bombs', () => {
  const held = [
    lot('ammo-stores-0-rocket-pod', 4),
    lot('ammo-stores-0-tag-pod', 1),
    lot('ammo-stores-0-light-air-to-air', 2),
  ];
  expect(launch(held)[0]).toEqual({
    he: 0,
    cluster: 0,
    rocketPod: 4,
    tagPod: 1,
    lightAirToAir: 2,
  });
  const fired = [
    {
      side: GameSide.Player,
      bombsUsed: { he: 0, cluster: 0, rocketPod: 3 },
    },
  ] as unknown as ICombatOutcome['unitDeltas'];
  expect(
    withoutUsedBombs(held, fired)?.map(({ partId, quantity }) => [
      partId,
      quantity,
    ]),
  ).toEqual([
    ['ammo-stores-0-rocket-pod', 1],
    ['ammo-stores-0-tag-pod', 1],
    ['ammo-stores-0-light-air-to-air', 2],
  ]);
});

it('leaves out the bombs of a battle that still waits to be settled', () => {
  const waiting = {
    unitDeltas: [
      { side: GameSide.Player, bombsUsed: { he: 5, cluster: 0 } },
      { side: GameSide.Opponent, bombsUsed: { he: 2, cluster: 0 } },
    ],
  } as unknown as ICombatOutcome;
  expect(
    storedBombs({ partsInventory: stores, pendingBattleOutcomes: [waiting] }),
  ).toEqual({ he: 2, cluster: 2 });
});
