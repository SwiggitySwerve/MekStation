/**
 * @spec openspec/specs/game-engine-orchestration/spec.md
 * @spec openspec/specs/game-session-management/spec.md
 */
import type {
  IGameEvent,
  IGameCreatedPayload,
  IMovementDeclaredPayload,
} from '@/types/gameplay';

import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay';
import { deriveState } from '@/utils/gameplay/gameState';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import { campaignActivation } from '../campaignAction';
import { chooseCampaignAction } from '../campaignAutomation';
import { type ICampaignBattle, saveCampaignBattle } from '../campaignBattle';
import {
  commitSoloAction,
  launchSoloEncounter,
  loadSoloBattle,
  previewSoloEncounter,
  simulateSoloBattle,
  stepSoloOpponent,
} from '../soloEncounter';
import { soloPlayerView } from '../soloPlayerView';
import { open, playerId, opponentId } from './campaignBattleFixture';
import { flags, setupSolo, withSoloDatabase } from './soloFixture';

withSoloDatabase();

const SEALED = new Set<string>([
  GameEventType.MovementDeclared,
  GameEventType.AttackDeclared,
  GameEventType.PhysicalAttackDeclared,
]);

/** Independent reading of the reveal boundary: a later phase change out
 * of the declaration's phase, or the weapon-phase AttacksRevealed. */
function finalized(declaration: IGameEvent, events: readonly IGameEvent[]) {
  return events.some(
    (event) =>
      event.turn === declaration.turn &&
      event.sequence > declaration.sequence &&
      ((event.type === GameEventType.PhaseChanged &&
        (event.payload as { fromPhase?: string }).fromPhase ===
          declaration.phase) ||
        (event.type === GameEventType.AttacksRevealed &&
          declaration.phase === GamePhase.WeaponAttack)),
  );
}

function withheld(battle: ICampaignBattle) {
  const { events, units } = battle.session;
  const opponent = new Set(
    units.filter((unit) => unit.side !== GameSide.Player).map((u) => u.id),
  );
  return events.filter((event) => {
    if (!SEALED.has(event.type)) return false;
    const payload = event.payload as { attackerId?: string; unitId?: string };
    const actor = event.actorId ?? payload.attackerId ?? payload.unitId;
    return opponent.has(actor!) && !finalized(event, events);
  });
}

/** The development opening reader needs the recorded seed, which the view
 * withholds. Review folds the visible list from the verified opening. */
const review = (battle: ICampaignBattle, visible: readonly IGameEvent[]) =>
  deriveState(battle.session.id, [
    battle.session.events[0],
    ...visible.slice(1),
  ]);

const hasRolls = (event: IGameEvent) =>
  Object.hasOwn(event.payload as object, 'rolls');

function withoutSecrets(event: IGameEvent): IGameEvent {
  const payload = { ...(event.payload as unknown as Record<string, unknown>) };
  if (event.type === GameEventType.GameCreated) {
    const { seed: _seed, ...config } = (
      payload as unknown as IGameCreatedPayload
    ).config;
    payload.config = config;
  } else if (event.type !== GameEventType.MotiveDamaged) delete payload.rolls;
  return { ...event, payload } as IGameEvent;
}

