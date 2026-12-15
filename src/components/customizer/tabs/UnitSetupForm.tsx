/** @spec openspec/specs/multi-unit-tabs/spec.md */
import React, { useRef, useState } from 'react';

import {
  DEFAULT_UNIT_TEMPLATE,
  MECH_DESIGN_YEAR,
  type IMechTemplate,
} from '@/stores/unitTemplates';
import { TechBase } from '@/types/enums/TechBase';
import { UnitType } from '@/types/unit/BattleMechInterfaces';
import {
  InfantryMotive,
  PLATOON_DEFAULTS,
} from '@/types/unit/InfantryInterfaces';
import { BattleArmorWeightClass } from '@/types/unit/PersonnelInterfaces';
import { calculateMaxThrust } from '@/utils/construction/aerospace/thrustCalculations';
import { computeFlankMP } from '@/utils/construction/vehicle/engine';

import { MechStarterFields } from './MechStarterFields';
import { MechStarterSummary } from './MechStarterSummary';
import {
  AEROSPACE_TEMPLATES,
  INFANTRY_MOTIVES,
  PROTOMECH_TEMPLATES,
  UNIT_TYPES,
  VEHICLE_TEMPLATES,
  type CreateUnit,
  type UnitSetup,
  type SupportedUnitType,
} from './NewTabModal.constants';
import { StarterChoices } from './StarterChoices';

const techBases = [TechBase.INNER_SPHERE, TechBase.CLAN].map((value) => ({
  value,
  name: value,
}));
const vehicleOptions = VEHICLE_TEMPLATES.map((value) => ({
  value,
  name: value.name,
  detail: `${value.tonnage} t · ${value.cruiseMP}/${computeFlankMP(value.cruiseMP)} MP`,
}));
const fighterOptions = AEROSPACE_TEMPLATES.map((value) => ({
  value,
  name: value.name,
  detail: `${value.tonnage} t · Thrust ${value.safeThrust}/${calculateMaxThrust(value.safeThrust)}`,
}));
const protoOptions = PROTOMECH_TEMPLATES.map((value) => ({
  value,
  name: value.name,
  detail: `${value.tonnage} t`,
}));
const suitOptions = Object.values(BattleArmorWeightClass).map((value) => ({
  value,
  name: value,
}));

interface IUnitSetupProps {
  onCreateUnit: CreateUnit;
  onClose?: () => void;
  disabled?: boolean;
}

