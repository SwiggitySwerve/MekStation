/**
 * WeaponPalette (change `attack-phase-intent-composer`, phase 2, task 2.2).
 *
 * One compact cell per weapon: name/location, Direct/Indirect mode selector for
 * indirect-capable weapons, forecast columns (final TN + hit%) against the
 * weapon's ASSIGNED target, the assigned-target badge with the inline
 * secondary penalty (D5/D6), and block-at-source rendering: a weapon that
 * cannot legally assign to the focused working target renders its toggle
 * disabled with the rules-backed reason and a NON-COLOR-ONLY blocked glyph
 * (same a11y encoding as the movement PosturePalette).
 *
 *
 * Toggling calls `onToggleWeapon(weaponId)` — assignment routing (against
 * the focused target) lives in the store reducer, never here.
 */

import React, { useId } from 'react';

import type { WeaponFireMode } from '@/types/gameplay';

import { AppIcon } from '@/components/ui/AppIcon';
import { fireModeLabel } from '@/utils/gameplay/weaponAttackBuilder';

import type { IWeaponPaletteRow } from './composer.types';

import { HeatSign } from '../HeatSign';
import { recordSheetWeaponLocationLabels } from '../recordSheetLiveFacts';
import { WeaponAimControl, WeaponCallControl } from './AimControl';
import { FOCUS_RING } from './composer.theme';

export interface WeaponPaletteProps {
  readonly rows: readonly IWeaponPaletteRow[];
  readonly onToggleWeapon: (weaponId: string) => void;
  readonly onSetMode: (weaponId: string, mode: WeaponFireMode) => void;
  /** Quad legs sit in the arm and leg slots, so they label as legs. */
  readonly isQuad?: boolean;
}

function cellTone(row: IWeaponPaletteRow, assigned: boolean): string {
  if (assigned) return 'border-tactical-primary/70 bg-tactical-primary/10';
  if (row.toggleDisabled)
    return 'border-tactical-border/60 bg-tactical-surface';
  return 'border-tactical-border bg-tactical-surface-raised';
}

/** Assignment marker: filled check when assigned, ⊘ when blocked. */
function ToggleMarker({
  row,
  assigned,
}: {
  readonly row: IWeaponPaletteRow;
  readonly assigned: boolean;
}): React.ReactElement {
  if (isRuleBlocked(row) && !assigned) {
    // Non-color-only blocked encoding (mirrors PosturePalette).
    return (
      <span
        aria-hidden="true"
        data-weapon-blocked-glyph="true"
        className="text-tactical-opposing w-3.5 flex-none text-center"
      >
        <AppIcon name="unavailable" size="inline" className="-mx-px" />
      </span>
    );
  }
  return (
    <span
      aria-hidden="true"
      className={`flex h-3.5 w-3.5 flex-none items-center justify-center rounded-[3px] border text-[10px] leading-none font-bold ${
        assigned
          ? 'border-tactical-primary bg-tactical-primary text-tactical-surface'
          : 'border-tactical-border-strong'
      }`}
    >
      {assigned && <AppIcon name="check" size="inline" />}
    </span>
  );
}

/** One palette-wide instruction while no working target is focused. */
const TARGET_HINT = 'Select an enemy on the map to assign weapons.';

/** Blocked by a rule against the focused target, not merely awaiting one. */
function isRuleBlocked(row: IWeaponPaletteRow): boolean {
  return row.toggleDisabled && !row.awaitingTarget;
}

const STAT_CAPTION =
  'text-tactical-text-muted text-[10px] font-medium tracking-wide uppercase';

/**
 * The weapon's own record facts (heat, damage, S/M/L hexes), on one line
 * under the name. Captioned and unbolded so it never reads as the bold
 * projected TN and odds. Shown on roomy desktop only: narrow layouts keep
 * their height, and the desktop list keeps its fixed scroll cap.
 */
