/**
 * Proposal form for a new solo operation. It collects identifiers and map
 * settings within the shared battle limits; the server decides the rest.
 */
import {
  useId,
  useMemo,
  useState,
  type FormEvent,
  type ReactElement,
} from 'react';

import type { ISoloOperationDesk } from '@/types/campaign/SoloOperations';

import { BattleConditionsControls } from '@/components/gameplay/BattleConditionsControls';
import { Badge, Button, Input, Select } from '@/components/ui';
import { Disclosure } from '@/components/ui/Disclosure';
import { planetWords } from '@/lib/campaign/contracts/contractPlanet';
import { harmfulAir } from '@/lib/campaign/readiness/airReadiness';
import { useAirRefusals } from '@/lib/campaign/readiness/useAirRefusals';
import { WIZARD_REPRESENTATIVE_UNITS } from '@/lib/campaign/wizard/representativeUnits';
import { CUSTOM_OBJECTIVE_MAX_LENGTH, TerrainPreset } from '@/types/encounter';
import {
  MINEFIELD_HELP,
  MINEFIELD_OPTIONS,
} from '@/utils/gameplay/minefields/minefieldSetting';

import {
  conditionsTitle,
  CUSTOM_OBJECTIVE,
  defaultSelection,
  forceUnits,
  lacksObjective,
  MATCHED_OPPONENT_LABEL,
  OBJECTIVE_OPTIONS,
  objectiveSummary,
  pilotNameFor,
  prepareInput,
  radiusError,
  selectionError,
  SOLO_DEPLOYMENT_DEFAULTS,
  TERRAIN_LABEL,
  turnLimitError,
  unusualPlanet,
  withAirRefusals,
  ORDINARY_PLANET,
  type ISoloDeploymentDraft,
  type SoloPrepareInput,
} from './soloDeploymentModel';
import { OfferTerms } from './SoloDeploymentSections';
import { UnitChoice } from './UnitChoice';

export interface ISoloDeploymentFormProps {
  readonly desk: ISoloOperationDesk;
  readonly busy: boolean;
  readonly onPrepare: (input: SoloPrepareInput) => void;
}

const fieldsetClass = 'space-y-2';
const legendClass = 'text-text-theme-primary mb-2 text-sm font-semibold';
const choiceClass =
  'border-edge-press hover:border-border-theme-strong flex min-h-[44px] cursor-pointer items-start gap-3 rounded-control border px-3 py-2 has-[:disabled]:cursor-not-allowed has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-text-theme-primary';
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