/** Everything every view must satisfy, pending or not. */
function checkView(battle: ICampaignBattle, credential: string) {
  const before = JSON.stringify(battle);
  const digest = saveCampaignBattle(battle).digest;
  const view = soloPlayerView(battle);
  const { session } = battle;
  expect(JSON.stringify(battle)).toBe(before);
  expect(saveCampaignBattle(battle).digest).toBe(digest);

  expect(Object.keys(view).sort()).toEqual([
    'activeUnitId',
    'expectedEvents',
    'playerAdapted',
    'session',
  ]);
  expect(view.expectedEvents).toBe(session.events.length);
  expect(Object.keys(view.session).sort()).toEqual([
    'config',
    'createdAt',
    'currentState',
    'events',
    'id',
    'matchId',
    'units',
    'updatedAt',
  ]);
  expect(view.session.id).toBe(session.id);
  expect(view.session.matchId).toBe(session.matchId);
  expect(view.session.createdAt).toBe(session.createdAt);
  expect(view.session.updatedAt).toBe(view.session.events.at(-1)?.timestamp);
  expect(view.activeUnitId).toBe(
    session.currentState.status === GameStatus.Active
      ? campaignActivation(session)
      : null,
  );
  expect(view.playerAdapted).toEqual(battle.deployment.playerAdapted);
  for (const unit of battle.deployment.opponentAdapted)
    expect(view.playerAdapted.map((item) => item.id)).not.toContain(unit.id);

  const text = JSON.stringify(view);
  expect(text).not.toContain(credential);
  expect(text).not.toMatch(/"seed":/);
  expect(text).not.toMatch(/"diceState"|"commands"|"unitManifest"/);
  expect(text).not.toMatch(/"opponentAdapted"|"privateRecordRef"/);
  expect(
    view.session.events.filter(
      (event) => hasRolls(event) && event.type !== GameEventType.MotiveDamaged,
    ),
  ).toEqual([]);
  expect(view.session.currentState.turnEvents.filter(hasRolls)).toEqual(
    view.session.currentState.turnEvents.filter(
      (event) => event.type === GameEventType.MotiveDamaged && hasRolls(event),
    ),
  );

  // The visible history is the server's log minus the withheld opponent
  // declarations, with no other change than the removed seed and dice.
  const hidden = new Set(withheld(battle).map((event) => event.id));
  expect(view.session.events).toEqual(
    session.events.filter((event) => !hidden.has(event.id)).map(withoutSecrets),
  );
  for (const id of hidden) expect(text).not.toContain(`"${id}"`);
  expect(view.session.currentState).toEqual(
    review(battle, view.session.events),
  );

  // Rules, terrain and board survive exactly.
  const { seed: _seed, ...config } = session.config;
  expect(view.session.config).toEqual(config);
  expect(view.session.config.houseRules).toEqual(session.config.houseRules);
  expect(view.session.config.optionalRules).toEqual(flags);
  expect(view.session.units).toEqual(session.units);
  const opening = view.session.events[0].payload as IGameCreatedPayload;
  const source = session.events[0].payload as IGameCreatedPayload;
  expect(opening.hexTerrain).toEqual(source.hexTerrain);
  expect(opening.encounterMeta).toEqual(source.encounterMeta);
  expect(opening.units).toEqual(source.units);
  expect(createRecoveredGridFromSession(view.session)).toEqual(
    createRecoveredGridFromSession(session),
  );
  if (!hidden.size)
    expect(view.session.currentState).toEqual(session.currentState);
  return { view, hidden: withheld(battle) };
}

async function launch() {
  const setup = setupSolo('snapshot');
  const { access, selection } = setup;
  const preview = previewSoloEncounter(access, selection);
  const battle = await launchSoloEncounter(access, {
    ...preview.request,
    launchId: 'player-view',
  });
  return { ...setup, battle };
}

/** One step through the HTTP-shaped services, using only the view to
 * decide who acts and with which expected count. */
function step(
  access: Parameters<typeof commitSoloAction>[0],
  battle: ICampaignBattle,
  view: ReturnType<typeof soloPlayerView>,
) {
  const id = view.session.id;
  const owner = view.activeUnitId
    ? view.session.currentState.units[view.activeUnitId].side
    : GameSide.Player;
  if (owner === GameSide.Opponent)
    return stepSoloOpponent(access, id, view.expectedEvents);
  return commitSoloAction(
    access,
    id,
    view.expectedEvents,
    chooseCampaignAction(battle),
  );
}

