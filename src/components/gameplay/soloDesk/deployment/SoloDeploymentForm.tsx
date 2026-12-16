/**
 * Proposal form for a new solo operation. It collects identifiers and map
 * settings within the shared battle limits; the server decides the rest.
 *
 * @spec openspec/specs/campaign-combat-loop/spec.md
 */
import { useId, useState, type FormEvent, type ReactElement } from 'react';

import type {
  ISoloOperationDesk,
  ISoloRosterUnit,
} from '@/types/campaign/SoloOperations';

import { Button, Input, Select } from '@/components/ui';
import { WIZARD_REPRESENTATIVE_UNITS } from '@/lib/campaign/wizard/representativeUnits';
import { TerrainPreset } from '@/types/encounter';

import { variantSuffix } from '../roster/soloRosterModel';
import {
  defaultSelection,
  forceUnits,
  MATCHED_OPPONENT_LABEL,
  pilotNameFor,
  prepareInput,
  radiusError,
  READINESS_LABEL,
  selectionError,
  SOLO_DEPLOYMENT_DEFAULTS,
  TERRAIN_LABEL,
  turnLimitError,
  type SoloPrepareInput,
} from './soloDeploymentModel';
import { OfferTerms, subPanelClass } from './SoloDeploymentSections';

export interface ISoloDeploymentFormProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onPrepare: (input: SoloPrepareInput) => void;
}

const fieldsetClass = 'space-y-2';
const legendClass = 'text-text-theme-primary mb-2 text-sm font-semibold';
const choiceClass =
  'border-border-theme-subtle hover:border-border-theme flex min-h-[44px] cursor-pointer items-start gap-3 rounded-lg border px-3 py-2 has-[:disabled]:cursor-not-allowed has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-text-theme-primary';
const controlClass = 'accent-accent mt-1 h-4 w-4 shrink-0';

const terrainOptions = Object.values(TerrainPreset).map((value) => ({
  value,
  label: TERRAIN_LABEL[value],
}));
const opponentOptions = [
  { value: '', label: MATCHED_OPPONENT_LABEL },
  ...WIZARD_REPRESENTATIVE_UNITS.map((unit) => ({
    value: unit.unitRef,
    label: unit.unitName,
  })),
];

