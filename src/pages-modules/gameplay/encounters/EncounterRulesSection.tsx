import type { IEncounter } from '@/types/encounter';

import { Disclosure } from '@/components/ui';

import { ScenarioRulesEditor } from './ScenarioRulesEditor';
import { type EncounterEdit, useEncounterEdits } from './useEncounterEdits';

interface EncounterRulesSectionProps {
  readonly encounter: IEncounter;
  readonly onSave: (edit: EncounterEdit) => Promise<unknown>;
}

/** The scenario rules of the encounter, edited in place. */
export function EncounterRulesSection({
  encounter,
  onSave,
}: EncounterRulesSectionProps): React.ReactElement {
  const { withEdits, change } = useEncounterEdits(encounter.id, onSave);
  const { victoryConditions, optionalRules } = withEdits(encounter);

  return (
    <Disclosure
      title="Edit Victory Conditions and Rules"
      className="border-edge-box bg-surface-base rounded-box mt-6 border"
      data-testid="encounter-rules-section"
    >
      <ScenarioRulesEditor
        victoryConditions={victoryConditions}
        optionalRules={optionalRules}
        onChange={change}
      />
    </Disclosure>
  );
}