export function UnitSetupForm({
  onCreateUnit,
  onClose,
  disabled,
}: IUnitSetupProps): React.ReactElement {
  const [type, setType] = useState<SupportedUnitType>(UnitType.BATTLEMECH);
  const [techBase, setTechBase] = useState<TechBase>(
    DEFAULT_UNIT_TEMPLATE.techBase,
  );
  const [mech, setMech] = useState<IMechTemplate>(DEFAULT_UNIT_TEMPLATE);
  const [year, setYear] = useState(String(MECH_DESIGN_YEAR.initial));
  const [vehicle, setVehicle] = useState<(typeof VEHICLE_TEMPLATES)[number]>(
    VEHICLE_TEMPLATES[1],
  );
  const [fighter, setFighter] = useState<(typeof AEROSPACE_TEMPLATES)[number]>(
    AEROSPACE_TEMPLATES[1],
  );
  const [proto, setProto] = useState<(typeof PROTOMECH_TEMPLATES)[number]>(
    PROTOMECH_TEMPLATES[1],
  );
  const [weightClass, setWeightClass] = useState(BattleArmorWeightClass.MEDIUM);
  const [motive, setMotive] = useState(InfantryMotive.FOOT);
  const yearRef = useRef<HTMLInputElement>(null);
  const [submitted, setSubmitted] = useState(false);
  const yearError =
    type === UnitType.BATTLEMECH &&
    (!Number.isInteger(Number(year)) ||
      Number(year) < MECH_DESIGN_YEAR.min ||
      Number(year) > MECH_DESIGN_YEAR.max);

  function starter(): {
    setup: UnitSetup;
    description: React.ReactNode;
    controls: React.ReactElement;
  } {
    switch (type) {
      case UnitType.BATTLEMECH: {
        const template = { ...mech, techBase, year: Number(year) };
        return {
          setup: { unitType: type, template },
          description: <MechStarterSummary template={template} />,
          controls: (
            <MechStarterFields
              template={mech}
              onChange={setMech}
              year={year}
              onYear={setYear}
              yearError={submitted && yearError}
              yearRef={yearRef}
            />
          ),
        };
      }
      case UnitType.VEHICLE:
        return {
          setup: {
            unitType: type,
            techBase,
            tonnage: vehicle.tonnage,
            cruiseMP: vehicle.cruiseMP,
          },
          description: `Tracked · ${vehicle.tonnage} t · ${vehicle.cruiseMP}/${computeFlankMP(vehicle.cruiseMP)} MP`,
          controls: (
            <StarterChoices
              legend="Vehicle"
              options={vehicleOptions}
              selected={vehicle}
              onSelect={setVehicle}
            />
          ),
        };
      case UnitType.AEROSPACE:
        return {
          setup: {
            unitType: type,
            techBase,
            tonnage: fighter.tonnage,
            safeThrust: fighter.safeThrust,
          },
          description: `${fighter.tonnage} t · Thrust ${fighter.safeThrust}/${calculateMaxThrust(fighter.safeThrust)}`,
          controls: (
            <StarterChoices
              legend="Fighter"
              options={fighterOptions}
              selected={fighter}
              onSelect={setFighter}
            />
          ),
        };
      case UnitType.BATTLE_ARMOR: {
        const squadSize = techBase === TechBase.CLAN ? 5 : 4;
        return {
          setup: { unitType: type, techBase, weightClass, squadSize },
          description: `${weightClass} · ${squadSize} troopers`,
          controls: (
            <StarterChoices
              legend="Suit Class"
              options={suitOptions}
              selected={weightClass}
              onSelect={setWeightClass}
              columns="grid-cols-3"
            />
          ),
        };
      }
      case UnitType.INFANTRY: {
        const composition = PLATOON_DEFAULTS[motive];
        return {
          setup: { unitType: type, techBase, infantryMotive: motive },
          description: `${composition.squads} squads · ${composition.troopersPerSquad} troopers per squad`,
          controls: (
            <StarterChoices
              legend="Movement"
              options={INFANTRY_MOTIVES}
              selected={motive}
              onSelect={setMotive}
              columns="grid-cols-3"
            />
          ),
        };
      }
      case UnitType.PROTOMECH:
        return {
          setup: { unitType: type, tonnage: proto.tonnage },
          description: `${proto.tonnage} t · Biped · Clan`,
          controls: (
            <StarterChoices
              legend="ProtoMech"
              options={protoOptions}
              selected={proto}
              onSelect={setProto}
            />
          ),
        };
    }
  }

  const { setup, description, controls } = starter();
  return (
    <form
      aria-label="New unit"
      noValidate
      className="flex min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        if (disabled) return;
        if (yearError) {
          setSubmitted(true);
          yearRef.current?.focus({ preventScroll: true });
          yearRef.current?.scrollIntoView?.({ block: 'center' });
          return;
        }
        onCreateUnit(setup);
        onClose?.();
      }}
    >
      <div
        className={`flex min-h-0 flex-col gap-4 ${onClose ? 'overflow-auto px-4 py-4 sm:px-6' : ''}`}
      >
        <StarterChoices
          legend="Unit Type"
          options={UNIT_TYPES}
          selected={type}
          onSelect={setType}
          columns="grid-cols-3"
        />
        {controls}
        {type !== UnitType.PROTOMECH && (
          <StarterChoices
            legend="Tech Base"
            options={techBases}
            selected={techBase}
            onSelect={setTechBase}
          />
        )}
      </div>
      <div
        className={`bg-surface-base border-border-theme-subtle sticky bottom-0 mt-4 flex shrink-0 flex-wrap items-center gap-2 border-t py-3 ${onClose ? 'mx-4 mb-4 sm:mx-6' : ''}`}
      >
        <span
          role="status"
          className="text-text-theme-primary grow text-sm leading-5 font-medium tabular-nums"
        >
          {description}
        </span>
        <div className="flex grow gap-2">
          {onClose && (
            <button
              type="button"
              onClick={onClose}
              className="text-text-theme-secondary hover:bg-surface-raised min-h-11 rounded-md px-3"
            >
              Cancel
            </button>
          )}
          <button
            type="submit"
            disabled={disabled}
            className="bg-accent hover:bg-accent-hover text-on-accent focus-visible:outline-text-theme-primary min-h-11 flex-1 rounded-md px-4 text-sm font-semibold focus-visible:outline-2 focus-visible:outline-offset-2 disabled:opacity-50"
          >
            Create Unit
          </button>
        </div>
      </div>
    </form>
  );
}
