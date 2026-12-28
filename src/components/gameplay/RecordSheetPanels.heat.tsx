import React from 'react';

import {
  MAX_HEAT,
  HEAT_THRESHOLDS,
  getHeatColorClass,
  getActiveHeatEffects,
} from '@/constants/heat';

import { HeatToCome } from './HeatToCome';
import { SHEET_NUMBER, SHEET_TONE } from './RecordSheetPanels.styles';

/**
 * The heat bar labels the four canonical to-hit threshold breakpoints (8 = +1,
 * 13 = +2, 17 = +3, 24 = +4) as inline tick marks so the player can see "how
 * close am I to the next penalty" at a glance. Values are pulled from
 * `HEAT_THRESHOLDS` so they stay in sync with the combat engine's canonical
 * table rather than drifting into a local literal.
 */
const HEAT_TICK_THRESHOLDS: ReadonlyArray<{
  readonly value: number;
  readonly modifier: string;
}> = [
  { value: HEAT_THRESHOLDS.TO_HIT_1, modifier: '+1' },
  { value: HEAT_THRESHOLDS.TO_HIT_2, modifier: '+2' },
  { value: HEAT_THRESHOLDS.TO_HIT_3, modifier: '+3' },
  { value: HEAT_THRESHOLDS.TO_HIT_4, modifier: '+4' },
];

// =============================================================================
// Simple Heat Display
// =============================================================================

export function SimpleHeatDisplay({
  heat,
  toCome = 0,
  heatSinks,
  lifeSupportHits,
  slowed,
}: {
  heat: number;
  /** Heat made this turn that the Heat phase still has to add. */
  toCome?: number;
  heatSinks: number;
  lifeSupportHits: number;
  /** Whether heat slows this unit. */
  slowed: boolean;
}): React.ReactElement {
  const heatPercent = Math.min((heat / MAX_HEAT) * 100, 100);
  const effects = getActiveHeatEffects(heat, lifeSupportHits, slowed);

  return (
    <div className="px-3 pt-1 pb-2.5" data-testid="heat-display">
      <div className="flex items-center gap-3">
        <div className="@container/scale min-w-0 flex-1">
          {/*
            Relative wrapper so the threshold tick marks can be
            absolute-positioned on top of the bar without disturbing
            the fill layout. The track is the accessible meter; the
            tick marks and labels below it are decorative scale.
          */}
          <div className="relative">
            <div
              role="meter"
              aria-label="Heat"
              aria-valuenow={heat}
              aria-valuemin={0}
              aria-valuemax={MAX_HEAT}
              aria-valuetext={`${heat} of ${MAX_HEAT}`}
              className={`relative h-2.5 overflow-hidden rounded-sm ring-1 ring-white/[0.08] ring-inset ${SHEET_TONE.well}`}
              data-testid="heat-bar-track"
            >
              <div
                className={`h-full ${getHeatColorClass(heat)} transition-all`}
                style={{ width: `${heatPercent}%` }}
                data-testid="heat-bar"
              />
              {HEAT_TICK_THRESHOLDS.map((tick) => {
                const left = Math.min((tick.value / MAX_HEAT) * 100, 100);
                return (
                  <span
                    key={tick.value}
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 w-px bg-[#10191f]/80"
                    style={{ left: `${left}%` }}
                    data-testid={`heat-tick-${tick.value}`}
                  />
                );
              })}
            </div>
            {/*
              Threshold label strip — each tick's numeric breakpoint
              and to-hit modifier is rendered inline so the player can
              read the scale without hovering.
            */}
            <div
              aria-hidden="true"
              className={`pointer-events-none relative h-8 text-xs leading-none @min-[17rem]/scale:h-[18px] ${SHEET_TONE.text}`}
              data-testid="heat-threshold-labels"
            >
              {HEAT_TICK_THRESHOLDS.map((tick) => {
                const left = Math.min((tick.value / MAX_HEAT) * 100, 100);
                return (
                  <span
                    key={tick.value}
                    className={`absolute flex -translate-x-1/2 flex-col items-center gap-0.5 whitespace-nowrap @min-[17rem]/scale:flex-row ${SHEET_NUMBER}`}
                    style={{ left: `${left}%`, top: 3 }}
                    data-testid={`heat-tick-label-${tick.value}`}
                    data-threshold={tick.value}
                  >
                    <span className="font-semibold">{tick.value}</span>
                    <span>{tick.modifier}</span>
                  </span>
                );
              })}
            </div>
          </div>
        </div>
        <div className={`shrink-0 text-right leading-none ${SHEET_NUMBER}`}>
          <span
            className={`text-lg font-semibold ${
              effects.length > 0 ? SHEET_TONE.amber : SHEET_TONE.textStrong
            }`}
            data-testid="heat-value"
          >
            {heat}
          </span>
          <span className={`text-xs ${SHEET_TONE.muted}`}>/{MAX_HEAT}</span>
          {toCome > 0 && (
            <div className="mt-1">
              <HeatToCome amount={toCome} className={SHEET_TONE.orange} />
            </div>
          )}
        </div>
      </div>
      <div
        className={`text-xs ${SHEET_TONE.muted}`}
        data-testid="heat-dissipation"
      >
        Dissipation: <span className={SHEET_NUMBER}>{heatSinks}</span> heat/turn
      </div>
      {effects.length > 0 && (
        <div
          className={`mt-0.5 text-xs leading-snug ${SHEET_TONE.coral}`}
          data-testid="heat-effects"
        >
          {effects.join(' • ')}
        </div>
      )}
    </div>
  );
}
