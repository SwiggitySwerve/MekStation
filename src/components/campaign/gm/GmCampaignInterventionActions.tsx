import React, { useId, useState } from 'react';

import type { Transaction } from '@/types/campaign/Transaction';
import type { IStarSystem } from '@/types/starmap/StarSystem';

import { StarSystemSearch } from '@/components/campaign/StarSystemSearch';
import { Button, Input, Notice, Select } from '@/components/ui';
import { formatCampaignDate } from '@/lib/campaign/campaignCalendar';
import { plural } from '@/utils/formatting/plural';

import type {
  GmRecordFixType,
  GmUnitCondition,
  IGmFixTarget,
} from './GmCampaignBaseFixCommands';

import {
  entryEffectCents,
  formatCents,
  formatSignedCents,
} from './GmCampaignInterventionControlPlane.helpers';
import {
  conditionOf,
  type ConditionDraft,
  GmUnitConditionFields,
} from './GmUnitConditionFields';

type CorrectionType = 'funds' | 'time' | GmRecordFixType;

/** A correction the GM asked to preview, with its inputs already checked. */
export type GmCorrectionRequest =
  | {
      readonly type: 'funds';
      readonly entry: Transaction;
      /** Signed change to the balance. */
      readonly amountCents: number;
      readonly reason: string;
    }
  | {
      readonly type: 'time';
      readonly days: number;
      /** Where the company travels to meanwhile. */
      readonly destinationSystemId?: string;
      readonly reason: string;
    }
  | {
      readonly type: 'unit-condition';
      readonly target: IGmFixTarget;
      readonly condition: GmUnitCondition;
      readonly reason: string;
    }
  | {
      readonly type: 'repair' | 'salvage';
      /** The repair ticket or salvage battle the GM picked. */
      readonly target: IGmFixTarget;
      readonly reason: string;
    };

// Player-facing copy for each correction the GM can generate. No internal family
// tokens (e.g. `funds-transaction`, `time-advance`) leak into these labels.
const CORRECTION_OPTIONS: ReadonlyArray<{
  readonly value: CorrectionType;
  readonly label: string;
}> = [
  { value: 'funds', label: 'Funds Entry Reversal' },
  { value: 'repair', label: 'Repair Completion Fix' },
  { value: 'salvage', label: 'Salvage Allocation Fix' },
  { value: 'unit-condition', label: 'Unit Condition Fix' },
  { value: 'time', label: 'Campaign Time Advance' },
];

/** What approving each record fix does. */
const FIX_EFFECTS: Readonly<
  Record<GmRecordFixType, { readonly field: string; readonly effect: string }>
> = {
  repair: {
    field: 'Repair To Complete',
    effect: 'Finishes the repair now and restores what it covers.',
  },
  salvage: {
    field: 'Salvage To Close',
    effect: 'Marks this salvage as handled. Nothing is added to your stores.',
  },
  'unit-condition': {
    field: 'Unit To Correct',
    effect:
      'Structure at 0 destroys the location with its armor and equipment. Destroyed equipment and critical hits cannot be set here.',
  },
};

/**
 * The page works out a jump day by day, so a very long one would freeze it.
 */
const MAX_DAYS = 365;

interface GmCampaignInterventionActionsProps {
  /** The star systems a jump can travel to; none until the map is there. */
  readonly systems: readonly IStarSystem[];
  /** Days the trip to a system takes; undefined when there is no way. */
  readonly tripDaysTo: (systemId: string) => number | undefined;
  /** The campaign's finance entries, oldest first. */
  readonly transactions: readonly Transaction[];
  readonly fixTargets: Readonly<
    Record<GmRecordFixType, readonly IGmFixTarget[]>
  >;
  /** False while an approval is in flight: no new preview until it answers. */
  readonly canGenerate: boolean;
  readonly canApprove: boolean;
  readonly onPreview: (request: GmCorrectionRequest) => void;
  /** Called on every edit, so a preview of older inputs is dropped. */
  readonly onInputsChanged: () => void;
  /** Answers whether the correction was applied. */
  readonly onApprove: () => Promise<boolean>;
}

