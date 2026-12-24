/**
 * Armor Tab Readouts
 *
 * The armor inspector's Unallocated Armor Points row and its Advanced
 * Allocation Details ledger. Leftover, over-allocated and wasted points are a
 * status, so they take the warning or error colour with its icon, never the
 * amber accent.
 */

import React from 'react';

import { SeverityIcon } from '@/components/customizer/shared/BuildStatusLabel';
import { Disclosure } from '@/components/ui/Disclosure';

import { customizerStyles as cs } from '../styles';

interface ArmorTabReadoutsProps {
  readonly unallocatedPoints: number;
  readonly allocatedPoints: number;
  /** Points the current armor tonnage buys. */
  readonly availablePoints: number;
  readonly maxTotalArmor: number;
  readonly wastedPoints: number;
}

export function ArmorTabReadouts({
  unallocatedPoints,
  allocatedPoints,
  availablePoints,
  maxTotalArmor,
  wastedPoints,
}: ArmorTabReadoutsProps): React.ReactElement {
  return (
    <div className="border-border-theme-subtle border-t pt-2">
      <div className={`${cs.layout.rowBetween} text-sm`}>
        <span className={cs.text.label}>Unallocated Armor Points</span>
        <span
          className={`inline-flex items-center gap-1.5 font-medium tabular-nums ${
            unallocatedPoints < 0
              ? 'text-red-400'
              : unallocatedPoints > 0
                ? 'text-warning'
                : 'text-text-theme-primary'
          }`}
          data-testid="armor-unallocated-points"
        >
          {unallocatedPoints !== 0 && (
            <SeverityIcon kind={unallocatedPoints < 0 ? 'error' : 'warning'} />
          )}
          {unallocatedPoints}
        </span>
      </div>
      {/* Open by default: the ledger fills the inspector beside the
          taller diagram instead of leaving an empty band. */}
      {/* -mx-3 cancels the part's padding, so the title and ledger line up
          with the row above. */}
      <Disclosure
        title="Advanced Allocation Details"
        className="-mx-3 mt-3"
        open
      >
        <div className="border-border-theme-subtle space-y-2 border-l pl-3">
          <div className={`${cs.layout.rowBetween} text-sm`}>
            <span className={cs.text.label}>Allocated Armor Points</span>
            <span className={`${cs.text.value} tabular-nums`}>
              {allocatedPoints}
            </span>
          </div>
          <div className={`${cs.layout.rowBetween} text-sm`}>
            <span className={cs.text.label}>Points from Tonnage</span>
            <span className={`${cs.text.value} tabular-nums`}>
              {availablePoints}
            </span>
          </div>
          <div className={`${cs.layout.rowBetween} text-sm`}>
            <span className={cs.text.label}>Maximum Possible Armor Points</span>
            <span className="text-text-theme-secondary font-medium tabular-nums">
              {maxTotalArmor}
            </span>
          </div>
          {wastedPoints > 0 && (
            <div className={`${cs.layout.rowBetween} text-sm`}>
              <span className={cs.text.label}>Wasted Armor Points</span>
              <span className="text-warning inline-flex items-center gap-1.5 font-medium tabular-nums">
                <SeverityIcon kind="warning" />
                {wastedPoints}
              </span>
            </div>
          )}
        </div>
      </Disclosure>
    </div>
  );
}
