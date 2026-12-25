/**
 * Authoritative campaign combat. A command is evaluated on the
 * host's scratch session. Only its accepted event batch advances the dice.
 */
import type { IAdaptedUnit } from '@/engine/types';
import type { BattleUnitManifest } from '@/types/campaign/BattleUnitManifest';
import type {
  ICombatOutcome,
  IUnitCombatDelta,
} from '@/types/combat/CombatOutcome';
import type { IGameCreatedPayload } from '@/types/gameplay';
import type {
  IEncounterMeta,
  IGameConfig,
  IGameEvent,
  IGameSession,
  IGameUnit,
  IHexTerrain,
  IPhysicalAttackResolvedPayload,
} from '@/types/gameplay';

import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { deriveCombatOutcome } from '@/lib/battle-session/outcome/combatOutcome';
import {
  type CampaignAction,
  CampaignActionRefused,
  campaignActionSchema,
  campaignIntent,
  parseCampaignAction,
} from '@/lib/campaign/battle/campaignAction';
import {
  readCampaignBattleRecord,
  saveCampaignBattle,
  type ICampaignBattleSave,
} from '@/lib/campaign/battle/campaignBattleRecord';
import { eventStorageCopy } from '@/lib/events/replay/eventValues';
import { SeededDiceRoller } from '@/lib/multiplayer/server/RollCapture';
import {
  decideCommandBatch,
  digestCommandPostState,
} from '@/lib/multiplayer/server/ServerMatchHostDecision';
import { repeatsBatchDice } from '@/simulation/core/recoverBattleDice';
import { SeededRandom } from '@/simulation/core/SeededRandom';
import {
  GameEventType,
  GamePhase,
  GameSide,
  GameStatus,
} from '@/types/gameplay';
import { hashState } from '@/utils/events/hashUtils';
import { assertBattleOpeningMatches } from '@/utils/gameplay/battleOpening';
import { isStrikeId } from '@/utils/gameplay/buildingStrikeOrder';
import {
  appendEvent,
  createGameSession,
  hydrateGameSessionFromEvents,
  startGame,
} from '@/utils/gameplay/gameSession';
import { entryAt, itemAt } from '@/utils/indexed';

export {
  saveCampaignBattle,
  type ICampaignBattleSave,
} from '@/lib/campaign/battle/campaignBattleRecord';

export interface ICampaignDeployment {
  readonly playerAdapted: readonly IAdaptedUnit[];
  readonly opponentAdapted: readonly IAdaptedUnit[];
  readonly unitManifest: BattleUnitManifest;
  readonly forceId: string;
  readonly opponentForceId: string;
}
export interface ICampaignBattleInput {
  readonly sequencedTurns?: boolean;
  readonly matchId: string;
  readonly startedAt: string;
  readonly config: IGameConfig;
  readonly encounterMeta?: IEncounterMeta;
  readonly hexTerrain?: readonly IHexTerrain[];
  readonly minefields?: IGameCreatedPayload['minefields'];
  readonly mission?: IGameCreatedPayload['mission'];
  readonly objectives?: IGameCreatedPayload['objectives'];
  readonly deployment: ICampaignDeployment & {
    readonly gameUnits: readonly IGameUnit[];
  };
}
interface ICampaignDecision {
  readonly action: CampaignAction;
  readonly through: number;
}
export interface ICampaignBattle {
  readonly deployment: ICampaignDeployment;
  readonly session: IGameSession;
  readonly commands: readonly ICampaignDecision[];
  readonly diceState: number;
}

/** Campaign records use the accepted match clock plus one logical tick
 * per event. Scratch UUIDs and the time a retry ran never reach storage. */
function recordedEvent(event: IGameEvent, startedAt: string): IGameEvent {
  return eventStorageCopy({
    ...event,
    id: event.gameId + ':' + event.sequence,
    timestamp: new Date(Date.parse(startedAt) + event.sequence).toISOString(),
  });
}

