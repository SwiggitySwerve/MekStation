/** Which stored battles a player can go back to, and how the Games page lists them. */
import 'fake-indexeddb/auto';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IDBFactory } from 'fake-indexeddb';
import React from 'react';

import type { IEncounter } from '@/types/encounter';

import { MatchLogStorage, matchLogStorage } from '@/lib/p2p/matchLogStorage';
import GamesListPage from '@/pages/gameplay/games';
import { MissionStatus } from '@/types/campaign/enums/MissionStatus';
import { EncounterStatus } from '@/types/encounter';
import {
  GamePhase,
  GameSide,
  type IGameConfig,
  type IGameUnit,
} from '@/types/gameplay';
import { DEFAULT_HOUSE_RULES_DRAFT } from '@/types/gameplay/HouseRules';
import { createPhaseChangedEvent } from '@/utils/gameplay/gameEvents';
import {
  createGameSession,
  endGame,
  startGame,
} from '@/utils/gameplay/gameSession';
import { reviewHouseRules } from '@/utils/gameplay/houseRules';

import { findUnfinishedBattles } from '../unfinishedBattles';

jest.mock('next/router', () => ({ useRouter: () => ({ push: jest.fn() }) }));

const mainButton = () =>
  screen.getByRole('button', { name: 'New Game (Demo)' });

globalThis.structuredClone ??= <T,>(value: T): T =>
  JSON.parse(JSON.stringify(value)) as T;

const day = (n: number): string => `2026-12-0${n}T12:00:00.000Z`;

const unit = (id: string, name: string, side: GameSide): IGameUnit => ({
  id,
  name,
  side,
  unitRef: id,
  pilotRef: `pilot-${id}`,
  gunnery: 4,
  piloting: 5,
});

/** Stores a battle on its third turn, as the engine stores one. */
async function store(
  matchId: string,
  {
    config = {},
    encounterName,
    playedOn = 1,
    ended = false,
    headless = false,
  }: {
    config?: Partial<IGameConfig>;
    encounterName?: string;
    playedOn?: number;
    ended?: boolean;
    /** The log lost its first event. */
    headless?: boolean;
  } = {},
): Promise<void> {
  const opened = startGame(
    createGameSession(
      {
        mapRadius: 7,
        turnLimit: 30,
        victoryConditions: ['elimination'],
        optionalRules: [],
        ...(config.campaignId && {
          seed: 17,
          houseRules: reviewHouseRules({
            ...DEFAULT_HOUSE_RULES_DRAFT,
            revision: 1,
          }).recorded,
        }),
        ...config,
      },
      [
        unit('atlas', 'Atlas AS7-D', GameSide.Player),
        unit('wasp', 'Wasp WSP-1A', GameSide.Player),
        unit('locust', 'Locust LCT-1V', GameSide.Opponent),
      ],
      {
        id: matchId,
        ...(encounterName && {
          encounterMeta: {
            encounterId: config.encounterId ?? '',
            encounterName,
            templateType: null,
            playerForceSummary: '',
            opponentSummary: '',
          },
        }),
      },
    ),
    GameSide.Player,
  );
  const events = ended
    ? endGame(opened, GameSide.Player, 'concede').events
    : [
        ...opened.events,
        createPhaseChangedEvent(
          matchId,
          opened.events.length,
          3,
          GamePhase.Movement,
          GamePhase.WeaponAttack,
        ),
      ];
  const log = new MatchLogStorage({ now: () => day(playedOn) });
  await Promise.all(
    events
      .slice(headless ? 1 : 0)
      .map((event) => log.appendEvent(matchId, event)),
  );
  log.close();
}

let server: Record<string, unknown> = {};
let broken: Record<string, true> = {};
const encounter = (id: string, change: Partial<IEncounter>): void => {
  server[`/api/encounters/${id}`] = {
    encounter: { id, status: EncounterStatus.Launched, ...change },
  };
};
const names = async (): Promise<string[]> =>
  (await findUnfinishedBattles()).battles.map(({ id }) => id);

beforeEach(() => {
  server = {};
  broken = {};
  global.fetch = jest.fn(async (url: string) => ({
    ok: url in server && !(url in broken),
    status: url in broken ? 500 : url in server ? 200 : 404,
    text: async () => '',
    json: async () => server[url] ?? { error: 'not found' },
  })) as never;
  matchLogStorage.close();
  globalThis.indexedDB = new IDBFactory();
});

it('names a battle by its sides, with its turn, phase and last order', async () => {
  await store('older', { playedOn: 1 });
  await store('newer', { playedOn: 2 });
  expect((await findUnfinishedBattles()).battles).toEqual([
    {
      id: 'newer',
      name: 'Atlas AS7-D +1 more vs Locust LCT-1V',
      turn: 3,
      phase: 'Weapon Attack',
      lastPlayed: day(2),
      href: '/gameplay/games/newer',
    },
    expect.objectContaining({ id: 'older' }),
  ]);
  expect((await findUnfinishedBattles({ limit: 1 })).battles).toHaveLength(1);
  expect(global.fetch).not.toHaveBeenCalled();
});

