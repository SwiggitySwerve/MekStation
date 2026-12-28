/**
 * Record Sheet Display Component
 * Shows unit status in traditional record sheet format.
 */

import React, { useMemo } from 'react';

import type {
  IDamageAppliedPayload,
  IGameEvent,
  IPilotHitPayload,
} from '@/types/gameplay';

import { UnitQuirkSummary } from '@/components/units/UnitQuirkSummary';
import {
  GameEventType,
  GameSide,
  IPilotSpaSummary,
  IUnitGameState,
  IWeaponStatus,
} from '@/types/gameplay';
import { plural } from '@/utils/formatting/plural';
import { shownHits } from '@/utils/gameplay/crewSeats';
import { tracksHeat } from '@/utils/gameplay/damage/plasmaCannon';
import { unitSystemStatus } from '@/utils/gameplay/unitOrders';

import { SheetNavigation } from './compactBattle/SheetNavigation';
import { PendingPilotingChecks } from './PendingPilotingChecks';
import {
  projectRecordSheetLocations,
  recordSheetWeaponLocationLabels,
  vehicleCrewState,
} from './recordSheetLiveFacts';
import { RecordSheetHeader } from './RecordSheetPanels.header';
import { SimpleHeatDisplay } from './RecordSheetPanels.heat';
import { PilotStatus } from './RecordSheetPanels.pilot';
import {
  LocationRows,
  SheetHeading,
  SpecialPilotAbilitiesSection,
  WeaponTable,
} from './RecordSheetPanels.sections';
import { SHEET_NUMBER, SHEET_TONE } from './RecordSheetPanels.styles';
import { ShockSigns } from './ShockSigns';
import { smallUnitKind, SmallUnitStatus } from './SmallUnitStatus';

// =============================================================================
// Types
// =============================================================================

export interface RecordSheetDisplayProps {
  /** Unit name */
  unitName: string;
  /** Unit designation (e.g., "ATL-7K") */
  designation: string;
  /** Current unit state */
  state: IUnitGameState;
  /** Maximum armor values per location */
  maxArmor: Record<string, number>;
  /** Maximum structure values per location */
  maxStructure: Record<string, number>;
  /** Weapons on this unit */
  weapons: readonly IWeaponStatus[];
  /** Who this unit swarms, is swarmed by or carries. */
  statusLines?: readonly string[];
  /** Pilot name */
  pilotName: string;
  /** Gunnery skill */
  gunnery: number;
  /** Piloting skill */
  piloting: number;
  /** Heat sink count */
  heatSinks: number;
  /**
   * Working dissipation per turn (double sinks, destroyed sinks). Defaults
   * to `heatSinks` for callers that only know the count.
   */
  heatDissipation?: number;
  /** Heat made this turn that the Heat phase still has to add. */
  heatToCome?: number;
  /**
   * Per `add-interactive-combat-core-ui` § 4.2: the side controlling
   * this unit, rendered as a colored badge in the header (blue =
   * Player, red = Opponent). Matches the hex-map token palette.
   */
  side?: GameSide;
  /**
   * Special Pilot Abilities for this unit. An absent or empty list
   * shows "None" beside the heading.
   */
  spas?: readonly IPilotSpaSummary[];
  /**
   * Per `add-damage-feedback-ui` task 1.1: the selected unit's id, used
   * to project `events` down to just the events that should animate
   * on this action panel. When omitted, subscriptions are no-ops
   * (legacy callers that render a static record sheet stay working).
   */
  unitId?: string;
  /**
   * Per `add-damage-feedback-ui` task 1.1 + 1.3: the full game event
   * stream. The record sheet projects it down to `DamageApplied` /
   * `CriticalHit` / `PilotHit` events for this `unitId` and feeds
   * them to the appropriate child components (pilot wound track,
   * armor and structure numbers). The subscription is a pure
   * `useMemo` over props, so it automatically tears down when the
   * selected unit changes (task 1.3).
   */
  events?: readonly IGameEvent[];
  /** A squad's full armor per trooper, when the unit records it. */
  armorPerTrooper?: number;
  /** Optional className for styling */
  className?: string;
}