function ListedWeaponStats({
  row,
}: {
  readonly row: IWeaponPaletteRow;
}): React.ReactElement | null {
  const stats = row.listedStats;
  if (!stats) return null;
  const { heat, damage, ranges, sheets } = stats;
  const spoken = [
    heat !== null ? `heat ${heat}` : null,
    damage !== null ? `damage ${damage}` : null,
    ranges !== null
      ? `range ${ranges.short}/${ranges.medium}/${ranges.long} hexes (short/medium/long)`
      : null,
    sheets ? `range ${sheets}` : null,
  ].filter(Boolean);
  return (
    <div
      className="text-tactical-text-secondary hidden min-w-0 items-baseline gap-x-2.5 overflow-hidden pl-5 text-[11px] leading-4 whitespace-nowrap tabular-nums lg:flex"
      data-testid={`weapon-stats-${row.weaponId}`}
      data-stat-kind="listed"
    >
      <span className="sr-only">{`Listed stats: ${spoken.join(', ')}`}</span>
      {heat !== null && (
        <span
          aria-hidden="true"
          className="flex-none"
          title="Heat generated per shot"
          data-testid={`weapon-stat-heat-${row.weaponId}`}
        >
          <HeatSign /> {heat}
        </span>
      )}
      {damage !== null && (
        <span
          aria-hidden="true"
          className="min-w-0 truncate"
          title={`Damage ${damage}`}
          data-testid={`weapon-stat-damage-${row.weaponId}`}
        >
          <span className={STAT_CAPTION}>Dmg</span> {damage}
        </span>
      )}
      {ranges !== null && (
        <span
          aria-hidden="true"
          className="flex-none"
          title={`Range in hexes: short ${ranges.short}, medium ${ranges.medium}, long ${ranges.long}`}
          data-testid={`weapon-stat-range-${row.weaponId}`}
        >
          <span className={STAT_CAPTION}>Rng</span> {ranges.short}/
          {ranges.medium}/{ranges.long}
          <span className="text-tactical-text-muted text-[10px]"> hex</span>
        </span>
      )}
      {sheets && (
        <span
          aria-hidden="true"
          className="flex-none"
          title={`Range: ${sheets}`}
          data-testid={`weapon-stat-range-${row.weaponId}`}
        >
          <span className={STAT_CAPTION}>Rng</span> {sheets}
        </span>
      )}
    </div>
  );
}

