/**
 * SoloBattleBoard — the human side of an active solo campaign battle.
 *
 * The board is presentational: it projects the server's session onto the
 * shared tactical map and planners, collects the player's choices, and
 * proposes CampaignActions through props. It never resolves an action,
 * drives an engine, fetches or navigates. The parent owns transport,
 * feedback, rules, outcomes and resume.
 * @spec openspec/specs/game-engine-orchestration/spec.md
 */
import React, { useCallback, useId, useMemo, useState } from 'react';

import type { CampaignAction } from '@/lib/campaign/battle/campaignAction';
import type { ISoloPlayerView } from '@/lib/campaign/battle/soloPlayerView';
import type { IGameSession, IHexCoordinate } from '@/types/gameplay';

import { weaponOptions } from '@/lib/gameplay/soloBattleWeaponForecast';
import { projectSoloRoster } from '@/lib/gameplay/soloRoster';
import { GamePhase, GameSide, GameStatus } from '@/types/gameplay';
import { hexTerrainFromGrid } from '@/utils/gameplay/sessionTerrain';

import { HexMapDisplay } from '../HexMapDisplay/HexMapDisplay';
import {
  activationOwner,
  buildSoloTokens,
  CONCEDE_ACTION,
  enemyTargets,
  hexKey,
  legalPhysicalOptions,
  physicalOptionsByTarget,
  publicEvents,
  reachableDestinations,
  recentCombat,
  soloBattleGrid,
  unitNames,
} from './soloBattleBoard.model';
import {
  AdvanceControls,
  MovementControls,
  OpponentControls,
  PhysicalControls,
  WeaponControls,
} from './SoloBattleControls';
import { PassActivationOnly } from './SoloBattleFormParts';
import {
  advanceDetail,
  BattleMenu,
  BattleStatus,
  panelClass,
  RecentCombat,
  UnitInspector,
  UnitRoster,
} from './SoloBattlePanels';
import { useSoloBattlePlan } from './useSoloBattlePlan';

export interface ISoloBattleBoardProps {
  /** Server-authoritative session. Only an active battle renders. */
  readonly session: IGameSession;
  /** The player's adapted units: weapons and movement for the planners. */
  readonly playerAdapted: ISoloPlayerView['playerAdapted'];
  /** Unit whose activation is pending, or null between activations. */
  readonly activeUnitId: string | null;
  /** True while the parent waits for the server. Disables proposals. */
  readonly busy: boolean;
  /** Propose one player action to the server. */
  readonly onAction: (action: CampaignAction) => void;
  /** Ask the server to resolve the pending enemy activation. */
  readonly onOpponent: () => void;
  /** Ask the server to finish the battle automatically. */
  readonly onSimulate: () => void;
}

const CONTROL_TITLE: Partial<Record<GamePhase, string>> = {
  [GamePhase.Movement]: 'Movement Orders',
  [GamePhase.WeaponAttack]: 'Weapon Attack',
  [GamePhase.PhysicalAttack]: 'Physical Attack',
};

