import React, { useEffect, useRef, useState } from 'react';

import { AppIcon } from '@/components/ui/AppIcon';
import { PILOT_DEATH_WOUND_THRESHOLD } from '@/utils/gameplay/damage/constants';

import {
  SHEET_DAMAGE_CHIP,
  SHEET_LABEL,
  SHEET_NUMBER,
  SHEET_TONE,
} from './RecordSheetPanels.styles';

/** The wound track has one box per wound up to the lethal threshold. */
const PILOT_WOUND_TRACK = PILOT_DEATH_WOUND_THRESHOLD;

// =============================================================================
// Pilot Status
// =============================================================================

export interface PilotStatusProps {
  name: string;
  gunnery: number;
  piloting: number;
  wounds: number;
  conscious: boolean;
  /**
   * A vehicle crew's state (`vehicleCrewState`), shown in place of the wound
   * track: a crew takes no pilot wounds.
   */
  crew?: readonly string[];
  /** The wounds are those of a crew of several people. */
  several?: boolean;
  /**
   * Per `add-damage-feedback-ui` task 1.1 + 5.1 + 5.2: monotonic
   * counter of `PilotHit` events consumed by the parent
   * `RecordSheetDisplay`. Each increment re-triggers the amber
   * consciousness-roll pulse on the wound track for 500ms so the
   * player sees the roll happen even if it passes. The parent owns
   * the source-of-truth `conscious` flag (reactive to `IUnitGameState`
   * per spec scenario "passed roll leaves no badge") so this counter
   * only drives the transient pulse animation — never the persistent
   * unconscious banner.
   */
  pilotHitCount?: number;
}

export function PilotStatus({
  name,
  gunnery,
  piloting,
  wounds,
  conscious,
  crew,
  several = false,
  pilotHitCount = 0,
}: PilotStatusProps): React.ReactElement {
  // Per task 5.2: pulse the wound track amber for 500ms whenever a
  // new PilotHit lands. We dedupe against the previous count so
  // re-renders with the same count don't retrigger the pulse.
  const lastSeenCount = useRef(pilotHitCount);
  const [isPulsing, setIsPulsing] = useState(false);
  useEffect(() => {
    if (pilotHitCount > lastSeenCount.current) {
      lastSeenCount.current = pilotHitCount;
      setIsPulsing(true);
      const t = setTimeout(() => setIsPulsing(false), 500);
      return () => clearTimeout(t);
    }
    lastSeenCount.current = pilotHitCount;
    return undefined;
  }, [pilotHitCount]);

  const woundIndicators = [];
  for (let i = 0; i < PILOT_WOUND_TRACK; i++) {
    woundIndicators.push(
      <span
        key={i}
        className={`h-3 w-3 rounded-full border ${
          i < wounds
            ? 'border-[#ff7a66] bg-[#ff7a66]'
            : 'border-white/25 bg-transparent'
        }`}
        data-testid={`pilot-wound-${i}`}
        data-filled={i < wounds}
      />,
    );
  }

  return (
    <div className="px-3 pt-1 pb-2.5" data-testid="pilot-status">
      {/*
        Per `add-interactive-combat-core-ui` § 9.3: an unconscious
        pilot gets a full-width banner at the top of the pilot panel
        so the player sees the state immediately even when the small
        inline "UNCONSCIOUS" label is clipped. The original inline
        label is preserved for tests and accessibility.
      */}
      {!conscious && (
        <div
          className="mb-2 flex items-center gap-2 rounded-sm border border-[#ff7a66]/60 bg-[#ff7a66]/15 px-2 py-1 text-xs font-bold tracking-wide text-[#ffc2b7] uppercase"
          data-testid="pilot-unconscious-banner"
          role="alert"
        >
          <AppIcon name="warning" size="inline" aria-hidden="true" />
          <span>
            {several ? 'Crew' : 'Pilot'} unconscious — cannot act this turn
          </span>
        </div>
      )}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span
          className={`min-w-0 grow basis-24 font-medium wrap-anywhere ${SHEET_TONE.textStrong}`}
          data-testid="pilot-name"
        >
          {name}
        </span>
        {!conscious && (
          <span className={SHEET_DAMAGE_CHIP} data-testid="pilot-unconscious">
            UNCONSCIOUS
          </span>
        )}
        {/* Term and value read as "Gunnery: 3" in text and to assistive
            tech; the space between them is a text node flex leaves out. */}
        <dl className="flex shrink-0 items-baseline gap-3">
          <div
            className="flex items-baseline gap-1"
            data-testid="pilot-gunnery"
          >
            <dt className={SHEET_LABEL}>Gunnery:</dt>{' '}
            <dd className={`text-sm font-semibold ${SHEET_NUMBER}`}>
              {gunnery}
            </dd>
          </div>
          <div
            className="flex items-baseline gap-1"
            data-testid="pilot-piloting"
          >
            <dt className={SHEET_LABEL}>Piloting:</dt>{' '}
            <dd className={`text-sm font-semibold ${SHEET_NUMBER}`}>
              {piloting}
            </dd>
          </div>
        </dl>
      </div>
      {crew && (
        <p
          className="mt-2 flex flex-wrap items-center gap-2 py-0.5"
          data-testid="crew-state"
        >
          <span className={`w-14 ${SHEET_LABEL}`}>State</span>{' '}
          {crew.length === 0
            ? 'Unhurt'
            : crew.map((state) => (
                <span key={state} className={SHEET_DAMAGE_CHIP}>
                  {state}
                </span>
              ))}
        </p>
      )}
      {/*
        Per `add-damage-feedback-ui` task 5.2: the wound track frame
        pulses amber for 500ms on a new PilotHit, then fades. The
        ring is a pure overlay on top of the wound pips — it does
        not affect the pips themselves so the per-pip tests keep
        working. The group carries the wound count as text so the
        track is not read from colour alone.
      */}
      {!crew && (
        <div
          role="group"
          aria-label={`Wounds: ${wounds} of ${PILOT_WOUND_TRACK}`}
          className={`relative -mx-1 mt-2 flex flex-wrap items-center gap-2 rounded px-1 py-0.5 transition-shadow duration-500 ${
            isPulsing
              ? 'bg-[#f6bc54]/10 shadow-[0_0_0_2px_rgba(246,188,84,0.7)]'
              : ''
          }`}
          data-testid="pilot-wounds"
          data-pulsing={isPulsing || undefined}
        >
          <span aria-hidden="true" className={`w-14 ${SHEET_LABEL}`}>
            Wounds
          </span>
          <span aria-hidden="true" className="flex items-center gap-1">
            {woundIndicators}
          </span>
          <span
            aria-hidden="true"
            className={`ml-auto text-xs ${SHEET_NUMBER} ${
              wounds > 0 ? SHEET_TONE.coral : SHEET_TONE.muted
            }`}
          >
            {wounds}/{PILOT_WOUND_TRACK}
          </span>
        </div>
      )}
    </div>
  );
}
