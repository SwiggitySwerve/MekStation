/**
 * Location Armor Editor Component
 *
 * Compact panel for editing armor values on a selected location.
 * Direct controls for front and rear armor with independent sliders. Every
 * location uses one header pattern: plain "Front" / "Rear" labels (the value
 * sits in the input beside each slider) and the location maximum once, on the
 * Total line. Front and rear share that maximum, so no per-side max is shown.
 */

import React, { useCallback } from 'react';

import type { MechLocation } from '@/types/construction/CriticalSlotAllocation';
import type { LocationArmorData } from '@/types/construction/LocationArmorData';

import { IconButton } from '@/components/ui/IconButton';
import { Input } from '@/components/ui/Input';
import { FRONT_ARMOR_COLOR, REAR_ARMOR_COLOR } from '@/utils/armor/armorColors';
import { getArmorFaceMaximums } from '@/utils/armor/armorFaceMaximums';

import { customizerStyles as cs } from '../styles';
import { hasTorsoRear } from './shared/MechSilhouette';

// =============================================================================
// Types
// =============================================================================

interface LocationArmorEditorProps {
  /** The location being edited */
  location: MechLocation;
  /** Current armor data for the location */
  data: LocationArmorData;
  /** Read-only mode */
  readOnly?: boolean;
  /** Called when armor values change */
  onChange: (front: number, rear?: number) => void;
  /** Called when closing the editor */
  onClose: () => void;
  /**
   * Render as an inset panel inside another card (the armor inspector)
   * instead of a card of its own.
   */
  embedded?: boolean;
}

// =============================================================================
// Component
// =============================================================================

// A 24px hit area around a centred 8px track (the inline gradient's size).
const SLIDER_TRACK_CLASS =
  'flex-1 h-6 bg-transparent bg-[length:100%_8px] bg-center bg-no-repeat appearance-none cursor-pointer [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:bg-current [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-0 [&::-moz-range-thumb]:bg-current';

interface ArmorFaceControlProps {
  location: MechLocation;
  face: 'Front' | 'Rear';
  value: number;
  max: number;
  color: string;
  /** Tone of the empty part of the slider track. */
  emptyTrack: string;
  readOnly: boolean;
  onChange: (value: number) => void;
}

/** Slider and number box for the armor on one face. */
function ArmorFaceControl({
  location,
  face,
  value,
  max,
  color,
  emptyTrack,
  readOnly,
  onChange,
}: ArmorFaceControlProps): React.ReactElement {
  const label = `${location} ${face.toLowerCase()} armor`;
  const filled = max > 0 ? (value / max) * 100 : 0;

  return (
    <div className="mb-4">
      <div className="mb-1.5 flex items-center justify-between">
        <span
          className="text-xs font-semibold tracking-wide uppercase"
          style={{ color }}
        >
          {face}
        </span>
      </div>
      <div className="flex items-center gap-3">
        <input
          type="range"
          aria-label={label}
          min={0}
          max={max}
          value={value}
          onChange={(e) => onChange(parseInt(e.target.value, 10))}
          disabled={readOnly}
          className={SLIDER_TRACK_CLASS}
          style={{
            color,
            backgroundImage: `linear-gradient(to right, ${color} 0%, ${color} ${filled}%, ${emptyTrack} ${filled}%, ${emptyTrack} 100%)`,
          }}
        />
        <div className="shrink-0">
          <Input
            variant="compact"
            type="number"
            aria-label={label}
            value={value}
            onChange={(e) => onChange(parseInt(e.target.value, 10) || 0)}
            disabled={readOnly}
            min={0}
            max={max}
            className={`!w-16 text-center font-medium ${cs.input.noSpinners}`}
            style={{ borderColor: color }}
          />
        </div>
      </div>
    </div>
  );
}

/**
 * Compact editor panel for a single armor location
 * Uses direct front/rear controls instead of split slider
 */
export function LocationArmorEditor({
  location,
  data,
  readOnly = false,
  onChange,
  onClose,
  embedded = false,
}: LocationArmorEditorProps): React.ReactElement {
  const showRear = hasTorsoRear(location);
  const maxArmor = data.maximum;

  const front = data.current;
  const rear = data.rear ?? 0;
  const total = front + rear;

  // Calculate max for each slider (capped by what the other allows)
  const { front: maxFront, rear: maxRear } = getArmorFaceMaximums(
    maxArmor,
    front,
    rear,
  );

  // Handlers
  const handleFrontChange = useCallback(
    (value: number) => {
      const newFront = Math.max(0, Math.min(value, maxFront));
      onChange(newFront, showRear ? rear : undefined);
    },
    [maxFront, onChange, showRear, rear],
  );

  const handleRearChange = useCallback(
    (value: number) => {
      const newRear = Math.max(0, Math.min(value, maxRear));
      onChange(front, newRear);
    },
    [maxRear, onChange, front],
  );

  // Embedded, the editor is a raised panel, so its empty tracks drop to the
  // page tone to stay visible against it.
  const emptyTrack = embedded ? 'var(--surface-deep)' : 'var(--surface-raised)';

  return (
    <div
      className={
        embedded
          ? 'bg-surface-raised border-border-theme rounded-lg border p-3'
          : 'bg-surface-base border-border-theme rounded-lg border p-4'
      }
      data-testid="location-armor-editor"
    >
      {/* Header Row */}
      <div
        className={`flex items-center justify-between ${embedded ? 'mb-1' : 'mb-4'}`}
      >
        <h4 className="text-text-theme-primary text-base font-semibold">
          {location}
        </h4>
        <IconButton icon="close" label="Close editor" onClick={onClose} />
      </div>

      <ArmorFaceControl
        location={location}
        face="Front"
        value={front}
        max={maxFront}
        color={FRONT_ARMOR_COLOR}
        emptyTrack={emptyTrack}
        readOnly={readOnly}
        onChange={handleFrontChange}
      />

      {/* Only torso locations carry rear armor. */}
      {showRear && (
        <ArmorFaceControl
          location={location}
          face="Rear"
          value={rear}
          max={maxRear}
          color={REAR_ARMOR_COLOR}
          emptyTrack={emptyTrack}
          readOnly={readOnly}
          onChange={handleRearChange}
        />
      )}

      {/* Total Summary Bar */}
      <div className="border-border-theme border-t pt-3">
        <div className="mb-1.5 flex items-center justify-between">
          <span className="text-text-theme-secondary text-xs font-medium tracking-wide uppercase">
            Total
          </span>
          <span className="text-text-theme-primary text-sm font-semibold">
            {total}{' '}
            <span className="text-text-theme-secondary font-normal">
              / {maxArmor}
            </span>
          </span>
        </div>
        {/* Visual bar showing total allocation */}
        <div
          className={`${embedded ? 'bg-surface-deep' : 'bg-surface-raised'} flex h-2 overflow-hidden rounded-full`}
        >
          {/* Front portion */}
          <div
            className="h-full transition-all duration-150"
            style={{
              width: `${maxArmor > 0 ? (front / maxArmor) * 100 : 0}%`,
              backgroundColor: FRONT_ARMOR_COLOR,
            }}
          />
          {/* Rear portion */}
          {showRear && (
            <div
              className="h-full transition-all duration-150"
              style={{
                width: `${maxArmor > 0 ? (rear / maxArmor) * 100 : 0}%`,
                backgroundColor: REAR_ARMOR_COLOR,
              }}
            />
          )}
        </div>
      </div>
    </div>
  );
}