function WeaponRow({
  row,
  isQuad,
  targetHintId,
  onToggleWeapon,
  onSetMode,
}: {
  readonly row: IWeaponPaletteRow;
  readonly isQuad: boolean;
  readonly targetHintId: string;
  readonly onToggleWeapon: (weaponId: string) => void;
  readonly onSetMode: (weaponId: string, mode: WeaponFireMode) => void;
}): React.ReactElement {
  // Same labels as the record sheet's weapon rows; `data-location` keeps
  // the source id.
  const location = recordSheetWeaponLocationLabels(row.location, isQuad);
  const assigned = row.assignedTargetId !== null;
  // An assigned row whose toggle is blocked is blocked from MOVING to the
  // focused target; its existing shot is judged only by its own reason.
  const reassignText =
    assigned &&
    row.toggleDisabled &&
    row.blockedDestinationName !== undefined &&
    row.toggleDisabledReason !== undefined
      ? `Can't move to ${row.blockedDestinationName}: ${row.toggleDisabledReason}`
      : undefined;
  const reassignId = reassignText
    ? `weapon-reassign-blocked-${row.weaponId}`
    : undefined;
  const reason = reassignText
    ? row.assignmentBlockedReason
    : (row.toggleDisabledReason ?? row.assignmentBlockedReason);
  const reasonId = reason ? `weapon-blocked-reason-${row.weaponId}` : undefined;
  const reasonTitle =
    !assigned && row.toggleDisabled && row.blockedDestinationName !== undefined
      ? `Can't assign to ${row.blockedDestinationName}: ${reason ?? ''}`
      : undefined;
  const reassignTitle = reassignText
    ? `Can't reassign to ${row.blockedDestinationName}: ${row.toggleDisabledReason}.${
        row.assignmentBlockedReason
          ? ''
          : ` The shot on ${row.assignedTargetName} stays valid.`
      }`
    : undefined;
  const toggleDescribedBy =
    [row.awaitingTarget ? targetHintId : undefined, reassignId, reasonId]
      .filter(Boolean)
      .join(' ') || undefined;
  const hasDetail =
    assigned || row.fireModes.length > 0 || Boolean(reason ?? reassignText);

  return (
    <div
      className={`flex min-w-0 flex-col gap-0.5 rounded border px-2 py-1 ${cellTone(row, assigned)}`}
      data-testid={`weapon-palette-row-${row.weaponId}`}
      data-weapon-assigned={assigned ? 'true' : undefined}
      data-weapon-secondary={row.isSecondaryAssignment ? 'true' : undefined}
    >
      <div className="flex min-w-0 items-center gap-2">
        <button
          type="button"
          disabled={row.toggleDisabled}
          onClick={() => onToggleWeapon(row.weaponId)}
          data-testid={`weapon-toggle-${row.weaponId}`}
          data-weapon-blocked={isRuleBlocked(row) ? 'true' : undefined}
          aria-pressed={assigned}
          aria-disabled={row.toggleDisabled}
          aria-describedby={toggleDescribedBy}
          aria-label={`${row.weaponName} (${location.full})${
            assigned ? `, assigned to ${row.assignedTargetName}` : ''
          }${
            reassignText
              ? `, ${reassignText.charAt(0).toLowerCase()}${reassignText.slice(1)}`
              : isRuleBlocked(row)
                ? ` (blocked: ${row.toggleDisabledReason ?? ''})`
                : ''
          }`}
          title={row.weaponName}
          className={`-mx-1 flex min-h-11 min-w-0 flex-1 items-center gap-2 rounded px-1 text-left text-[13px] font-medium transition-colors lg:pointer-fine:min-h-6 ${FOCUS_RING} ${
            row.toggleDisabled
              ? 'text-tactical-text-muted cursor-not-allowed'
              : 'text-tactical-text-strong hover:bg-tactical-surface-hover cursor-pointer'
          }`}
        >
          <ToggleMarker row={row} assigned={assigned} />
          <span className="min-w-0 truncate">{row.weaponName}</span>
          <span
            aria-hidden="true"
            className="text-tactical-text-muted flex-none text-[11px]"
            title={location.full}
            data-location={row.location}
            data-testid={`weapon-location-${row.weaponId}`}
          >
            {location.short}
          </span>
        </button>
        {row.finalToHit !== null && row.hitProbability !== null && (
          <span
            className="text-tactical-text-secondary flex-none text-xs tabular-nums"
            data-testid={`weapon-forecast-${row.weaponId}`}
          >
            TN{' '}
            <span className="text-tactical-text-strong font-semibold">
              {row.finalToHit}
            </span>
            {' · '}
            <span className="text-tactical-text-strong font-semibold">
              {row.hitProbability}%
            </span>
          </span>
        )}
        {row.preview && (
          // Reading before assignment: same projection, dimmed so it never
          // reads as an assigned shot.
          <span
            className="text-tactical-text-muted flex-none text-xs tabular-nums"
            data-testid={`weapon-preview-${row.weaponId}`}
            data-forecast-kind="preview"
            title={`If assigned to ${row.preview.targetName}`}
          >
            <span className="sr-only">If assigned: </span>
            TN{' '}
            <span className="text-tactical-text-secondary font-semibold">
              {row.preview.finalToHit}
            </span>
            {' · '}
            <span className="text-tactical-text-secondary font-semibold">
              {row.preview.hitProbability}%
            </span>
          </span>
        )}
      </div>
      <ListedWeaponStats row={row} />
      {hasDetail && (
        <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 pl-5 text-[11px] leading-4">
          {row.fireModes.length > 0 && (
            <select
              value={row.mode}
              aria-describedby={reasonId}
              onChange={(event) =>
                onSetMode(row.weaponId, event.target.value as WeaponFireMode)
              }
              data-testid={`weapon-mode-${row.weaponId}`}
              aria-label={`${row.weaponName} fire mode`}
              className={`border-tactical-border bg-tactical-surface text-tactical-text min-h-11 rounded border px-1 py-0 text-[11px] lg:pointer-fine:min-h-0 ${FOCUS_RING}`}
            >
              {row.fireModes.map((mode) => (
                <option key={mode} value={mode}>
                  {fireModeLabel(
                    mode,
                    row.weaponId,
                    row.weaponName,
                    row.fireModes,
                  )}
                </option>
              ))}
            </select>
          )}
          <WeaponAimControl
            row={row}
            className={`border-tactical-border bg-tactical-surface text-tactical-text min-h-11 rounded border px-1 py-0 text-[11px] lg:pointer-fine:min-h-0 ${FOCUS_RING}`}
          />
          <WeaponCallControl
            row={row}
            className={`border-tactical-border bg-tactical-surface text-tactical-text min-h-11 rounded border px-1 py-0 text-[11px] lg:pointer-fine:min-h-0 ${FOCUS_RING}`}
          />
          {assigned && (
            <span
              className="text-tactical-text-secondary min-w-0"
              data-testid={`weapon-assignment-${row.weaponId}`}
            >
              {'→ '}
              {row.assignedTargetName}
              {row.aimedAt && `, aimed at the ${row.aimedAt}`}
              {row.isSecondaryAssignment &&
                row.secondaryPenalty !== null &&
                ' '}
              {row.isSecondaryAssignment && row.secondaryPenalty !== null && (
                // Inline secondary penalty at assignment time (D5/D6): visible
                // before any commit, sourced from secondary-target-tracking.
                <span
                  className="text-tactical-allied font-semibold"
                  data-testid={`weapon-secondary-penalty-${row.weaponId}`}
                >
                  secondary +{row.secondaryPenalty}
                </span>
              )}
            </span>
          )}
          {reason && (
            <span
              id={reasonId}
              className="text-tactical-opposing min-w-0"
              data-testid={`weapon-blocked-reason-${row.weaponId}`}
              title={reasonTitle}
            >
              {reason}
            </span>
          )}
          {reassignText && (
            <span
              id={reassignId}
              className="text-tactical-text-muted min-w-0"
              data-testid={`weapon-reassign-blocked-${row.weaponId}`}
              title={reassignTitle}
            >
              {reassignText}
            </span>
          )}
        </div>
      )}
    </div>
  );
}

