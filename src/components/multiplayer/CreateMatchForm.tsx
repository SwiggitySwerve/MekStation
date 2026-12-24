/**
 * The Create Match form. The page sends the match and opens its lobby.
 *
 * Sizes come from the layout table the server seats players by, and the
 * limits under a field from the values its control enforces.
 */
import { useState } from 'react';

import type { MatchRosterPresetId } from '@/lib/multiplayer/matchRosterPresets';
import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';
import type { TeamLayout } from '@/types/multiplayer/Lobby';

import {
  CustomRosterFields,
  useCustomRoster,
} from '@/components/multiplayer/CustomRosterFields';
import { Button, Checkbox, Input, Notice, Select } from '@/components/ui';
import {
  isSetupRuleOn,
  USE_DESIGN_QUIRKS,
  withSetupRule,
} from '@/constants/scenario/battleSetupRules';
import {
  buildMatchUnitBootstrapForCustomRoster,
  buildMatchUnitBootstrapForPreset,
  DEFAULT_MATCH_ROSTER_PRESET_ID,
  MATCH_ROSTER_PRESETS,
  rosterUnitName,
} from '@/lib/multiplayer/matchRosterPresets';
import { MAX_SPECTATORS_PER_MATCH } from '@/lib/multiplayer/server/lobby/spectatorSeats';
import { unitsOfSeats } from '@/lib/multiplayer/server/sideAssignments';
import { defaultSeats, HOSTED_LAYOUTS } from '@/types/multiplayer/Lobby';

import { teamSize } from './teamSize';

// =============================================================================
// Props
// =============================================================================

export interface ICreateMatchFormValue {
  readonly layout: TeamLayout;
  readonly displayName: string;
  readonly mapRadius: number;
  readonly turnLimit: number;
  readonly fogOfWar: boolean;
  /** Present only when a rule is switched on. */
  readonly optionalRules?: readonly string[];
  readonly rosterMode: MatchRosterMode;
  readonly rosterPresetId: MatchRosterPresetId;
  readonly unitBootstrap: readonly IMatchUnitBootstrapEntry[];
}

export interface ICreateMatchFormProps {
  readonly onSubmit: (value: ICreateMatchFormValue) => void | Promise<void>;
  readonly busy?: boolean;
  readonly error?: string | null;
  /** Offered until the player types another one. */
  readonly defaultName?: string;
  /** Another step comes first, so this button is not the main one. */
  readonly secondary?: boolean;
}

// =============================================================================
// Constants
// =============================================================================

/** Players in every layout on offer, the fewest first. */
const PLAYERS = HOSTED_LAYOUTS.map((layout) => ({
  layout,
  seats: defaultSeats(layout),
}));

const LAYOUT_OPTIONS = PLAYERS.map(({ layout, seats }) => ({
  value: layout,
  label: `${teamSize(seats)} (${seats.length} Players)`,
}));

const PLAYER_LIMITS = `${PLAYERS[0].seats.length} to ${PLAYERS[PLAYERS.length - 1].seats.length} seats with one 'Mech each; at least one needs a person. Friends join with the room code, the computer can take open seats, and up to ${MAX_SPECTATORS_PER_MATCH} people can watch.`;

const MAP_RADIUS = { min: 4, max: 20 };
const TURN_LIMIT = { min: 5, max: 50 };

type MatchRosterMode = 'preset' | 'custom';

/** "Alpha: 4 × Atlas AS7-D · Bravo: 4 × Marauder MAD-3R", as the match starts. */
function sidesText(
  layout: TeamLayout,
  units: readonly IMatchUnitBootstrapEntry[],
): string {
  const seats = defaultSeats(layout);
  const owned = unitsOfSeats(seats, units);
  const sides = new Map<string, Map<string, number>>();
  for (const seat of seats) {
    const designs = sides.get(seat.side) ?? new Map<string, number>();
    sides.set(seat.side, designs);
    for (const { unitRef } of owned.get(seat.slotId) ?? [])
      designs.set(unitRef, (designs.get(unitRef) ?? 0) + 1);
  }
  return Array.from(sides, ([side, designs]) => {
    const parts = Array.from(designs, ([unitRef, count]) =>
      `${count > 1 ? `${count} × ` : ''}${rosterUnitName(unitRef)}`.replace(
        / /g,
        '\u00a0',
      ),
    );
    return `${side}:\u00a0${parts.join(', ')}`;
  }).join(' · ');
}

