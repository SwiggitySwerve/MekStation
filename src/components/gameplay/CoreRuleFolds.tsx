import { Disclosure } from '@/components/ui/Disclosure';
import {
  CORE_RULE_GROUPS,
  CORE_RULES_HEADING,
  ruleGroupTitle,
  type IBattleSetupRule,
} from '@/constants/scenario/battleSetupRules';

interface CoreRuleFoldsProps {
  /** The battle's stored rule ids. */
  stored: readonly string[];
  /** The switch or checkbox of one rule. */
  renderRule: (rule: IBattleSetupRule) => React.ReactElement;
}

/** The Core rules under one heading, a closed fold for each subject. */
export function CoreRuleFolds({
  stored,
  renderRule,
}: CoreRuleFoldsProps): React.ReactElement {
  return (
    <div className="space-y-2">
      <h3 className="text-text-theme-primary text-sm font-semibold">
        {CORE_RULES_HEADING}
      </h3>
      {CORE_RULE_GROUPS.map(({ name, rules }) => (
        <Disclosure key={name} title={ruleGroupTitle(name, rules, stored)}>
          <div className="space-y-4">{rules.map(renderRule)}</div>
        </Disclosure>
      ))}
    </div>
  );
}