it('opens a battle the computer plays alone as watched again', async () => {
  await store('watched');
  await matchLogStorage.upsertMatchMetadata({
    matchId: 'watched',
    watched: true,
  });
  // A later order keeps the mark.
  await matchLogStorage.upsertMatchMetadata({ matchId: 'watched' });
  expect((await findUnfinishedBattles()).battles[0].href).toBe(
    '/gameplay/games/watched?spectator=1',
  );
});

it('leaves out a battle that ended, or whose start is missing', async () => {
  await store('ended', { ended: true });
  await store('headless', { headless: true });
  expect(await names()).toEqual([]);
});

it('keeps only the battle its encounter is running', async () => {
  for (const id of ['running', 'replaced', 'finished', 'deleted'])
    await store(id, { config: { encounterId: `enc-${id}` } });
  encounter('enc-running', { gameSessionId: 'running' });
  encounter('enc-replaced', { gameSessionId: 'fought-again' });
  encounter('enc-finished', {
    gameSessionId: 'finished',
    status: EncounterStatus.Completed,
  });
  expect(await names()).toEqual(['running']);
  expect(await findUnfinishedBattles({ encounterIds: ['enc-other'] })).toEqual({
    battles: [],
    incomplete: false,
  });
});

it("keeps a campaign's battle while the contract still waits for it", async () => {
  const battles = [
    { id: 'b1', encounterId: 'enc-open', dueOn: '3025-01-10' },
    {
      id: 'b2',
      encounterId: 'enc-declined',
      refusedOn: '3025-01-05',
      declined: true,
    },
    // Its week passed while it was played: the result still counts.
    { id: 'b4', encounterId: 'enc-late', refusedOn: '3025-01-05' },
  ];
  for (const id of ['open', 'late', 'declined', 'over']) {
    await store(id, {
      encounterName: `Border Raid: ${id}`,
      config: {
        encounterId: `enc-${id}`,
        campaignId: 'camp',
        contractId: id === 'over' ? 'ended' : 'raid',
        scenarioId: `enc-${id}`,
      },
    });
    encounter(`enc-${id}`, { gameSessionId: id });
  }
  const contract = {
    id: 'raid',
    name: 'Border Raid',
    type: 'contract',
    systemId: 'hesperus',
    scenarioIds: [],
    createdAt: day(1),
    updatedAt: day(1),
    employerId: 'LC',
    targetId: 'DC',
    paymentTerms: {},
    salvageRights: 'None',
    commandRights: 'Independent',
  };
  server['/api/campaigns/camp'] = {
    body: {
      missions: [
        ['raid', { ...contract, status: MissionStatus.ACTIVE, battles }],
        ['ended', { ...contract, status: MissionStatus.SUCCESS }],
      ],
    },
  };
  expect((await findUnfinishedBattles()).battles).toEqual([
    expect.objectContaining({
      name: 'Border Raid: open',
      encounterId: 'enc-open',
      href: '/gameplay/games/open?campaignId=camp&missionId=raid',
    }),
    expect.objectContaining({ encounterId: 'enc-late' }),
  ]);
});

it('lists the newest five and the rest behind Show All', async () => {
  for (let n = 1; n <= 7; n++) await store(`battle-${n}`, { playedOn: n });
  render(<GamesListPage />);
  expect(await screen.findAllByRole('listitem')).toHaveLength(5);
  expect(
    screen.getAllByRole('link', {
      name: 'Continue Atlas AS7-D +1 more vs Locust LCT-1V',
    })[0],
  ).toHaveAttribute('href', '/gameplay/games/battle-7');
  // Continue is the page's one yellow button.
  expect(mainButton()).not.toHaveClass('bg-accent');
  fireEvent.click(screen.getByRole('button', { name: 'Show All' }));
  await waitFor(() => expect(screen.getAllByRole('listitem')).toHaveLength(7));
  expect(screen.queryByRole('button', { name: 'Show All' })).toBeNull();
});

it('says when a battle could not be checked, and reads it again', async () => {
  await store('running', { config: { encounterId: 'enc-running' } });
  encounter('enc-running', { gameSessionId: 'running' });
  broken = { '/api/encounters/enc-running': true };
  render(<GamesListPage />);
  expect(
    await screen.findByText('Some unfinished battles could not be loaded.'),
  ).toBeVisible();
  expect(screen.queryByRole('listitem')).toBeNull();
  expect(mainButton()).toHaveClass('bg-accent');
  broken = {};
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  expect(await screen.findByRole('listitem')).toBeVisible();
  expect(screen.queryByText(/could not be loaded/)).toBeNull();
});