export function GmCampaignInterventionActions({
  systems,
  tripDaysTo,
  transactions,
  fixTargets,
  canGenerate,
  canApprove,
  onPreview,
  onInputsChanged,
  onApprove,
}: GmCampaignInterventionActionsProps): React.ReactElement {
  const entries = transactions
    .filter((entry) => entryEffectCents(entry) !== 0)
    .reverse();
  const [chosenType, setCorrectionType] = useState<CorrectionType | null>(null);
  const isOffered = (type: CorrectionType): boolean =>
    type === 'time' ||
    (type === 'funds' ? entries : fixTargets[type]).length > 0;
  // Approving a fix can use up its last record; the form then falls back.
  const correctionType =
    chosenType && isOffered(chosenType)
      ? chosenType
      : isOffered('funds')
        ? 'funds'
        : 'time';
  const [entryId, setEntryId] = useState('');
  const entry = entries.find((each) => each.id === entryId) ?? entries[0];
  const fixType =
    correctionType === 'funds' || correctionType === 'time'
      ? null
      : correctionType;
  const [targetId, setTargetId] = useState('');
  const targets = fixType ? fixTargets[fixType] : [];
  const target = targets.find((each) => each.id === targetId) ?? targets[0];
  // Null until the GM types: the field then shows the entry's full amount.
  const [amountText, setAmountText] = useState<string | null>(null);
  const amount =
    amountText ??
    (entry ? String(Math.abs(entryEffectCents(entry)) / 100) : '');
  const [daysText, setDaysText] = useState('1');
  const [destinationId, setDestinationId] = useState('');
  const destination = systems.find(({ id }) => id === destinationId);
  const tripDays = destination && tripDaysTo(destination.id);
  const [draft, setDraft] = useState<ConditionDraft>({});
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const reasonId = useId();
  // Why Approve is off: said beside the buttons.
  const approveRefusal = canApprove
    ? null
    : !canGenerate
      ? 'Applying the approved correction...'
      : 'Preview a correction to approve it.';

  const edit = (apply: () => void): void => {
    apply();
    setError(null);
    onInputsChanged();
  };

  // What was typed is in the record once applied; it must not be asked again.
  const handleApprove = async (): Promise<void> => {
    if (await onApprove()) setDraft({});
  };

  // Check the inputs and hand one request to the preview, or say what is wrong.
  const handleGenerateCorrection = (): void => {
    const why = reason.trim();
    const cents = Math.round(Number(amount) * 100);
    const days = Number(daysText);
    if (
      correctionType === 'funds' &&
      !(Number.isSafeInteger(cents) && cents > 0)
    ) {
      setError('Enter an amount greater than zero.');
    } else if (
      correctionType === 'time' &&
      !(Number.isInteger(days) && days >= 1 && days <= MAX_DAYS)
    ) {
      setError(`Enter a whole number of days from 1 to ${MAX_DAYS}.`);
    } else if (
      correctionType === 'time' &&
      destination &&
      !(tripDays && days >= tripDays)
    ) {
      setError(
        !tripDays
          ? `No JumpShip can reach ${destination.name}.`
          : tripDays > MAX_DAYS
            ? `The trip to ${destination.name} takes ${plural(tripDays, 'day')}, more than one time jump can hold.`
            : `The trip to ${destination.name} takes ${plural(tripDays, 'day')}. Enter at least that many.`,
      );
    } else if (!why) {
      setError('Write a reason for this correction.');
    } else if (correctionType === 'funds') {
      if (!entry) return;
      onPreview({
        type: 'funds',
        entry,
        amountCents: -Math.sign(entryEffectCents(entry)) * cents,
        reason: why,
      });
    } else if (correctionType === 'time') {
      onPreview({
        type: 'time',
        days,
        destinationSystemId: destination?.id,
        reason: why,
      });
    } else if (correctionType === 'unit-condition') {
      if (!target?.condition) return;
      onPreview({
        type: correctionType,
        target,
        condition: conditionOf(draft, target.condition),
        reason: why,
      });
    } else if (target) {
      onPreview({ type: correctionType, target, reason: why });
    }
  };

  return (
    <div className="flex flex-wrap items-end gap-3">
      {entries.length === 0 ? (
        <p
          className="text-text-theme-secondary w-full text-sm"
          data-testid="gm-ledger-no-entries"
        >
          This campaign has no transactions, so there is no funds entry to
          reverse.
        </p>
      ) : null}
      <div className="min-w-[16rem] flex-1">
        <Select
          label="Correction Type"
          options={CORRECTION_OPTIONS.filter((option) =>
            isOffered(option.value),
          )}
          value={correctionType}
          onChange={(event) =>
            edit(() => setCorrectionType(event.target.value as CorrectionType))
          }
          data-testid="gm-ledger-correction-type"
        />
      </div>
      {correctionType === 'funds' && entry ? (
        <>
          <div className="min-w-[16rem] flex-1">
            <Select
              label="Entry To Reverse"
              options={entries.map((each) => ({
                value: each.id,
                label: `${formatCampaignDate(each.date)} ${each.description} (${formatSignedCents(entryEffectCents(each))})`,
              }))}
              value={entry.id}
              onChange={(event) =>
                edit(() => {
                  setEntryId(event.target.value);
                  setAmountText(null);
                })
              }
              data-testid="gm-ledger-entry"
            />
          </div>
          <div className="w-40">
            <Input
              label="Amount (C-bills)"
              inputMode="decimal"
              value={amount}
              onChange={(event) =>
                edit(() => setAmountText(event.target.value))
              }
              data-testid="gm-ledger-amount"
            />
          </div>
          <p
            className={`w-full text-sm ${entryEffectCents(entry) < 0 ? 'text-emerald-300' : 'text-red-300'}`}
          >
            {entryEffectCents(entry) < 0
              ? `Refunds a charge of ${formatCents(Math.abs(entryEffectCents(entry)))}.`
              : `Takes back an income of ${formatCents(entryEffectCents(entry))}.`}
          </p>
        </>
      ) : null}
      {fixType && target ? (
        <>
          <div className="min-w-[16rem] flex-1">
            <Select
              label={FIX_EFFECTS[fixType].field}
              options={targets.map(({ id, label, note }) => ({
                value: id,
                label: note ? `${label} (${note})` : label,
              }))}
              value={target.id}
              onChange={(event) =>
                edit(() => {
                  setTargetId(event.target.value);
                  setDraft({});
                })
              }
              data-testid="gm-ledger-target"
            />
          </div>
          <p className="text-text-theme-secondary w-full text-sm">
            {FIX_EFFECTS[fixType].effect}
          </p>
          {target.condition ? (
            <GmUnitConditionFields
              condition={target.condition}
              draft={draft}
              onChange={(next) => edit(() => setDraft(next))}
            />
          ) : null}
        </>
      ) : null}
      {correctionType === 'time' ? (
        <>
          <div className="min-w-[16rem] flex-1">
            <StarSystemSearch
              label="Travel To"
              systems={systems}
              selected={destination}
              onSelect={(id) =>
                edit(() => {
                  setDestinationId(id);
                  const needed = tripDaysTo(id);
                  if (needed && !(Number(daysText) >= needed)) {
                    setDaysText(String(needed));
                  }
                })
              }
            />
            {destination ? (
              <Button
                variant="ghost"
                onClick={() => edit(() => setDestinationId(''))}
                data-testid="gm-ledger-stay"
              >
                Stay Here
              </Button>
            ) : null}
          </div>
          <div className="w-40">
            <Input
              label="Days To Advance"
              inputMode="numeric"
              value={daysText}
              onChange={(event) => edit(() => setDaysText(event.target.value))}
              data-testid="gm-ledger-days"
            />
          </div>
          <p className="text-text-theme-secondary w-full text-sm">
            Plays the days as Advance Day does, without stopping for battles or
            deadlines. A journey also pays the travel fee.
          </p>
        </>
      ) : null}
      <div className="w-full">
        <Input
          label="Reason (GM Only)"
          value={reason}
          onChange={(event) => edit(() => setReason(event.target.value))}
          data-testid="gm-ledger-reason"
        />
      </div>
      <Notice className="w-full" data-testid="gm-ledger-input-error">
        {error}
      </Notice>
      {approveRefusal && (
        <p
          id={reasonId}
          className="text-text-theme-secondary w-full text-right text-sm"
        >
          {approveRefusal}
        </p>
      )}
      <div className="flex w-full flex-wrap justify-end gap-2">
        {/* One primary per state: preview first, then the resolution. */}
        <Button
          type="button"
          variant={canApprove ? 'secondary' : 'primary'}
          onClick={handleGenerateCorrection}
          disabled={!canGenerate}
          aria-describedby={canGenerate ? undefined : reasonId}
          data-testid="gm-ledger-preview-btn"
        >
          Preview Correction
        </Button>
        <Button
          type="button"
          variant={canApprove ? 'primary' : 'secondary'}
          onClick={handleApprove}
          disabled={!canApprove}
          aria-describedby={canApprove ? undefined : reasonId}
          data-testid="gm-ledger-approve-btn"
        >
          Approve Correction
        </Button>
      </div>
    </div>
  );
}