function campaignOpening(session: IGameSession) {
  assertBattleOpeningMatches(session);
  const { campaignId, scenarioId, encounterId, contractId, houseRules, seed } =
    session.config;
  if (
    !session.id ||
    session.matchId !== session.id ||
    session.events[0]?.gameId !== session.id ||
    session.currentState.gameId !== session.id ||
    !campaignId ||
    !scenarioId ||
    !encounterId ||
    !houseRules ||
    !houseRules.sourceRevision ||
    seed == null
  )
    throw new Error(
      'Campaign identity, reviewed rules and a recorded seed are required',
    );
  return { campaignId, scenarioId, encounterId, contractId, seed };
}

function checkDeployment(
  session: IGameSession,
  deployment: ICampaignDeployment,
) {
  const { playerAdapted, opponentAdapted, unitManifest } = deployment;
  const ids = new Set<string>();
  const roster = new Set<string>();
  const pilots = new Set<string>();
  if (
    !deployment.forceId ||
    !deployment.opponentForceId ||
    deployment.forceId === deployment.opponentForceId
  )
    throw new Error('Missing or ambiguous campaign forces');
  if (
    !playerAdapted.length ||
    !opponentAdapted.length ||
    session.units.length !== playerAdapted.length + opponentAdapted.length
  )
    throw new Error('Both forces need complete combat profiles');
  for (const unit of session.units) {
    const profiles =
      unit.side === GameSide.Player ? playerAdapted : opponentAdapted;
    const profile = profiles.find((item) => item.id === unit.id);
    if (
      !unit.id ||
      ids.has(unit.id) ||
      !profile ||
      profile.side !== unit.side ||
      !unit.pilotRef ||
      pilots.has(unit.pilotRef) ||
      !unit.unitRef
    )
      throw new Error('Missing or ambiguous battle unit identity');
    ids.add(unit.id);
    pilots.add(unit.pilotRef);
    if (unit.side !== GameSide.Player) continue;
    const entry = unitManifest[unit.id];
    if (
      !entry ||
      !('rosterUnitId' in entry) ||
      !entry.rosterUnitId ||
      roster.has(entry.rosterUnitId)
    )
      throw new Error('Missing or repeated campaign roster unit');
    roster.add(entry.rosterUnitId);
  }
  if (roster.size !== Object.keys(unitManifest).length)
    throw new Error('Extraneous roster identity');
}

export function createCampaignBattle(
  input: ICampaignBattleInput,
): ICampaignBattle {
  const { gameUnits, ...deployment } = eventStorageCopy(input.deployment);
  const units = gameUnitsWithAdaptedCombatSeeds(
    gameUnits,
    deployment.playerAdapted,
    deployment.opponentAdapted,
    undefined,
    input.config.environmentalConditions?.atmosphere,
  );
  const initial = createGameSession(input.config, units, {
    id: input.matchId,
    sequencedTurns: input.sequencedTurns,
    createdAt: input.startedAt,
    encounterMeta: input.encounterMeta,
    hexTerrain: input.hexTerrain,
    minefields: input.minefields,
    mission: input.mission,
    objectives: input.objectives,
  });
  const events = startGame(initial, GameSide.Player).events.map((event) =>
    recordedEvent(event, input.startedAt),
  );
  const session = hydrateGameSessionFromEvents(input.matchId, events);
  checkDeployment(session, deployment);
  return {
    deployment,
    session,
    commands: [],
    diceState: campaignOpening(session).seed,
  };
}

export { CampaignActionRefused } from '@/lib/campaign/battle/campaignAction';