describe('soloPlayerView', () => {
  it('does not let payload fallback claim an explicitly unidentified declaration', () => {
    const battle = open();
    const { session } = battle;
    const id = 'unidentified-choice';
    const declaration: IGameEvent = {
      ...session.events[0],
      type: GameEventType.AttackDeclared,
      phase: GamePhase.WeaponAttack,
      id,
      sequence: session.events.length,
      actorId: '',
      payload: {
        attackerId: playerId,
        targetId: opponentId,
        weapons: [],
        toHitNumber: 7,
        modifiers: [],
      },
    };
    const view = soloPlayerView({
      ...battle,
      session: { ...session, events: [...session.events, declaration] },
    });
    expect(view.session.events.map((event) => event.id)).not.toContain(id);
    expect(
      view.session.currentState.turnEvents.map((event) => event.id),
    ).not.toContain(id);
  });
  it('serves no event whose identity or order the event-log owner refuses', () => {
    const battle = open();
    const { session } = battle;
    const last = session.events[session.events.length - 1];
    for (const event of [
      { ...last, id: 'foreign-event', gameId: 'another-match' },
      { ...last, id: 'repeated-sequence' },
      {
        ...session.events[0],
        id: 'second-opening',
        sequence: last.sequence + 1,
      },
    ])
      expect(() =>
        soloPlayerView({
          ...battle,
          session: { ...session, events: [...session.events, event] },
        }),
      ).toThrow();
  });
  it('withholds a pending AI declaration everywhere until its reveal, while the board, rules and server count stay exact', async () => {
    const { access, battle: opened } = await launch();
    const { credential } = access;
    let live = opened;
    let pendingMoves = 0;
    let revealedAfterPending = 0;
    let filteredCount = 0;
    const seen = new Set<string>();
    while (
      live.session.currentState.status === GameStatus.Active &&
      live.session.currentState.turn < 7
    ) {
      const { view, hidden } = checkView(live, credential);
      if (hidden.length) {
        filteredCount++;
        expect(view.session.events.length).toBeLessThan(view.expectedEvents);
        for (const declaration of hidden) {
          seen.add(declaration.id);
          expect(view.session.currentState.turnEvents).not.toContainEqual(
            expect.objectContaining({ id: declaration.id }),
          );
          if (declaration.type !== GameEventType.MovementDeclared) continue;
          const { unitId, from, to } =
            declaration.payload as IMovementDeclaredPayload;
          const authoritative = live.session.currentState.units[unitId];
          const visible = view.session.currentState.units[unitId];
          expect(authoritative.position).toEqual(to);
          expect(visible.position).toEqual(from);
          expect(visible.movementThisTurn).not.toEqual(
            authoritative.movementThisTurn,
          );
          pendingMoves++;
        }
      } else if (seen.size) {
        const ids = new Set(view.session.events.map((event) => event.id));
        revealedAfterPending += [...seen].filter((id) => ids.has(id)).length;
      }
      live = step(access, live, view);
      if (live.commands.length > 200) throw new Error('Battle stalled');
    }
    expect(pendingMoves).toBeGreaterThan(0);
    expect(filteredCount).toBeGreaterThan(0);
    expect(revealedAfterPending).toBeGreaterThan(0);
    expect(
      live.session.events.filter(
        (event) =>
          hasRolls(event) && event.type !== GameEventType.MotiveDamaged,
      ).length,
    ).toBeGreaterThan(0);
    expect(JSON.stringify(live)).toMatch(/"seed":/);
    expect(loadSoloBattle(access, live.session.id)).toEqual(live);
  });

  it('serves a completed match whose visible list replays on its own, prefix by prefix, without later actions or dice', async () => {
    const { access, battle: opened } = await launch();
    const final = simulateSoloBattle(
      access,
      opened.session.id,
      soloPlayerView(opened).expectedEvents,
    );
    expect(final.session.currentState.status).toBe(GameStatus.Completed);
    const { view, hidden } = checkView(final, access.credential);
    expect(view.activeUnitId).toBeNull();
    expect(hidden).toEqual([]);
    expect(view.session.events.length).toBe(view.expectedEvents);
    expect(view.session.currentState).toEqual(final.session.currentState);

    const { events } = view.session;
    events.forEach((event, index) => expect(event.sequence).toBe(index));
    for (let cut = 1; cut <= events.length; cut++) {
      const state = review(final, events.slice(0, cut));
      expect(state.turnEvents.every((event) => event.sequence < cut)).toBe(
        true,
      );
      expect(state).toEqual(
        deriveState(final.session.id, final.session.events.slice(0, cut)),
      );
    }
    expect(review(final, events)).toEqual(view.session.currentState);
  });

  it('keeps a declaration sealed when the player concedes before its reveal', async () => {
    const { access, battle: opened } = await launch();
    let live = opened;
    while (!withheld(live).length) {
      if (live.session.currentState.status !== GameStatus.Active)
        throw new Error('No pending declaration before the end');
      live = step(access, live, soloPlayerView(live));
    }
    const pending = withheld(live);
    const ended = commitSoloAction(
      access,
      live.session.id,
      soloPlayerView(live).expectedEvents,
      { kind: 'Concede', side: GameSide.Player },
    );
    expect(ended.session.currentState.status).toBe(GameStatus.Completed);
    const { view, hidden } = checkView(ended, access.credential);
    expect(view.activeUnitId).toBeNull();
    expect(hidden.map((event) => event.id)).toEqual(
      pending.map((event) => event.id),
    );
    expect(view.session.currentState.status).toBe(GameStatus.Completed);
    expect(view.session.currentState.result).toEqual(
      ended.session.currentState.result,
    );
  });
});
