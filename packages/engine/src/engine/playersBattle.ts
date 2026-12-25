/**
 * A battle against the computer with hidden information, as its player may
 * read it. The whole battle runs in this browser, so the screens are handed
 * this one: it answers with the player's view, and passes every order on to
 * the battle itself. A hosted match gets the same view from the server.
 * Rules: `lib/battle-session/fogView/FogView.RULES.md`.
 */
import type { IGameEvent, IGameSession } from '@/types/gameplay';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';

import { FogViewFold } from '@/lib/battle-session/fogView/fold';
import { viewSession } from '@/lib/battle-session/fogView/viewSession';
import { GameSide, GameStatus } from '@/types/gameplay';
import { getActivePhaseUnitId } from '@/utils/gameplay/gameSessionActivation';
import { battleUnit } from '@/utils/gameplay/gameState/reinforcementState';
import { createRecoveredGridFromSession } from '@/utils/gameplay/sessionTerrain';

import type { InteractiveSession } from './InteractiveSession';

/** Follows the battle and keeps what the player knows of it. */
class PlayersView {
  private fold: FogViewFold | null = null;
  private folded: readonly IGameEvent[] = [];
  private shown: IGameEvent[] = [];
  private of: IGameSession | null = null;
  private session: IGameSession | null = null;
  private board: IHexGrid | null = null;

  public constructor(private readonly battle: InteractiveSession) {}

  /** The same object until the battle goes on. Once over, all is open. */
  public current(): IGameSession {
    const full = this.battle.getSession();
    if (this.session && this.of === full) return this.session;
    this.of = full;
    this.session =
      full.currentState.status === GameStatus.Completed
        ? full
        : this.follow(full);
    return this.session;
  }

  /** The board as the player knows it: a wreck unseen left no rubble. */
  public grid(): IHexGrid {
    const known = this.current();
    if (known === this.of) return this.battle.getGrid();
    const next = createRecoveredGridFromSession(known);
    // Screens redraw the map for a new board, so an unchanged one stays.
    if (!this.board || !sameBoard(this.board, next)) this.board = next;
    return this.board;
  }

  private follow(full: IGameSession): IGameSession {
    const { events } = full;
    const last = this.folded.length - 1;
    // Only a battle that goes on is followed; any other starts afresh.
    if (!this.fold || events[last] !== this.folded[last]) {
      this.fold = new FogViewFold({
        gameId: full.id,
        audience: GameSide.Player,
      });
      this.folded = [];
      this.shown = [];
    }
    for (const event of events.slice(this.folded.length))
      this.shown.push(...(this.fold.next(event)?.events ?? []));
    this.folded = events;
    const view = this.fold.current();
    if (!view) throw new Error('A battle with no opening has no view');
    return {
      ...viewSession(full.id, view, this.shown),
      ...(full.matchId === undefined ? {} : { matchId: full.matchId }),
    };
  }
}

function sameBoard(one: IHexGrid, other: IHexGrid): boolean {
  if (one.hexes.size !== other.hexes.size) return false;
  for (const [key, hex] of other.hexes) {
    const before = one.hexes.get(key);
    if (before?.terrain !== hex.terrain || before.elevation !== hex.elevation)
      return false;
  }
  return true;
}

const views = new WeakMap<InteractiveSession, InteractiveSession>();

/** The battle for the player's screens; an open one is returned unchanged. */
export function playersBattle(battle: InteractiveSession): InteractiveSession {
  const known = views.get(battle);
  if (known) return known;
  if (battle.getSession().config.fogOfWar !== true) return battle;

  const view = new PlayersView(battle);
  /** An own unit, or an enemy in sight that is known in full. */
  const open = (unitId: string): boolean => {
    const { currentState } = view.current();
    const { fogView } = currentState;
    if (!fogView) return true;
    const contact = fogView.contacts[unitId];
    if (contact) return contact.seen && contact.detail === 'exact';
    return battleUnit(currentState, unitId)?.side === GameSide.Player;
  };

  const shown: InteractiveSession = Object.assign(
    Object.create(battle) as InteractiveSession,
    {
      getSession: () => view.current(),
      getState: () => view.current().currentState,
      getActiveUnitId: () => getActivePhaseUnitId(view.current()),
      getGrid: () => view.grid(),
      getMovementCapability: (unitId) =>
        open(unitId) ? battle.getMovementCapability(unitId) : null,
      getUnitWeapons: (unitId) =>
        open(unitId) ? battle.getUnitWeapons(unitId) : [],
      getBuiltWeapons: (unitId) =>
        open(unitId) ? battle.getBuiltWeapons(unitId) : [],
      hasUnitWeaponRoster: (unitId) =>
        open(unitId) && battle.hasUnitWeaponRoster(unitId),
      getUnitTonnage: (unitId) =>
        open(unitId) ? battle.getUnitTonnage(unitId) : undefined,
      // The page works its numbers out from what the player knows. The battle
      // has its own, so only the player's choices are passed on.
      applyPhysicalAttack: (attacker, target, type, limb, options) =>
        battle.applyPhysicalAttack(attacker, target, type, limb, {
          ...(options?.arm && { arm: options.arm }),
          ...(options?.twoHandedZweihander && { twoHandedZweihander: true }),
          ...(options?.selectedINarcPod && {
            selectedINarcPod: options.selectedINarcPod,
          }),
        }),
      withValidatedCommand: battle.withValidatedCommand.bind(battle),
    } satisfies Partial<InteractiveSession>,
  );
  views.set(battle, shown);
  views.set(shown, shown);
  return shown;
}
