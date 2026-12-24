import { Fragment, useState } from 'react';
/**
 * CreateMatchForm — render the create-match form on the multiplayer hub.
 *
 * Wave 5 of Phase 4 (capstone integration). Pure controlled-form
 * component. The page owns the submit side-effect (POST + navigate)
 * and threads it through `onSubmit`.
 *
 * Layouts come from the same enumeration the server uses
 * (`TeamLayout`); we don't hard-code the list so adding a new layout
 * upstream automatically widens the dropdown.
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
import {
  CORE_BATTLE_RULES,
  CORE_RULES_HEADING,
  HOSTED_BATTLE_RULES,
} from '@/constants/scenario/battleSetupRules';
import {
  buildMatchUnitBootstrapForCustomRoster,
  buildMatchUnitBootstrapForPreset,
  DEFAULT_MATCH_ROSTER_PRESET_ID,
  MATCH_ROSTER_PRESETS,
} from '@/lib/multiplayer/matchRosterPresets';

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

/**
 * Layouts exposed in the hub dropdown. Mirrors `TeamLayoutSchema` —
 * keep in lockstep when adding a new variant upstream. Listed in
 * play-frequency order (most common first).
 */
const LAYOUT_OPTIONS: ReadonlyArray<{ value: TeamLayout; label: string }> = [
  { value: '1v1', label: '1 vs 1' },
  { value: '2v2', label: '2 vs 2' },
  { value: '3v3', label: '3 vs 3' },
  { value: '4v4', label: '4 vs 4' },
  { value: 'ffa-2', label: 'Free-for-all (2)' },
  { value: 'ffa-3', label: 'Free-for-all (3)' },
  { value: 'ffa-4', label: 'Free-for-all (4)' },
  { value: 'ffa-5', label: 'Free-for-all (5)' },
  { value: 'ffa-6', label: 'Free-for-all (6)' },
  { value: 'ffa-7', label: 'Free-for-all (7)' },
  { value: 'ffa-8', label: 'Free-for-all (8)' },
];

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
  const [battleRules, setBattleRules] = useState<readonly string[]>([]);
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
          ...(battleRules.length > 0 ? { optionalRules: battleRules } : {}),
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
        label="Team layout"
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
          variant="compact"
          type="number"
          min={4}
          max={20}
          value={mapRadius}
          onChange={(e) => setMapRadius(Number(e.target.value))}
        />
        <Input
          id="cm-turnLimit"
          label="Turn limit"
          variant="compact"
          type="number"
          min={5}
          max={50}
          value={turnLimit}
          onChange={(e) => setTurnLimit(Number(e.target.value))}
        />
      </div>
      {HOSTED_BATTLE_RULES.map(({ id, label, description }) => (
        <Fragment key={id}>
          {id === CORE_BATTLE_RULES[0].id && (
            <h3 className="text-sm font-semibold">{CORE_RULES_HEADING}</h3>
          )}
          <Checkbox
            label={label}
            description={description}
            checked={battleRules.includes(id)}
            onChange={(checked) =>
              setBattleRules((held) =>
                checked ? [...held, id] : held.filter((rule) => rule !== id),
              )
            }
          />
        </Fragment>
      ))}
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