const ROSTER_OPTIONS = [
  ...MATCH_ROSTER_PRESETS.map(({ id, label }) => ({ value: id, label })),
  { value: 'custom', label: "Custom: Choose Each 'Mech" },
];

// =============================================================================
// Component
// =============================================================================

export function CreateMatchForm({
  onSubmit,
  busy,
  error,
  defaultName = 'MechWarrior',
  secondary,
}: ICreateMatchFormProps): React.ReactElement {
  const [layout, setLayout] = useState<TeamLayout>('1v1');
  const [typedName, setTypedName] = useState<string | null>(null);
  const [mapRadius, setMapRadius] = useState<number>(8);
  const [turnLimit, setTurnLimit] = useState<number>(20);
  const [optionalRules, setOptionalRules] = useState<readonly string[]>([]);
  const [rosterMode, setRosterMode] = useState<MatchRosterMode>('preset');
  const [rosterPresetId, setRosterPresetId] = useState<MatchRosterPresetId>(
    DEFAULT_MATCH_ROSTER_PRESET_ID,
  );
  const customRoster = useCustomRoster(layout, rosterMode === 'custom');
  const displayName = typedName ?? defaultName;
  const unitBootstrap =
    rosterMode === 'custom'
      ? buildMatchUnitBootstrapForCustomRoster(
          layout,
          customRoster.seatInputs,
          mapRadius,
        )
      : buildMatchUnitBootstrapForPreset(layout, rosterPresetId, mapRadius);

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void onSubmit({
          layout,
          displayName,
          mapRadius,
          turnLimit,
          fogOfWar: false,
          ...(optionalRules.length > 0 ? { optionalRules } : {}),
          rosterMode,
          rosterPresetId,
          unitBootstrap,
        });
      }}
      className="space-y-4"
    >
      <Input
        id="cm-displayName"
        label="Display Name"
        variant="compact"
        type="text"
        value={displayName}
        onChange={(e) => setTypedName(e.target.value)}
        maxLength={64}
        required
      />
      <Select
        id="cm-layout"
        label="Players"
        description={PLAYER_LIMITS}
        variant="compact"
        value={layout}
        onChange={(e) => {
          const next = e.target.value as TeamLayout;
          customRoster.freeRemovedSeats(next);
          setLayout(next);
        }}
        options={LAYOUT_OPTIONS}
      />
      <div>
        <Select
          id="cm-roster"
          label="'Mechs"
          variant="compact"
          value={rosterMode === 'custom' ? 'custom' : rosterPresetId}
          aria-describedby={
            rosterMode === 'preset' ? 'cm-roster-sides' : undefined
          }
          onChange={(e) => {
            if (e.target.value === 'custom') {
              setRosterMode('custom');
              return;
            }
            setRosterMode('preset');
            setRosterPresetId(e.target.value as MatchRosterPresetId);
          }}
          options={ROSTER_OPTIONS}
        />
        {rosterMode === 'preset' && (
          <p
            id="cm-roster-sides"
            className="text-text-theme-secondary mt-2 text-xs"
          >
            {sidesText(layout, unitBootstrap)}
          </p>
        )}
      </div>
      {rosterMode === 'custom' && <CustomRosterFields roster={customRoster} />}
      <div className="grid grid-cols-2 gap-3">
        <Input
          id="cm-mapRadius"
          label="Map Radius"
          description={`${MAP_RADIUS.min} to ${MAP_RADIUS.max} hexes`}
          variant="compact"
          type="number"
          {...MAP_RADIUS}
          value={mapRadius}
          onChange={(e) => setMapRadius(Number(e.target.value))}
        />
        <Input
          id="cm-turnLimit"
          label="Turn Limit"
          description={`${TURN_LIMIT.min} to ${TURN_LIMIT.max} turns`}
          variant="compact"
          type="number"
          {...TURN_LIMIT}
          value={turnLimit}
          onChange={(e) => setTurnLimit(Number(e.target.value))}
        />
      </div>
      <Checkbox
        label={USE_DESIGN_QUIRKS.label}
        description={USE_DESIGN_QUIRKS.description}
        checked={isSetupRuleOn(USE_DESIGN_QUIRKS, optionalRules)}
        onChange={(on) =>
          setOptionalRules(withSetupRule(USE_DESIGN_QUIRKS, on, optionalRules))
        }
      />
      <Notice>{error}</Notice>
      <Button
        type="submit"
        variant={secondary ? 'secondary' : 'primary'}
        fullWidth
        disabled={busy}
      >
        {busy ? 'Creating…' : 'Create Match'}
      </Button>
    </form>
  );
}
