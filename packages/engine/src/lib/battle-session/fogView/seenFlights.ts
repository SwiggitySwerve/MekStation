import type { IHexCoordinate, IUnitGameState } from '@/types/gameplay';
import type { IFlightState } from '@/utils/gameplay/aerospace/state';

/** What an audience sees of a battle right after an event. */
export interface IFlightSight {
  readonly owns: (unitId: string) => boolean;
  readonly seesHex: (unitId: string, hex: IHexCoordinate) => boolean;
}

interface ISeenFlight {
  readonly turn: number;
  /** For each hex of the flight, whether it was in sight. */
  readonly seen: readonly boolean[];
}

const flightOf = (unit: IUnitGameState): IFlightState | undefined =>
  unit.combatState?.kind === 'aero' ? unit.combatState.state.flight : undefined;

/**
 * The hexes of this turn's flights that one audience saw, judged once, by its
 * sight right after the move. A unit that moves up later in the turn does not
 * see where an aircraft had flown before.
 */
export class SeenFlights {
  private readonly flights = new Map<string, ISeenFlight>();
  private readonly shown = new WeakMap<IUnitGameState, IUnitGameState>();
  private owns: IFlightSight['owns'] = () => false;

  /** Judges the flights that are new since the last event. */
  public after(
    units: Readonly<Record<string, IUnitGameState>>,
    turn: number,
    { owns, seesHex }: IFlightSight,
  ): void {
    this.owns = owns;
    for (const unit of Object.values(units)) {
      const path = flightOf(unit)?.path ?? [];
      if (path.length === 0 || owns(unit.id)) continue;
      if (this.flights.get(unit.id)?.turn === turn) continue;
      const seen = path.map((hex) => seesHex(unit.id, hex));
      this.flights.set(unit.id, { turn, seen });
    }
  }

  /**
   * The unit with no more of its flight than was seen: the hexes in sight, and
   * whom it struck only if that is one of the audience's own.
   */
  public cut(unit: IUnitGameState): IUnitGameState {
    const known = this.shown.get(unit);
    if (known) return known;
    const { combatState } = unit;
    if (combatState?.kind !== 'aero' || !combatState.state.flight) return unit;
    const { struck, ...flight } = combatState.state.flight;
    const seen = this.flights.get(unit.id)?.seen ?? [];
    const inSight = (_: unknown, index: number) => seen[index] === true;
    const shown: IUnitGameState = {
      ...unit,
      combatState: {
        kind: 'aero',
        state: {
          ...combatState.state,
          flight: {
            ...flight,
            path: flight.path.filter(inSight),
            facings: flight.facings.filter(inSight),
            ...(struck !== undefined && this.owns(struck) ? { struck } : {}),
          },
        },
      },
    };
    this.shown.set(unit, shown);
    return shown;
  }
}
