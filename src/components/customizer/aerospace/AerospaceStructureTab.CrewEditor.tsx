import React from 'react';

import { formatTons } from '@/utils/formatting';

import { CountField } from '../shared/EditorParts';
import { customizerStyles as cs } from '../styles';

interface CrewEditorProps {
  crewCount: number;
  passengers: number;
  marines: number;
  readOnly: boolean;
  onCrewChange: (crew: number, passengers: number, marines: number) => void;
}

export function CrewEditor({
  crewCount,
  passengers,
  marines,
  readOnly,
  onCrewChange,
}: CrewEditorProps): React.ReactElement {
  // Tons of quarters each person of a row takes.
  const rows = [
    {
      id: 'crew',
      label: 'Crew Members',
      tons: 5,
      value: crewCount,
      onChange: (next: number) => onCrewChange(next, passengers, marines),
    },
    {
      id: 'passengers',
      label: 'Passengers',
      tons: 3,
      value: passengers,
      onChange: (next: number) => onCrewChange(crewCount, next, marines),
    },
    {
      id: 'marines',
      label: 'Marines',
      tons: 3,
      value: marines,
      onChange: (next: number) => onCrewChange(crewCount, passengers, next),
    },
  ];

  return (
    <section data-testid="aerospace-crew-section">
      <h3 className={cs.text.sectionTitle}>Crew & Quarters (Small Craft)</h3>

      <div className="space-y-4">
        {rows.map(({ id, label, tons, value, onChange }) => (
          <CountField
            key={id}
            label={label}
            note={`× ${formatTons(tons)} each`}
            value={value}
            min={0}
            onChange={onChange}
            disabled={readOnly}
            testIds={{
              decrease: `aerospace-${id}-decrease`,
              input: `aerospace-${id}-input`,
              increase: `aerospace-${id}-increase`,
            }}
          />
        ))}
      </div>
    </section>
  );
}