export function resolveCampaignAction(
  battle: ICampaignBattle,
  input: unknown,
  actor?: GameSide,
): ICampaignBattle {
  const { session, deployment } = battle;
  const { seed } = campaignOpening(session);
  const action = parseCampaignAction(session, input);
  if (
    actor !== undefined &&
    action.kind === 'AdvancePhase' &&
    action.firstMover !== undefined &&
    session.currentState.initiativeWinner !== actor
  )
    throw new CampaignActionRefused(
      'Only the initiative winner can choose the order',
    );
  // One person against the computer decides a custom objective alone, so their
  // ruling names no side.
  const ruling = action.kind === 'DeclareResult' && action.side === undefined;
  if (actor !== undefined && action.kind !== 'AdvancePhase' && !ruling) {
    const side =
      action.kind === 'Concede' || action.kind === 'DeclareResult'
        ? action.side
        : entryAt(
            session.currentState.units,
            'unitId' in action ? action.unitId : action.attackerId,
          ).side;
    if (actor !== side)
      throw new CampaignActionRefused('A player cannot act for the opponent');
  }
  if (
    action.kind === 'Attack' ||
    action.kind === 'HexAttack' ||
    action.kind === 'Strafe'
  ) {
    const shooter = [
      ...deployment.playerAdapted,
      ...deployment.opponentAdapted,
    ].find((unit) => unit.id === action.attackerId);
    if (
      action.weaponIds.some(
        (id) =>
          // The engine checks a strike at a building itself.
          !(action.kind === 'HexAttack' && isStrikeId(id)) &&
          !shooter?.weapons.some((weapon) => weapon.id === id),
      )
    )
      throw new CampaignActionRefused('Unknown campaign weapon');
  }
  const dice = new SeededRandom(seed);
  dice.restore(battle.diceState);
  const decision = decideCommandBatch(
    { getSession: () => session },
    campaignIntent(action),
    {
      randomSeed: seed,
      diceSeed: seed,
      d6Roller: new SeededDiceRoller(dice).asD6Roller(),
      playerUnits: deployment.playerAdapted,
      opponentUnits: deployment.opponentAdapted,
    },
  );
  if (!decision.events.length)
    throw new CampaignActionRefused('Command made no progress');
  // A physical restriction produces a resolution diagnostic without a
  // declaration. Accept only a real declaration, including a later miss.
  if (
    action.kind === 'Physical' &&
    !decision.events.some(
      (event) => event.type === GameEventType.PhysicalAttackDeclared,
    )
  ) {
    const refused = decision.events.find(
      (event) => event.type === GameEventType.PhysicalAttackResolved,
    );
    const reason = (
      refused?.payload as IPhysicalAttackResolvedPayload | undefined
    )?.location;
    throw new CampaignActionRefused(
      reason ?? 'Physical attack was not declared',
    );
  }
  // Once every choice is locked, an earlier result in this batch can
  // invalidate a later one. That event belongs to the resolved turn.
  // Dropping the batch would strand the match at the same phase forever.
  const resolvedAttacks =
    action.kind === 'AdvancePhase' &&
    session.currentState.phase === GamePhase.WeaponAttack &&
    decision.events.some(
      (event) =>
        event.type === GameEventType.PhaseChanged ||
        event.type === GameEventType.GameEnded,
    );
  let next = session;
  for (const raw of decision.events) {
    if (
      raw.type === GameEventType.MovementInvalid ||
      (raw.type === GameEventType.AttackInvalid && !resolvedAttacks)
    )
      throw new CampaignActionRefused(JSON.stringify(raw.payload));
    if (raw.sequence !== next.events.length || raw.gameId !== session.id)
      throw new Error('Engine returned an unrelated event or sequence gap');
    next = appendEvent(next, recordedEvent(raw, session.createdAt));
  }
  next = {
    ...next,
    updatedAt: itemAt(next.events, next.events.length - 1).timestamp,
  };
  if (digestCommandPostState(next) !== decision.postStateDigest)
    throw new Error('Campaign decision diverges from recorded events');
  return {
    deployment,
    session: next,
    diceState: dice.snapshot(),
    commands: [...battle.commands, { action, through: next.events.length - 1 }],
  };
}

export interface ICampaignBattleOutcome {
  readonly campaignId: string;
  readonly encounterId: string;
  readonly forceId: string;
  readonly opponentForceId: string;
  readonly combat: ICombatOutcome;
  readonly roster: readonly (IUnitCombatDelta & {
    readonly rosterUnitId: string;
  })[];
}

/** Use the launch manifest for attribution, including on a suspended copy. */
export function campaignRosterDeltas(
  deployment: ICampaignDeployment,
  deltas: readonly IUnitCombatDelta[],
): ICampaignBattleOutcome['roster'] {
  return deltas
    .filter((unit) => unit.side === GameSide.Player)
    .map((unit) => {
      const entry = deployment.unitManifest[unit.unitId];
      if (!entry || !('rosterUnitId' in entry))
        throw new Error('Unattributed campaign outcome');
      return { ...unit, rosterUnitId: entry.rosterUnitId };
    });
}

