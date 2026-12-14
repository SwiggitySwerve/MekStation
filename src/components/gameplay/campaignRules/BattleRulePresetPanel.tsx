import { useEffect, useId, useRef, useState, type ReactElement } from 'react';

import type { HouseRulesDraft } from '@/types/gameplay/HouseRules';

import {
  BATTLE_RULE_PRESET_NAME_MAX_LENGTH,
  deleteBattleRulePreset,
  readBattleRulePresets,
  saveBattleRulePreset,
  type IBattleRulePreset,
  type IBattleRulePresetCollection,
} from '@/lib/campaign/battleRulePresets';

import { ConfirmStrip, actionButtonClass, fieldClass } from './ConfirmStrip';
import { draftOf, reviewDraft, ruleDefinition, ruleKeys } from './ruleDisplay';
import { ValueChange } from './ValueChange';

export interface IBattleRulePresetPanelProps {
  readonly value: HouseRulesDraft;
  readonly draftValid: boolean;
  readonly disabled: boolean;
  readonly onApply: (next: HouseRulesDraft) => void;
  readonly announce: (message: string) => void;
}

type Pending =
  | { readonly kind: 'apply'; readonly preset: IBattleRulePreset }
  | { readonly kind: 'delete'; readonly preset: IBattleRulePreset };

const EMPTY: IBattleRulePresetCollection = {
  presets: [],
  invalidCount: 0,
  writable: false,
};

function presetDiff(value: HouseRulesDraft, preset: IBattleRulePreset) {
  const current = reviewDraft(value);
  const next = reviewDraft(preset);
  if (!next.ok) return undefined;
  const after = next.review.recorded.values;
  const before = current.ok ? current.review.recorded.values : undefined;
  return ruleKeys
    .filter((key) => !before || before[key] !== after[key])
    .map((key) => ({
      key,
      label: ruleDefinition(key).label,
      from: before?.[key],
      to: after[key],
    }));
}

