import type { IAdaptedUnit } from '@/engine/types';
import type { IBattleLaunchLinkage } from '@/types/gameplay/GameplaySessionPort';
import type {
  IGameConfig,
  IGameUnit,
} from '@/types/gameplay/GameSessionInterfaces';
import type { IHexGrid } from '@/types/gameplay/HexGridInterfaces';
import type { D6Roller } from '@/utils/gameplay/diceTypes';

import { InteractiveSession } from '@/engine/InteractiveSession';
import { SeededRandom } from '@/simulation/core/SeededRandom';

import type { IJournalAuthorityPrivacyGateWiring } from './journalAuthorityAdmission';

import { CryptoDiceRoller, type IServerDiceRoller } from './CryptoDiceRoller';
import {
  parseBootstrapEnvironmentalConditions,
  seedHostGameUnitsFromAdapted,
} from './matchHostBootstrapSeeds';
import { RollCapture, SeededDiceRoller } from './RollCapture';

export interface IMatchHostBootstrap {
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
  readonly diceSeed?: number;
  readonly journalAuthority?: boolean;
  readonly randomSeed?: number;
  /** Test override: omit a collaborator to refuse admission. */
  readonly privacyGates?: IJournalAuthorityPrivacyGateWiring;
}

export function buildHostSession(bootstrap: IMatchHostBootstrap): {
  readonly session: InteractiveSession;
  readonly sourceRoller: IServerDiceRoller;
  readonly captureRef: { current: RollCapture };
} {
  const environmentalConditions = parseBootstrapEnvironmentalConditions(
    bootstrap.environmentalConditions,
  );
  const seededGameUnits = seedHostGameUnitsFromAdapted(
    bootstrap.gameUnits,
    bootstrap.playerUnits,
    bootstrap.opponentUnits,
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
      undefined,
      environmentalConditions,
    ),
  };
}