export function WeaponPalette({
  rows,
  onToggleWeapon,
  onSetMode,
  isQuad = false,
}: WeaponPaletteProps): React.ReactElement {
  const targetHintId = useId();
  const awaitingTarget = rows.some((row) => row.awaitingTarget);
  return (
    <div
      className="flex min-w-0 flex-col gap-1"
      data-testid="attack-weapon-palette"
      role="group"
      aria-label="Weapon palette"
    >
      {awaitingTarget && (
        <p
          id={targetHintId}
          className="text-tactical-text-secondary flex min-w-0 items-center gap-1.5 text-xs"
          data-testid="attack-weapon-palette-target-hint"
        >
          <AppIcon name="info" size="inline" aria-hidden="true" />
          <span className="min-w-0">{TARGET_HINT}</span>
        </p>
      )}
      <div
        className="grid [scrollbar-width:thin] [scrollbar-color:var(--tactical-border-strong)_transparent] grid-cols-[repeat(auto-fill,minmax(min(13.5rem,100%),1fr))] gap-1 overflow-y-auto lg:@min-[36rem]:max-h-[7.25rem] lg:@min-[36rem]:pr-1"
        data-testid="attack-weapon-palette-list"
      >
        {rows.length === 0 && (
          <span
            className="text-tactical-text-muted text-xs"
            data-testid="attack-weapon-palette-empty"
          >
            No weapons available.
          </span>
        )}
        {rows.map((row) => (
          <WeaponRow
            key={row.weaponId}
            row={row}
            isQuad={isQuad}
            targetHintId={targetHintId}
            onToggleWeapon={onToggleWeapon}
            onSetMode={onSetMode}
          />
        ))}
      </div>
    </div>
  );
}