type ProjectedUnitEvents = {
  readonly pilotHitCount: number;
  readonly damageHitsByLocation: Record<string, number>;
};

function projectUnitEvents(
  unitId: string | undefined,
  events: readonly IGameEvent[] | undefined,
): ProjectedUnitEvents {
  if (!unitId || !events || events.length === 0) {
    return {
      pilotHitCount: 0,
      damageHitsByLocation: {},
    };
  }
  let pilotHitCount = 0;
  const damageHitsByLocation: Record<string, number> = {};
  for (const ev of events) {
    if (ev.type === GameEventType.PilotHit) {
      const payload = ev.payload as IPilotHitPayload;
      if (payload.unitId === unitId) pilotHitCount += 1;
    } else if (ev.type === GameEventType.DamageApplied) {
      const payload = ev.payload as IDamageAppliedPayload;
      if (payload.unitId !== unitId) continue;
      damageHitsByLocation[payload.location] =
        (damageHitsByLocation[payload.location] ?? 0) + 1;
    }
  }
  return { pilotHitCount, damageHitsByLocation };
}

// =============================================================================
// Component
// =============================================================================

/**
 * Record sheet display showing full unit status.
 */
export function RecordSheetDisplay({
  unitName,
  designation,
  state,
  maxArmor,
  maxStructure,
  weapons,
  pilotName,
  gunnery,
  piloting,
  heatSinks,
  heatToCome,
  heatDissipation = heatSinks,
  side,
  spas,
  unitId,
  events,
  armorPerTrooper,
  statusLines = [],
  className = '',
}: RecordSheetDisplayProps): React.ReactElement {
  // Per task 1.1 + 5.1: project the event stream down to the pieces
  // this unit's action panel cares about. `useMemo` subscription
  // automatically tears down (recomputes) when `unitId` changes per
  // task 1.3 — no manual unsubscribe needed because derivation is
  // pure.
  const unitEvents = useMemo(
    () => projectUnitEvents(unitId, events),
    [unitId, events],
  );

  // The unit's real locations, or an explicit unavailable state.
  const locations = useMemo(
    () => projectRecordSheetLocations(state, maxArmor, maxStructure),
    [state, maxArmor, maxStructure],
  );

  // A platoon or squad has no heat, pilot wounds, piloting checks or locations.
  const small = smallUnitKind(state);
  const crew = vehicleCrewState(state);

  const systems = [
    ...(state.shutdown ? ['Shut down'] : []),
    ...unitSystemStatus(state),
    ...statusLines,
  ];

  return (
    <section
      aria-label={`${unitName} record sheet`}
      className={`${SHEET_TONE.panel} ${SHEET_TONE.text} overflow-y-auto px-3 py-3 text-sm ${className}`}
      data-testid="record-sheet"
    >
      <SheetNavigation
        small={!!small}
        armed={weapons.length > 0}
        identity={(range) => (
          <RecordSheetHeader
            armorRange={range}
            unitName={unitName}
            designation={designation}
            destroyed={state.destroyed}
            locations={locations}
            side={side}
          />
        )}
      >
        {(active, names) => (
          <>
            <div hidden={active !== null && active !== 'armor'}>
              {systems.length > 0 && (
                <p
                  className="mt-2 text-xs font-medium"
                  data-testid="unit-systems"
                >
                  {systems.join(' · ')}
                </p>
              )}
              <ShockSigns unit={state} />

              {small && (
                <div className="mt-3">
                  <p className="mb-2 text-xs">Gunnery {gunnery}</p>
                  <SmallUnitStatus
                    state={state}
                    maxArmor={maxArmor}
                    armorPerTrooper={armorPerTrooper}
                  />
                </div>
              )}
            </div>
            <div hidden={active !== null && active !== 'details'}>
              {!small && (
                <>
                  {/* The pilot and heat share one card when the unit tracks heat. */}
                  <div
                    className={`${active ? '' : 'mt-3'} overflow-hidden rounded-md border ${SHEET_TONE.border} ${SHEET_TONE.card}`}
                  >
                    <SheetHeading className="px-3 pt-2">
                      {crew || state.crewType ? 'Crew' : 'Pilot'}
                    </SheetHeading>
                    <PilotStatus
                      name={pilotName}
                      gunnery={gunnery}
                      piloting={piloting}
                      pilotHitCount={unitEvents.pilotHitCount}
                      wounds={shownHits(state)}
                      conscious={state.pilotConscious}
                      crew={crew}
                      several={state.crewType !== undefined}
                    />
                    {tracksHeat(state) && (
                      <div className={`border-t ${SHEET_TONE.border}`}>
                        <SheetHeading
                          className="px-3 pt-2"
                          aside={
                            <span data-testid="record-sheet-heat-sinks">
                              {heatSinks} sinks
                            </span>
                          }
                        >
                          Heat
                        </SheetHeading>
                        <SimpleHeatDisplay
                          heat={state.heat}
                          toCome={heatToCome}
                          heatSinks={heatDissipation}
                          lifeSupportHits={
                            state.componentDamage?.lifeSupport ?? 0
                          }
                          slowed={state.combatState?.kind !== 'aero'}
                        />
                      </div>
                    )}
                  </div>

                  <div className="mt-3 empty:hidden [&>section]:mb-0">
                    <PendingPilotingChecks checks={state.pendingPSRs ?? []} />
                  </div>
                </>
              )}
              <SpecialPilotAbilitiesSection spas={spas} />
            </div>
            {/* Per-location hit counts drive the armor and structure flashes. */}
            {!small && (
              <div
                className="mt-3"
                tabIndex={-1}
                hidden={active !== null && active !== 'armor'}
                data-armor-table={locations.status === 'available' || undefined}
                data-testid="armor-structure-section"
              >
                {!active && (
                  <SheetHeading>
                    {locations.status === 'available' &&
                    locations.structuralIntegrity
                      ? 'Armor'
                      : 'Armor / Structure'}
                  </SheetHeading>
                )}
                <LocationRows
                  locations={locations}
                  damageHitsByLocation={unitEvents.damageHitsByLocation}
                />
              </div>
            )}

            <WeaponTable
              weapons={weapons}
              isQuad={state.isQuad}
              names={names}
              hidden={active !== null && active !== 'weapons'}
            />

            <div hidden={active !== null && active !== 'details'}>
              {/* The state's quirks: empty in a battle played without them. */}
              <UnitQuirkSummary
                collapsible
                className="mt-3"
                quirks={state.unitQuirks}
                weaponQuirks={state.weaponQuirks}
                weaponLabel={(id) => {
                  const weapon = weapons.find((item) => item.id === id);
                  if (!weapon) return undefined;
                  const { full } = recordSheetWeaponLocationLabels(
                    weapon.location,
                    state.isQuad,
                  );
                  return `${weapon.name} — ${full}`;
                }}
              />

              {/* Movement info */}
              <div
                className={`mt-3 border-t pt-2 text-xs ${SHEET_TONE.border} ${SHEET_TONE.muted}`}
                data-testid="movement-info"
              >
                <span>Movement this turn: </span>
                <strong
                  className={`font-semibold ${SHEET_TONE.textStrong}`}
                  data-testid="movement-type"
                >
                  {state.movementThisTurn}
                </strong>
                {state.hexesMovedThisTurn > 0 && (
                  <span data-testid="hexes-moved" className={SHEET_NUMBER}>
                    {' '}
                    ({plural(state.hexesMovedThisTurn, 'hex', 'hexes')})
                  </span>
                )}
              </div>
            </div>
          </>
        )}
      </SheetNavigation>
    </section>
  );
}