export function campaignOutcome(
  battle: ICampaignBattle,
): ICampaignBattleOutcome {
  const { session, deployment } = battle;
  if (
    session.currentState.status !== GameStatus.Completed ||
    session.events.at(-1)?.type !== GameEventType.GameEnded
  )
    throw new Error('Campaign battle is not complete');
  checkDeployment(session, deployment);
  const { campaignId, encounterId, contractId, scenarioId } =
    campaignOpening(session);
  const combat = deriveCombatOutcome(session, {
    contractId: contractId ?? undefined,
    scenarioId,
    capturedAt: session.updatedAt,
  });
  const roster = campaignRosterDeltas(deployment, combat.unitDeltas);
  return {
    campaignId,
    encounterId,
    forceId: deployment.forceId,
    opponentForceId: deployment.opponentForceId,
    combat,
    roster,
  };
}

/**
 * Check the command list against the recorded log, without asking whether
 * today's rules would produce it. Commands cover every event after the
 * opening, and each batch carries its captured dice on its first event.
 */
function checkCommandRecord({ session, commands }: ICampaignBattle): void {
  const { events } = session;
  const units = new Set(session.units.map((unit) => unit.id));
  let start = 2;
  for (const { action, through } of commands) {
    const parsed = campaignActionSchema.parse(action);
    const named = [
      'unitId' in parsed ? parsed.unitId : undefined,
      'attackerId' in parsed ? parsed.attackerId : undefined,
      'targetId' in parsed ? parsed.targetId : undefined,
    ];
    if (named.some((id) => id !== undefined && !units.has(id)))
      throw new Error('Campaign command names an unknown unit');
    if (
      !Number.isSafeInteger(through) ||
      through < start ||
      through >= events.length
    )
      throw new Error('Invalid campaign command boundary');
    checkBatchDice(events.slice(start, through + 1));
    start = through + 1;
  }
  if (start !== events.length)
    throw new Error('Invalid campaign command boundary');
  const ended = events.findIndex(
    (event) => event.type === GameEventType.GameEnded,
  );
  if (ended !== -1 && ended !== events.length - 1)
    throw new Error('Campaign events continue after the battle ended');
}

/** The seed check already proved the capture. Check where it was recorded. */
function checkBatchDice(batch: readonly IGameEvent[]): void {
  const recorded = batch.map(
    (event) => (event.payload as { rolls?: unknown }).rolls !== undefined,
  );
  const misplaced = batch.some(
    (event, index) =>
      index > 0 && recorded[index] && !repeatsBatchDice(event, false),
  );
  const missing =
    !recorded[0] &&
    batch.some((event) => event.type === GameEventType.InitiativeRolled);
  if (misplaced || missing)
    throw new Error('Campaign events and recorded dice disagree');
}

/**
 * Open a saved battle as it was recorded. A rules fix changes what the
 * engine produces from the same commands, so the record is never compared
 * with a fresh run. An unfinished battle continues from its last event
 * under the current rules.
 */
export function recoverCampaignBattle(
  saved: ICampaignBattleSave,
): ICampaignBattle {
  const battle = readCampaignBattleRecord(saved);
  campaignOpening(battle.session);
  checkDeployment(battle.session, battle.deployment);
  checkCommandRecord(battle);
  return battle;
}

/** A private branch for review or continuation, never a write to the source. */
export function rewindCampaignBattle(
  battle: ICampaignBattle,
  through: number,
): ICampaignBattle {
  if (
    through !== 1 &&
    !battle.commands.some((command) => command.through === through)
  )
    throw new Error('Rewind requires an accepted command boundary');
  const body = {
    deployment: battle.deployment,
    events: battle.session.events.slice(0, through + 1),
    commands: battle.commands.filter((command) => command.through <= through),
  };
  return recoverCampaignBattle({ ...body, digest: hashState(body) });
}