function UnitChoice({
  unit,
  pilotName,
  checked,
  onToggle,
}: {
  readonly unit: ISoloRosterUnit;
  readonly pilotName: string;
  readonly checked: boolean;
  readonly onToggle: () => void;
}): ReactElement {
  const reasonsId = useId();
  const { unitId, unitName, chassisVariant } = unit.unit;
  const variant = variantSuffix(unitName, chassisVariant);
  return (
    <li>
      <label className={choiceClass}>
        <input
          type="checkbox"
          className={controlClass}
          checked={checked}
          disabled={unit.status === 'blocked'}
          onChange={onToggle}
          aria-describedby={unit.reasons.length ? reasonsId : undefined}
          data-testid={`solo-deploy-unit-${unitId}`}
        />
        <span className="flex flex-wrap gap-x-3 text-sm">
          <span className="text-text-theme-primary font-medium">
            {variant ? `${unitName} ${variant}` : unitName}
          </span>
          <span className="sr-only">, </span>
          <span className="text-text-theme-secondary">{pilotName}</span>
          <span className="sr-only">, </span>
          <span className="text-text-theme-muted">
            {READINESS_LABEL[unit.status]}
          </span>
        </span>
      </label>
      {unit.reasons.length > 0 && (
        <ul id={reasonsId} className="mt-1 ml-10 space-y-0.5 text-xs">
          {unit.reasons.map((reason) => (
            <li
              key={reason.code}
              className={
                reason.severity === 'blocker'
                  ? 'text-red-400'
                  : 'text-text-theme-secondary'
              }
            >
              {`${reason.severity === 'blocker' ? 'Blocker' : 'Note'}: ${reason.message}`}
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export function SoloDeploymentForm({
  desk,
  busy,
  onPrepare,
}: ISoloDeploymentFormProps): ReactElement {
  const headingId = useId();
  const radiusErrorId = useId();
  const turnErrorId = useId();
  const selectionErrorId = useId();
  const firstForce =
    desk.forces.find((force) => force.unitIds.length > 0) ?? desk.forces[0];
  const [offerId, setOfferId] = useState(desk.offers[0]?.id ?? '');
  const [forceId, setForceId] = useState(firstForce?.id ?? '');
  const [rosterUnitIds, setRosterUnitIds] = useState<readonly string[]>(() =>
    defaultSelection(forceUnits(desk, firstForce?.id ?? '')),
  );
  const [terrain, setTerrain] = useState<TerrainPreset>(
    SOLO_DEPLOYMENT_DEFAULTS.terrain,
  );
  const [radius, setRadius] = useState(String(SOLO_DEPLOYMENT_DEFAULTS.radius));
  const [turnLimit, setTurnLimit] = useState(
    String(SOLO_DEPLOYMENT_DEFAULTS.turnLimit),
  );
  const [opponentRef, setOpponentRef] = useState('');

  const offer = desk.offers.find((item) => item.id === offerId);
  const candidates = forceUnits(desk, forceId);
  const radiusMessage = radiusError(radius);
  const turnMessage = turnLimitError(turnLimit);
  const selectionMessage = selectionError(rosterUnitIds.length, radius);
  const input = prepareInput({
    offerId,
    forceId,
    rosterUnitIds,
    terrain,
    radius,
    turnLimit,
    opponentRef,
  });

  if (desk.offers.length === 0)
    return (
      <p className="text-text-theme-secondary mt-3 text-sm">
        No contracts are on offer.
      </p>
    );

  function chooseForce(next: string): void {
    setForceId(next);
    setRosterUnitIds(defaultSelection(forceUnits(desk, next)));
  }

  function toggle(unitId: string): void {
    setRosterUnitIds((current) =>
      current.includes(unitId)
        ? current.filter((id) => id !== unitId)
        : candidates
            .map((unit) => unit.unit.unitId)
            .filter((id) => id === unitId || current.includes(id)),
    );
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (input && !busy) onPrepare(input);
  }

  return (
    <form
      aria-labelledby={headingId}
      onSubmit={submit}
      className="mt-3 space-y-5"
      data-testid="solo-deploy-form"
    >
      <h3
        id={headingId}
        className="text-text-theme-primary text-sm font-semibold"
      >
        Prepare deployment
      </h3>

      <div className="grid gap-4 lg:grid-cols-2">
        <fieldset className={fieldsetClass}>
          <legend className={legendClass}>Contract</legend>
          <ul className="space-y-2">
            {desk.offers.map((item) => (
              <li key={item.id}>
                <label className={choiceClass}>
                  <input
                    type="radio"
                    name="solo-deploy-offer"
                    className={controlClass}
                    value={item.id}
                    checked={item.id === offerId}
                    onChange={() => setOfferId(item.id)}
                  />
                  <span className="text-sm">
                    <span className="text-text-theme-primary block font-medium">
                      {item.name}
                    </span>
                    <span className="text-text-theme-secondary block">
                      {`${item.employer} vs ${item.target}, ${item.system}`}
                    </span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        {offer && <OfferTerms offer={offer} />}
      </div>

      <div className={subPanelClass}>
        <Select
          label="Force"
          value={forceId}
          onChange={(event) => chooseForce(event.target.value)}
          options={desk.forces.map((force) => ({
            value: force.id,
            label: force.name,
          }))}
          placeholder={desk.forces.length ? undefined : 'No forces'}
        />
        <fieldset
          className={`${fieldsetClass} mt-4`}
          aria-describedby={selectionMessage ? selectionErrorId : undefined}
        >
          <legend className={legendClass}>Units to deploy</legend>
          {candidates.length === 0 ? (
            <p className="text-text-theme-secondary text-sm">
              This force has no units.
            </p>
          ) : (
            <ul className="space-y-2">
              {candidates.map((unit) => (
                <UnitChoice
                  key={unit.unit.unitId}
                  unit={unit}
                  pilotName={pilotNameFor(desk, unit.unit.pilotId)}
                  checked={rosterUnitIds.includes(unit.unit.unitId)}
                  onToggle={() => toggle(unit.unit.unitId)}
                />
              ))}
            </ul>
          )}
          {rosterUnitIds.length === 0 && (
            <p className="text-text-theme-secondary text-sm">
              Choose at least one ready unit.
            </p>
          )}
          {selectionMessage && (
            <p id={selectionErrorId} className="text-sm text-red-400">
              {selectionMessage}
            </p>
          )}
        </fieldset>
      </div>

      <div className={`${subPanelClass} grid gap-4 sm:grid-cols-2`}>
        <Select
          label="Terrain"
          value={terrain}
          onChange={(event) => setTerrain(event.target.value as TerrainPreset)}
          options={terrainOptions}
        />
        <Select
          label="Opponent"
          value={opponentRef}
          onChange={(event) => setOpponentRef(event.target.value)}
          options={opponentOptions}
        />
        <div>
          <Input
            label="Map radius (hexes)"
            type="number"
            inputMode="numeric"
            min={1}
            max={50}
            step={1}
            value={radius}
            onChange={(event) => setRadius(event.target.value)}
            aria-invalid={radiusMessage ? true : undefined}
            aria-describedby={radiusMessage ? radiusErrorId : undefined}
          />
          {radiusMessage && (
            <p id={radiusErrorId} className="mt-1 text-sm text-red-400">
              {radiusMessage}
            </p>
          )}
        </div>
        <div>
          <Input
            label="Turn limit"
            type="number"
            inputMode="numeric"
            min={1}
            max={200}
            step={1}
            value={turnLimit}
            onChange={(event) => setTurnLimit(event.target.value)}
            aria-invalid={turnMessage ? true : undefined}
            aria-describedby={turnMessage ? turnErrorId : undefined}
          />
          {turnMessage && (
            <p id={turnErrorId} className="mt-1 text-sm text-red-400">
              {turnMessage}
            </p>
          )}
        </div>
      </div>

      <Button
        type="submit"
        variant="primary"
        disabled={busy || !input}
        isLoading={busy}
        data-testid="solo-deploy-prepare"
      >
        Review deployment
      </Button>
    </form>
  );
}
