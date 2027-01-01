import type { IAdaptedUnit } from '@/engine/types';
import type { IServerDiceRoller } from '@/lib/multiplayer/server/IServerDiceRoller';
import type { IJournalAuthorityPrivacyGateWiring } from '@/lib/multiplayer/server/journalAuthorityAdmission';
import type { IGameCreatedPayload } from '@/types/gameplay';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';
import type {
  IGameConfig,
  IGameSession,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';
import type { RecordedHouseRules } from '@/types/gameplay/HouseRules';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { gameUnitsWithAdaptedCombatSeeds } from '@/engine/InteractiveSession.setup';
import { parseBootstrapEnvironmentalConditions } from '@/lib/multiplayer/server/matchHostBootstrapSeeds';
import {
  RollCapture,
  SeededDiceRoller,
} from '@/lib/multiplayer/server/RollCapture';
import { SeededRandom } from '@/simulation/core/SeededRandom';

import { CryptoDiceRoller } from './CryptoDiceRoller';

/** A battle taken from its host, with all that fighting it on needs. */
export interface IHandedOverBattle {
  readonly session: IGameSession;
  readonly playerUnits: readonly IAdaptedUnit[];
  readonly opponentUnits: readonly IAdaptedUnit[];
  /** The branch a rewound battle is played on. */
  readonly servedBranchId?: string;
}

export interface IMatchHostBootstrap {
  readonly sequencedTurns?: boolean;
  /** The players still choose their units: this is only their lobby. */
  readonly opensAtLaunch?: boolean;
  readonly matchId?: string;
  readonly mapRadius: number;
  readonly turnLimit: number;
  readonly random: SeededRandom;
  readonly grid: IHexGrid;
  readonly playerUnits: readonly IAdaptedUnit[];
  readonly opponentUnits: readonly IAdaptedUnit[];
  readonly gameUnits: readonly IGameUnit[];
  readonly linkage?: IBattleLaunchLinkage;
  readonly optionalRules?: readonly string[];
  readonly victoryConditions?: readonly string[];
  readonly environmentalConditions?: IGameConfig['environmentalConditions'];
  /** Fields already laid by the server. */
  readonly minefields?: IGameCreatedPayload['minefields'];
  /** Frozen server-resolved settings; only `buildMatchHostBootstrapFromMeta` binds them. */
  readonly houseRules?: RecordedHouseRules;
  /** Set when the sides do not see everything. */
  readonly hidden?: Pick<IGameConfig, 'fogOfWar' | 'fogDetail' | 'deployRow'>;
  /** Nobody starts in water when dry ground is free: a generated map. */
  readonly preferOpenStarts?: boolean;
  readonly diceSeed?: number;
  readonly journalAuthority?: boolean;
  readonly randomSeed?: number;
  /** Test override: omit a collaborator to refuse admission. */
  readonly privacyGates?: IJournalAuthorityPrivacyGateWiring;
}

/**
 * The host's match id is the trusted one: a bootstrap that omits it takes
 * it, and one that names any other id is refused before a session exists.
 */
export function bindBootstrapMatchId(
  matchId: string,
  bootstrap: IMatchHostBootstrap,
): IMatchHostBootstrap {
  if (bootstrap.matchId === undefined) return { ...bootstrap, matchId };
  if (bootstrap.matchId !== matchId)
    throw new Error(
      `Bootstrap match ID '${bootstrap.matchId}' conflicts with host match '${matchId}'`,
    );
  return bootstrap;
}

export function buildHostSession(bootstrap: IMatchHostBootstrap): {
  readonly session: InteractiveSession;
  readonly sourceRoller: IServerDiceRoller;
  readonly captureRef: { current: RollCapture };
} {
  if (bootstrap.houseRules && !bootstrap.matchId)
    throw new Error('A bound opening needs its match ID');
  // The simulation seed is public. Private server dice stay on the capture
  // callback and are never reconstructed from this seed on recovery.
  const seed = (bootstrap.randomSeed ?? bootstrap.random.snapshot()) >>> 0;
  const environmentalConditions = parseBootstrapEnvironmentalConditions(
    bootstrap.environmentalConditions,
  );
  const seededGameUnits = gameUnitsWithAdaptedCombatSeeds(
    bootstrap.gameUnits,
    bootstrap.playerUnits,
    bootstrap.opponentUnits,
    // A match of an extreme temperature keeps the platoons it was made with.
    environmentalConditions && {
      ...environmentalConditions,
      temperature: 'normal',
    },
  );
  const sourceRoller: IServerDiceRoller =
    bootstrap.diceSeed != null
      ? new SeededDiceRoller(new SeededRandom(bootstrap.diceSeed))
      : new CryptoDiceRoller();
  const captureRef = { current: new RollCapture(sourceRoller) };
  const engineCallback: D6Roller = () => captureRef.current.d6();
  return {
    sourceRoller,
    captureRef,
    session: new InteractiveSession(
      bootstrap.mapRadius,
      bootstrap.turnLimit,
      bootstrap.random,
      bootstrap.grid,
      bootstrap.playerUnits,
      bootstrap.opponentUnits,
      seededGameUnits,
      bootstrap.linkage ? { ...bootstrap.linkage } : {},
      engineCallback,
      bootstrap.optionalRules ? [...bootstrap.optionalRules] : [],
      bootstrap.victoryConditions
        ? [...bootstrap.victoryConditions]
        : undefined,
      seed,
      environmentalConditions,
      undefined,
      {
        id: bootstrap.matchId,
        houseRules: bootstrap.houseRules,
        minefields: bootstrap.minefields,
        hidden: bootstrap.hidden,
        sequencedTurns: bootstrap.sequencedTurns,
        preferOpenStarts: bootstrap.preferOpenStarts,
      },
    ),
  };
}
