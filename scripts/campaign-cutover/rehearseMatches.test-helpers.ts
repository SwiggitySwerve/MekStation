/**
 * Create the paired local and hosted sessions on disposable databases.
 */
import assert from 'node:assert/strict';

import type { IMatchMeta } from '@/lib/multiplayer/server/IMatchStore';

import { GameEngine } from '@/engine/GameEngine';
import { DurableMatchStore } from '@/lib/multiplayer/server/DurableMatchStore';
import {
  buildDefaultMatchUnitBootstrap,
  buildMatchHostBootstrapFromMeta,
  deriveServerAdaptedUnits,
} from '@/lib/multiplayer/server/matchUnitBootstrap';
import { buildHostSession } from '@/lib/multiplayer/server/ServerMatchHostBootstrap';
import {
  getSQLiteService,
  resetSQLiteService,
} from '@/services/persistence/SQLiteService';
import { GameEventType, GameSide, type IGameSession } from '@/types/gameplay';
import { createGameSession } from '@/utils/gameplay/gameSession';

export async function seedRehearsalMatches(
  campaign: string,
  matches: string,
  at: string,
): Promise<IGameSession> {
  const service = getSQLiteService({ path: campaign });
  service.initialize();
  const meta: IMatchMeta = {
    matchId: 'hosted',
    hostPlayerId: 'host',
    playerIds: ['host', 'guest'],
    sideAssignments: [
      { playerId: 'host', side: 'player' },
      { playerId: 'guest', side: 'opponent' },
    ],
    status: 'active',
    createdAt: at,
    updatedAt: at,
    config: { mapRadius: 6, turnLimit: 12 },
    unitBootstrap: buildDefaultMatchUnitBootstrap('1v1', 6),
  };
  const gameUnits = meta.unitBootstrap!.map((unit) => ({
    id: unit.unitId,
    unitRef: unit.unitRef,
    pilotRef: unit.pilotRef!,
    name: unit.unitRef,
    side: unit.side === 'player' ? GameSide.Player : GameSide.Opponent,
    gunnery: unit.gunnery!,
    piloting: unit.piloting!,
  }));
  const roster = createGameSession(
    {
      ...meta.config,
      seed: 42,
      optionalRules: [],
      victoryConditions: ['destruction'],
    },
    gameUnits,
    { id: 'roster', createdAt: at },
  );
  const adapted = await deriveServerAdaptedUnits(roster, () => null);
  assert.equal(adapted.length, 2);
  const playerUnits = adapted.filter((unit) => unit.side === GameSide.Player);
  const opponentUnits = adapted.filter(
    (unit) => unit.side === GameSide.Opponent,
  );
  const live = new GameEngine({
    ...meta.config,
    // The engine takes laid fields here, not a match's setting.
    minefields: undefined,
    seed: 42,
  }).createInteractiveSession(playerUnits, opponentUnits, gameUnits);
  // Suspend after initiative and movement, before either side can end the battle.
  live.advancePhase();
  live.runAITurn(GameSide.Player);
  live.runAITurn(GameSide.Opponent);
  live.advancePhase();
  const local = live.getSession();
  assert.equal(live.isGameOver(), false);
  assert.ok(
    local.events.some((event) => event.type === GameEventType.MovementDeclared),
  );
  assert.ok(
    local.events.some((event) => event.type === GameEventType.InitiativeRolled),
  );
  const store = new DurableMatchStore({
    path: matches,
    capabilityDb: () => service.getDatabase(),
  });
  try {
    // Build the usual host session with the installed catalog. A normal
    // lobby resolves its unit references over HTTP, unavailable offline.
    const bootstrap = await buildMatchHostBootstrapFromMeta({
      ...meta,
      unitBootstrap: [],
    });
    const hosted = buildHostSession({
      ...bootstrap,
      gameUnits,
      playerUnits,
      opponentUnits,
    }).session.getSession();
    await store.createMatch(meta, hosted.events);
  } finally {
    store.getDatabase().close();
    resetSQLiteService();
  }
  return local;
}