export function SoloDeploymentForm({
  desk,
  busy,
  onPrepare,
}: ISoloDeploymentFormProps): ReactElement {
  const selectionErrorId = useId();
  const noUnitsId = useId();
  const blockerId = useId();
  const firstForce =
    desk.forces.find((force) => force.unitIds.length > 0) ?? desk.forces[0];
  const [offerId, setOfferId] = useState(desk.offers[0]?.id ?? '');
  const [forceId, setForceId] = useState(firstForce?.id ?? '');
  // Until the player picks, the first unit that can go there.
  const [pickedUnitIds, setPickedUnitIds] = useState<readonly string[]>();
  const [terrain, setTerrain] = useState<TerrainPreset>(
    SOLO_DEPLOYMENT_DEFAULTS.terrain,
  );
  const [radius, setRadius] = useState(String(SOLO_DEPLOYMENT_DEFAULTS.radius));
  const [turnLimit, setTurnLimit] = useState(
    String(SOLO_DEPLOYMENT_DEFAULTS.turnLimit),
  );
  const [opponentRef, setOpponentRef] = useState('');
  const [minefields, setMinefields] = useState('');
  const [objective, setObjective] = useState('');
  const [customObjective, setCustomObjective] = useState('');
  const [ownConditions, setOwnConditions] = useState<
    NonNullable<ISoloDeploymentDraft['conditions']>
  >({});

  const offer = desk.offers.find((item) => item.id === offerId);
  const planet = offer?.planet;
  const conditions = { ...ownConditions, ...unusualPlanet(planet) };
  const rosterUnits = useMemo(
    () => desk.units.map(({ unit }) => unit),
    [desk.units],
  );
  const airRefusals = useAirRefusals(rosterUnits, harmfulAir(planet));
  const candidates = withAirRefusals(forceUnits(desk, forceId), airRefusals);
  const chosenUnitIds = pickedUnitIds ?? defaultSelection(candidates);
  const rosterUnitIds = chosenUnitIds.filter((id) => !airRefusals?.has(id));
  const radiusMessage = radiusError(radius);
  const turnMessage = turnLimitError(turnLimit);
  const selectionMessage = selectionError(rosterUnitIds.length, radius);
  const draft = prepareInput({
    offerId,
    forceId,
    rosterUnitIds,
    terrain,
    radius,
    turnLimit,
    opponentRef,
    minefields,
    objective,
    customObjective,
    conditions,
  });
  const input = airRefusals ? draft : undefined;

  // Why the proposal cannot be reviewed. The unit messages are already on the
  // page; only a cause named nowhere near the button gets its own line.
  const blocker =
    !offerId || !forceId
      ? 'Choose a contract and a force.'
      : radiusMessage || turnMessage
        ? `Correct the ${radiusMessage ? 'map radius' : 'turn limit'} above.`
        : lacksObjective({ objective, customObjective })
          ? 'Describe the custom objective above.'
          : airRefusals
            ? undefined
            : 'Checking who can fight in the air there.';
  const reasonId = blocker
    ? blockerId
    : selectionMessage
      ? selectionErrorId
      : rosterUnitIds.length === 0
        ? noUnitsId
        : undefined;

  if (desk.offers.length === 0)
    return (
      <p className="text-text-theme-secondary text-sm">
        No contracts are on offer.
      </p>
    );

  function chooseForce(next: string): void {
    setForceId(next);
    setPickedUnitIds(undefined);
  }

  function toggle(unitId: string): void {
    setPickedUnitIds(
      chosenUnitIds.includes(unitId)
        ? chosenUnitIds.filter((id) => id !== unitId)
        : candidates
            .map((unit) => unit.unit.unitId)
            .filter((id) => id === unitId || chosenUnitIds.includes(id)),
    );
  }

  function submit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (input && !busy) onPrepare(input);
  }

  return (
    <form
      aria-label="Prepare Deployment"
      onSubmit={submit}
      className="space-y-4"
      data-testid="solo-deploy-form"
    >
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
                    <span className="text-text-theme-primary flex flex-wrap items-center gap-x-2 font-normal">
                      {item.name}
                      {item.followUp && (
                        <Badge variant="cyan" size="sm">
                          Follow-Up
                        </Badge>
                      )}
                    </span>
                    <span className="text-text-theme-secondary block">
                      {`${item.employer} vs ${item.target}, ${item.system}`}
                    </span>
                    {item.planet && (
                      <span className="text-text-theme-secondary block">
                        {planetWords(item.planet, item.airAssumed)}
                      </span>
                    )}
                  </span>
                </label>
              </li>
            ))}
          </ul>
        </fieldset>
        {offer && (
          <OfferTerms
            // Fighters help only the enemy the server matches.
            offer={opponentRef ? { ...offer, airSupport: false } : offer}
            chosen
          />
        )}
      </div>

      <div>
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
          <legend className={legendClass}>Units to Deploy</legend>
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
            <p id={noUnitsId} className="text-text-theme-secondary text-sm">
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

      <Select
        label="Objective"
        description={objectiveSummary(objective)}
        value={objective}
        onChange={(event) => setObjective(event.target.value)}
        options={OBJECTIVE_OPTIONS}
      />
      {objective === CUSTOM_OBJECTIVE && (
        <Input
          label="Objective Description"
          required
          maxLength={CUSTOM_OBJECTIVE_MAX_LENGTH}
          value={customObjective}
          onChange={(event) => setCustomObjective(event.target.value)}
        />
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <Select
          label="Terrain"
          value={terrain}
          onChange={(event) => setTerrain(event.target.value as TerrainPreset)}
          options={terrainOptions}
        />
        <Select
          label="Minefields"
          description={MINEFIELD_HELP}
          value={minefields}
          onChange={(event) => setMinefields(event.target.value)}
          options={[...MINEFIELD_OPTIONS]}
        />
        <Select
          label="Opponent"
          value={opponentRef}
          onChange={(event) => setOpponentRef(event.target.value)}
          options={opponentOptions}
        />
        <Input
          label="Map Radius (Hexes)"
          type="number"
          inputMode="numeric"
          min={1}
          max={50}
          step={1}
          value={radius}
          onChange={(event) => setRadius(event.target.value)}
          error={radiusMessage ?? undefined}
        />
        <Input
          label="Turn Limit"
          type="number"
          inputMode="numeric"
          min={1}
          max={200}
          step={1}
          value={turnLimit}
          onChange={(event) => setTurnLimit(event.target.value)}
          error={turnMessage ?? undefined}
        />
      </div>

      <Disclosure title={conditionsTitle(conditions)}>
        <BattleConditionsControls
          conditions={conditions}
          planet={planetWords(planet ?? ORDINARY_PLANET)}
          onChange={({
            gravity: _gravity,
            atmosphere: _atmosphere,
            taint: _taint,
            taintKind: _taintKind,
            temperature: _temperature,
            ...own
          }) => setOwnConditions(own)}
        />
      </Disclosure>

      <div className="flex flex-wrap items-center gap-3">
        <Button
          type="submit"
          variant="primary"
          disabled={busy || !input}
          isLoading={busy}
          aria-describedby={input ? undefined : reasonId}
          data-testid="solo-deploy-prepare"
        >
          Review Deployment
        </Button>
        {blocker && (
          <p id={blockerId} className="text-text-theme-secondary text-sm">
            {blocker}
          </p>
        )}
      </div>
    </form>
  );
}