export function SoloBattleBoard({
  session,
  playerAdapted,
  activeUnitId,
  busy,
  onAction,
  onOpponent,
  onSimulate,
}: ISoloBattleBoardProps): React.ReactElement | null {
  const controlsHeadingId = useId();
  const { phase, units, status } = session.currentState;
  const isActive = status === GameStatus.Active;
  const { playerIds, movementByUnit, tonnageByUnit, weaponNames } = useMemo(
    () => projectSoloRoster(playerAdapted, session.units),
    [playerAdapted, session.units],
  );
  const owner = activationOwner(session, playerIds, activeUnitId);
  const playerUnitId = owner === 'player' ? activeUnitId : null;
  const adapted = playerAdapted.find((unit) => unit.id === playerUnitId);
  const movement = playerUnitId ? movementByUnit.get(playerUnitId) : undefined;
  const attacker = playerUnitId ? units[playerUnitId] : undefined;
  const [plan, updatePlan] = useSoloBattlePlan(
    `${session.id}:${session.events.length}:${phase}:${activeUnitId ?? '-'}`,
  );
  const [inspected, setInspected] = useState<string | null>(null);

  const grid = useMemo(() => soloBattleGrid(session), [session]);
  const hexTerrain = useMemo(() => hexTerrainFromGrid(grid), [grid]);
  const names = useMemo(() => unitNames(session), [session]);
  const visibleEvents = useMemo(
    () => publicEvents(session, playerIds),
    [session, playerIds],
  );
  const feed = useMemo(
    () => recentCombat(visibleEvents, names, weaponNames),
    [visibleEvents, names, weaponNames],
  );

  const destinations = useMemo(
    () =>
      isActive && playerUnitId && phase === GamePhase.Movement
        ? reachableDestinations(
            session,
            movementByUnit,
            playerUnitId,
            plan.movementType,
            grid,
          )
        : [],
    [
      isActive,
      playerUnitId,
      phase,
      session,
      movementByUnit,
      plan.movementType,
      grid,
    ],
  );
  const targets = useMemo(
    () =>
      isActive && playerUnitId
        ? enemyTargets(session, playerUnitId, playerIds)
        : [],
    [isActive, playerUnitId, session, playerIds],
  );
  const physicalByTarget = useMemo(
    () =>
      isActive && playerUnitId && phase === GamePhase.PhysicalAttack
        ? physicalOptionsByTarget(session, tonnageByUnit, playerUnitId, grid)
        : {},
    [isActive, playerUnitId, phase, session, tonnageByUnit, grid],
  );
  const physicalTargets = targets.filter(
    (target) => legalPhysicalOptions(physicalByTarget[target.unitId]).length,
  );
  const weaponPhase = Boolean(
    isActive && adapted && attacker && phase === GamePhase.WeaponAttack,
  );
  const weapons = useMemo(
    () =>
      weaponPhase && adapted
        ? weaponOptions(session, grid, adapted, plan.targetId)
        : [],
    [weaponPhase, session, grid, adapted, plan.targetId],
  );

  const aimWeapons = useCallback(
    (targetId: string) => {
      if (!weaponPhase || !adapted) return;
      const ready = weaponOptions(session, grid, adapted, targetId)
        .filter((weapon) => weapon.available)
        .map((weapon) => weapon.id);
      updatePlan({ targetId, weaponIds: ready });
    },
    [weaponPhase, session, grid, adapted, updatePlan],
  );
  const toggleWeapon = (weaponId: string) =>
    updatePlan({
      weaponIds: plan.weaponIds.includes(weaponId)
        ? plan.weaponIds.filter((id) => id !== weaponId)
        : [...plan.weaponIds, weaponId],
    });
  const aimPhysical = useCallback(
    (targetId: string) => updatePlan({ targetId, physicalKey: null }),
    [updatePlan],
  );

  const validTargetIds = new Set(
    (phase === GamePhase.WeaponAttack
      ? targets
      : phase === GamePhase.PhysicalAttack
        ? physicalTargets
        : []
    ).map((target) => target.unitId),
  );

  const handleHexClick = (hex: IHexCoordinate) => {
    if (busy || phase !== GamePhase.Movement || !playerUnitId) return;
    const key = hexKey(hex);
    if (destinations.some((candidate) => hexKey(candidate.hex) === key))
      updatePlan({ destination: key });
  };
  const handleTokenClick = (unitId: string) => {
    setInspected(unitId);
    if (busy || !playerUnitId || !validTargetIds.has(unitId)) return;
    if (phase === GamePhase.WeaponAttack) aimWeapons(unitId);
    if (phase === GamePhase.PhysicalAttack) aimPhysical(unitId);
  };

  if (!isActive) return null;

  const inspectedUnitId =
    (inspected && units[inspected] ? inspected : null) ??
    activeUnitId ??
    playerAdapted[0]?.id ??
    null;
  const destination = destinations.find(
    (hex) => hexKey(hex.hex) === plan.destination,
  );
  const tokens = buildSoloTokens(session, {
    playerIds,
    inspectedUnitId,
    activeUnitId,
    targetUnitId: plan.targetId,
    validTargetIds,
  });

  const controls = (() => {
    if (owner === 'opponent')
      return <OpponentControls busy={busy} onOpponent={onOpponent} />;
    if (owner === 'none' || !playerUnitId)
      return (
        <AdvanceControls
          busy={busy}
          detail={advanceDetail(phase)}
          onAction={onAction}
        />
      );
    if (phase === GamePhase.Movement && movement && attacker)
      return (
        <MovementControls
          movement={movement}
          unit={attacker}
          movementType={plan.movementType}
          destinations={destinations}
          destination={plan.destination}
          facing={plan.facing}
          busy={busy}
          onMovementType={(movementType) =>
            updatePlan({ movementType, destination: null })
          }
          onDestination={(key) => updatePlan({ destination: key })}
          onFacing={(facing) => updatePlan({ facing })}
          onAction={onAction}
        />
      );
    if (phase === GamePhase.WeaponAttack)
      return (
        <WeaponControls
          unitId={playerUnitId}
          targets={targets}
          targetId={plan.targetId}
          weapons={weapons}
          weaponIds={plan.weaponIds}
          busy={busy}
          onTarget={aimWeapons}
          onToggleWeapon={toggleWeapon}
          onAction={onAction}
        />
      );
    if (phase === GamePhase.PhysicalAttack)
      return (
        <PhysicalControls
          unitId={playerUnitId}
          targets={physicalTargets}
          targetId={plan.targetId}
          options={legalPhysicalOptions(
            plan.targetId ? physicalByTarget[plan.targetId] : undefined,
          )}
          optionKey={plan.physicalKey}
          busy={busy}
          onTarget={aimPhysical}
          onOption={(physicalKey) => updatePlan({ physicalKey })}
          onAction={onAction}
        />
      );
    return (
      <PassActivationOnly
        unitId={playerUnitId}
        busy={busy}
        onAction={onAction}
      />
    );
  })();

  const controlsTitle =
    owner === 'opponent'
      ? 'Enemy Turn'
      : owner === 'player'
        ? (CONTROL_TITLE[phase] ?? 'Orders')
        : 'Phase Complete';

  return (
    <section
      aria-label="Solo Battle"
      aria-busy={busy}
      data-testid="solo-battle-board"
      className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(20rem,24rem)] lg:items-start"
    >
      <div className="lg:col-span-2">
        <BattleStatus
          session={session}
          owner={owner}
          activeName={activeUnitId ? (names[activeUnitId] ?? null) : null}
        />
      </div>
      <div className="flex min-w-0 flex-col gap-2">
        <div className="border-border-theme bg-surface-deep relative h-[56vh] min-h-[320px] overflow-hidden rounded-xl border lg:h-[calc(100vh-14rem)] lg:min-h-[520px]">
          <HexMapDisplay
            mapId={`solo-battle-${session.id}`}
            radius={session.config.mapRadius}
            tokens={tokens}
            events={visibleEvents}
            hexTerrain={hexTerrain}
            selectedHex={destination?.hex ?? null}
            movementRange={destinations}
            highlightPath={destination?.path}
            targetUnitId={plan.targetId}
            friendlySide={GameSide.Player}
            optionalRules={session.config.optionalRules}
            onHexClick={handleHexClick}
            onTokenClick={handleTokenClick}
            className="h-full w-full"
          />
        </div>
        <p className="text-text-theme-muted text-xs">
          Click a highlighted hex to move or an enemy to aim. Every order is
          also available from the panel.
        </p>
      </div>
      <div className="flex min-w-0 flex-col gap-3">
        <section aria-labelledby={controlsHeadingId} className={panelClass}>
          <h3
            id={controlsHeadingId}
            className="text-text-theme-primary mb-3 text-sm font-semibold"
          >
            {controlsTitle}
          </h3>
          {controls}
        </section>
        <UnitRoster
          session={session}
          playerIds={playerIds}
          inspectedUnitId={inspectedUnitId}
          activeUnitId={activeUnitId}
          onInspect={setInspected}
        />
        {inspectedUnitId && (
          <UnitInspector
            session={session}
            unitId={inspectedUnitId}
            mine={playerIds.has(inspectedUnitId)}
            movement={movementByUnit.get(inspectedUnitId)}
          />
        )}
        <RecentCombat entries={feed} />
        <BattleMenu
          busy={busy}
          onConcede={() => onAction(CONCEDE_ACTION)}
          onSimulate={onSimulate}
        />
      </div>
    </section>
  );
}

export default SoloBattleBoard;
