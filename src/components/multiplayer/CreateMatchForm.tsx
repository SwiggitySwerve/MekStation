import { useState } from 'react';
/**
 * CreateMatchForm — render the create-match form on the multiplayer hub.
 *
 * Wave 5 of Phase 4 (capstone integration). Pure controlled-form
 * component. The page owns the submit side-effect (POST + navigate)
 * and threads it through `onSubmit`.
 *
 * Sizes come from the layout table the server seats players by, and the
 * limits under a field from the values its control enforces.
 */

import type { MatchRosterPresetId } from '@/lib/multiplayer/matchRosterPresets';
import type { IMatchUnitBootstrapEntry } from '@/lib/multiplayer/server/IMatchStore';
import type { TeamLayout } from '@/types/multiplayer/Lobby';

import {
  CustomRosterFields,
  useCustomRoster,
} from '@/components/multiplayer/CustomRosterFields';
import { ModeAvailabilityNotice } from '@/components/multiplayer/ModeAvailabilityNotice';
import { Button, Checkbox, Input, Select } from '@/components/ui';
import { PLAY_WITHOUT_QUIRKS } from '@/constants/scenario/battleSetupRules';
import {
  buildMatchUnitBootstrapForCustomRoster,
  buildMatchUnitBootstrapForPreset,
  DEFAULT_MATCH_ROSTER_PRESET_ID,
  MATCH_ROSTER_PRESETS,
} from '@/lib/multiplayer/matchRosterPresets';
import { MAX_SPECTATORS_PER_MATCH } from '@/lib/multiplayer/server/lobby/spectatorSeats';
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
  readonly compactAvailability?: boolean;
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
  label: `${teamSize(seats)} (${seats.length} players)`,
}));

const PLAYER_LIMITS = `${PLAYERS[0].seats.length} to ${PLAYERS[PLAYERS.length - 1].seats.length} players, one 'Mech each. The computer can take open seats. Up to ${MAX_SPECTATORS_PER_MATCH} people can watch.`;

const MAP_RADIUS = { min: 4, max: 20 };
const TURN_LIMIT = { min: 5, max: 50 };

type MatchRosterMode = 'preset' | 'custom';

// =============================================================================
// Component
// =============================================================================

export function CreateMatchForm(
  props: ICreateMatchFormProps,
): React.ReactElement {
  const [layout, setLayout] = useState<TeamLayout>('1v1');
  const [displayName, setDisplayName] = useState<string>('MechWarrior');
  const [mapRadius, setMapRadius] = useState<number>(8);
  const [turnLimit, setTurnLimit] = useState<number>(20);
  const [withoutQuirks, setWithoutQuirks] = useState<boolean>(false);
  const [rosterMode, setRosterMode] = useState<MatchRosterMode>('preset');
  const [rosterPresetId, setRosterPresetId] = useState<MatchRosterPresetId>(
    DEFAULT_MATCH_ROSTER_PRESET_ID,
  );
  const customRoster = useCustomRoster(layout, rosterMode === 'custom');

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        void props.onSubmit({
          layout,
          displayName,
          mapRadius,
          turnLimit,
          fogOfWar: false,
          ...(withoutQuirks ? { optionalRules: [PLAY_WITHOUT_QUIRKS.id] } : {}),
          rosterMode,
          rosterPresetId,
          unitBootstrap:
            rosterMode === 'custom'
              ? buildMatchUnitBootstrapForCustomRoster(
                  layout,
                  customRoster.seatInputs,
                  mapRadius,
                )
              : buildMatchUnitBootstrapForPreset(
                  layout,
                  rosterPresetId,
                  mapRadius,
                ),
        });
      }}
      className="space-y-4"
    >
      <ModeAvailabilityNotice
        mode="hosted"
        compact={props.compactAvailability}
      />
      <Input
        id="cm-displayName"
        label="Display name"
        variant="compact"
        type="text"
        value={displayName}
        onChange={(e) => setDisplayName(e.target.value)}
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
      <fieldset className="border-border-theme bg-surface-deep/70 space-y-3 rounded border p-3">
        <legend className="text-text-theme-secondary px-1 text-xs font-medium tracking-wide uppercase">
          Unit roster
        </legend>
        <div className="grid grid-cols-2 gap-2">
          <label className="border-border-theme bg-surface-deep text-text-theme-primary flex items-center gap-2 rounded border px-3 py-2 text-sm">
            <input
              type="radio"
              name="cm-rosterMode"
              value="preset"
              checked={rosterMode === 'preset'}
              onChange={() => setRosterMode('preset')}
              className="border-border-theme bg-surface-deep h-4 w-4 text-emerald-600 focus:ring-emerald-500"
            />
            <span>Preset</span>
          </label>
          <label className="border-border-theme bg-surface-deep text-text-theme-primary flex items-center gap-2 rounded border px-3 py-2 text-sm">
            <input
              type="radio"
              name="cm-rosterMode"
              value="custom"
              checked={rosterMode === 'custom'}
              onChange={() => setRosterMode('custom')}
              className="border-border-theme bg-surface-deep h-4 w-4 text-emerald-600 focus:ring-emerald-500"
            />
            <span>Custom</span>
          </label>
        </div>
        {rosterMode === 'preset' ? (
          <Select
            id="cm-rosterPreset"
            label="Unit roster preset"
            variant="compact"
            value={rosterPresetId}
            onChange={(e) =>
              setRosterPresetId(e.target.value as MatchRosterPresetId)
            }
            options={MATCH_ROSTER_PRESETS.map((preset) => ({
              value: preset.id,
              label: preset.label,
            }))}
          />
        ) : (
          <CustomRosterFields roster={customRoster} />
        )}
      </fieldset>
      <div className="grid grid-cols-2 gap-3">
        <Input
          id="cm-mapRadius"
          label="Map radius"
          description={`${MAP_RADIUS.min} to ${MAP_RADIUS.max} hexes`}
          variant="compact"
          type="number"
          {...MAP_RADIUS}
          value={mapRadius}
          onChange={(e) => setMapRadius(Number(e.target.value))}
        />
        <Input
          id="cm-turnLimit"
          label="Turn limit"
          description={`${TURN_LIMIT.min} to ${TURN_LIMIT.max} turns`}
          variant="compact"
          type="number"
          {...TURN_LIMIT}
          value={turnLimit}
          onChange={(e) => setTurnLimit(Number(e.target.value))}
        />
      </div>
      <Checkbox
        label={PLAY_WITHOUT_QUIRKS.label}
        description={PLAY_WITHOUT_QUIRKS.description}
        checked={withoutQuirks}
        onChange={setWithoutQuirks}
      />
      <Checkbox
        label="Double-blind (fog of war)"
        description="Fog of war is unavailable in multiplayer in this release."
        checked={false}
        disabled
        onChange={() => undefined}
      />
      <Button type="submit" variant="primary" fullWidth disabled={props.busy}>
        {props.busy ? 'Creating…' : 'Create match'}
      </Button>
    </form>
  );
}
