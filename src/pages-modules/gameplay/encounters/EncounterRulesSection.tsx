import { useRef, useState } from 'react';

import type { IEncounter, IUpdateEncounterInput } from '@/types/encounter';

import { Disclosure } from '@/components/ui';

import { ScenarioRulesEditor } from './ScenarioRulesEditor';

type RulesPatch = Pick<
  IUpdateEncounterInput,
  'victoryConditions' | 'optionalRules'
>;

interface EncounterRulesSectionProps {
  readonly encounter: IEncounter;
  readonly onSave: (patch: RulesPatch) => Promise<unknown>;
}

/**
 * The scenario rules of the encounter, edited in place. A choice shows at once
 * and the saves go out one after another, so quick typing loses nothing.
 */
export function EncounterRulesSection({
  encounter,
  onSave,
}: EncounterRulesSectionProps): React.ReactElement {
  const [unsaved, setUnsaved] = useState<RulesPatch>({});
  const saves = useRef<Promise<unknown>>(Promise.resolve());

  const change = (patch: RulesPatch): void => {
    setUnsaved((current) => ({ ...current, ...patch }));
    const save = saves.current.then(() => onSave(patch));
    saves.current = save;
    // Only the last save hands the display back to the stored encounter.
    void save.then(() => {
      if (saves.current === save) setUnsaved({});
    });
  };

  return (
    <Disclosure
      title="Edit Victory Conditions and Rules"
      className="border-border-theme-subtle mt-6 rounded-xl border"
      data-testid="encounter-rules-section"
    >
      <ScenarioRulesEditor
        victoryConditions={
          unsaved.victoryConditions ?? encounter.victoryConditions
        }
        optionalRules={unsaved.optionalRules ?? encounter.optionalRules}
        onChange={change}
      />
    </Disclosure>
  );
}