export function BattleRulePresetPanel({
  value,
  draftValid,
  disabled,
  onApply,
  announce,
}: IBattleRulePresetPanelProps): ReactElement {
  const id = useId();
  const [collection, setCollection] = useState(EMPTY);
  const [name, setName] = useState('');
  const [nameError, setNameError] = useState<string>();
  const [selectedName, setSelectedName] = useState<string>();
  const [pending, setPending] = useState<Pending>();
  const nameRef = useRef<HTMLInputElement>(null);
  const selectRef = useRef<HTMLSelectElement>(null);
  const applyRef = useRef<HTMLButtonElement>(null);
  const deleteRef = useRef<HTMLButtonElement>(null);

  // Read after mount: local storage does not exist during server rendering.
  useEffect(() => setCollection(readBattleRulePresets()), []);

  const { presets, writable } = collection;
  const selected =
    presets.find((preset) => preset.name === selectedName) ?? presets[0];

  const save = () => {
    const result = saveBattleRulePreset(name, value);
    if (!result.ok) {
      setNameError(result.error);
      nameRef.current?.focus();
      return;
    }
    const saved = result.collection.presets.at(-1)?.name ?? name.trim();
    setCollection(result.collection);
    setSelectedName(saved);
    setName('');
    setNameError(undefined);
    announce(`Saved preset “${saved}” on this device.`);
  };

  const closePending = (focus: HTMLElement | null) => {
    setPending(undefined);
    focus?.focus();
  };

  const confirmApply = (preset: IBattleRulePreset) => {
    onApply(draftOf(preset));
    closePending(applyRef.current);
    announce(
      `Applied “${preset.name}” to the draft. Save the campaign to publish it.`,
    );
  };

  const confirmDelete = (preset: IBattleRulePreset) => {
    const result = deleteBattleRulePreset(preset.name);
    if (!result.ok) {
      setCollection(readBattleRulePresets());
      closePending(deleteRef.current);
      announce(result.error);
      return;
    }
    setCollection(result.collection);
    setSelectedName(undefined);
    setPending(undefined);
    // The select unmounts with the last preset; the name field always stays.
    (result.collection.presets.length > 0
      ? selectRef
      : nameRef
    ).current?.focus();
    announce(`Deleted preset “${preset.name}”.`);
  };

  const problems = [
    collection.error,
    collection.invalidCount > 0
      ? `${collection.invalidCount} saved ${collection.invalidCount === 1 ? 'preset' : 'presets'} could not be read and ${collection.invalidCount === 1 ? 'was' : 'were'} left unchanged.`
      : undefined,
  ].filter(Boolean);
  const diff =
    pending?.kind === 'apply' ? presetDiff(value, pending.preset) : undefined;

  return (
    <div
      role="group"
      aria-labelledby={`${id}-heading`}
      className="border-border-theme-subtle mt-4 border-t pt-4"
    >
      <h4
        id={`${id}-heading`}
        className="text-text-theme-primary text-sm font-semibold"
      >
        Presets
      </h4>
      <p className="text-text-theme-muted text-xs">
        Saved on this device only. Applying one changes this draft; campaigns
        that used it are not affected by later edits.
      </p>
      {problems.length > 0 && (
        <div role="alert" className="mt-2 space-y-1 text-sm text-red-400">
          {problems.map((problem) => (
            <p key={problem}>{problem}</p>
          ))}
        </div>
      )}

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
        <div className="min-w-0 flex-1">
          <label
            htmlFor={`${id}-name`}
            className="text-text-theme-muted mb-1 block text-xs"
          >
            Preset name
          </label>
          <input
            ref={nameRef}
            id={`${id}-name`}
            type="text"
            value={name}
            maxLength={BATTLE_RULE_PRESET_NAME_MAX_LENGTH}
            disabled={disabled || !writable}
            aria-invalid={nameError ? true : undefined}
            aria-describedby={nameError ? `${id}-name-error` : undefined}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(undefined);
            }}
            onKeyDown={(event) => {
              // Keep Enter from submitting the campaign form around this editor.
              if (event.key !== 'Enter') return;
              event.preventDefault();
              if (!disabled && writable && draftValid) save();
            }}
            className={fieldClass}
          />
        </div>
        <button
          type="button"
          disabled={disabled || !writable || !draftValid}
          onClick={save}
          className={actionButtonClass}
        >
          Save as preset
        </button>
      </div>
      {nameError && (
        <p
          id={`${id}-name-error`}
          role="alert"
          className="mt-1 text-xs text-red-400"
        >
          {nameError}
        </p>
      )}

      {presets.length === 0 ? (
        <p className="text-text-theme-muted mt-3 text-sm">
          No saved presets yet.
        </p>
      ) : (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-end">
          <div className="min-w-0 flex-1">
            <label
              htmlFor={`${id}-select`}
              className="text-text-theme-muted mb-1 block text-xs"
            >
              Saved presets
            </label>
            <select
              ref={selectRef}
              id={`${id}-select`}
              value={selected?.name}
              disabled={disabled}
              onChange={(event) => {
                setSelectedName(event.target.value);
                setPending(undefined);
              }}
              className={fieldClass}
            >
              {presets.map((preset) => (
                <option key={preset.name} value={preset.name}>
                  {preset.name}
                </option>
              ))}
            </select>
          </div>
          <div className="flex gap-2">
            <button
              ref={applyRef}
              type="button"
              disabled={disabled || !selected}
              onClick={() =>
                selected && setPending({ kind: 'apply', preset: selected })
              }
              className={actionButtonClass}
            >
              Apply preset
            </button>
            <button
              ref={deleteRef}
              type="button"
              disabled={disabled || !selected || !writable}
              onClick={() =>
                selected && setPending({ kind: 'delete', preset: selected })
              }
              className={actionButtonClass}
            >
              Delete preset
            </button>
          </div>
        </div>
      )}

      {pending?.kind === 'apply' && (
        <ConfirmStrip
          title={`Apply “${pending.preset.name}”?`}
          confirmLabel="Apply to draft"
          disabled={disabled}
          onConfirm={() => confirmApply(pending.preset)}
          onCancel={() => closePending(applyRef.current)}
        >
          <p>Applying replaces every choice in this draft.</p>
          {diff && diff.length === 0 ? (
            <p>It matches the current draft.</p>
          ) : (
            <ul aria-label="Differences" className="mt-1 space-y-1">
              {diff?.map((change) => (
                <li key={change.key}>
                  {change.label}:{' '}
                  <ValueChange from={change.from} to={change.to} />
                </li>
              ))}
            </ul>
          )}
        </ConfirmStrip>
      )}
      {pending?.kind === 'delete' && (
        <ConfirmStrip
          title={`Delete “${pending.preset.name}”?`}
          confirmLabel="Delete"
          danger
          disabled={disabled}
          onConfirm={() => confirmDelete(pending.preset)}
          onCancel={() => closePending(deleteRef.current)}
        >
          <p>
            It is removed from this device. Campaigns that used it keep their
            rules.
          </p>
        </ConfirmStrip>
      )}
    </div>
  );
}
