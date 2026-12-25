import { useState } from 'react';

import { Disclosure } from '@/components/ui/Disclosure';
import { SearchField } from '@/components/ui/SearchField';
import {
  CORE_RULE_GROUPS,
  CORE_RULES,
  CORE_RULES_HEADING,
  isSetupRuleOn,
  type IBattleSetupRule,
} from '@/constants/scenario/battleSetupRules';

interface CoreRuleFoldsProps {
  /** The battle's stored rule ids. */
  stored: readonly string[];
  /** The switch or checkbox of one rule. */
  renderRule: (rule: IBattleSetupRule) => React.ReactElement;
  /** One closed row holds the whole list, for a form that is to stay short. */
  folded?: boolean;
}

const titleWithCount = (name: string, on: number) =>
  on > 0 ? `${name} · ${on} On` : name;

/**
 * The Core rules under one heading, a closed fold for each subject. A search
 * leaves the rules it finds, in open folds.
 */
export function CoreRuleFolds({
  stored,
  renderRule,
  folded = false,
}: CoreRuleFoldsProps): React.ReactElement {
  const [search, setSearch] = useState('');
  const countOn = (rules: readonly IBattleSetupRule[]) =>
    rules.filter((rule) => isSetupRuleOn(rule, stored)).length;
  const words = search.trim().toLowerCase();
  const groups = CORE_RULE_GROUPS.map(({ name, rules }) => ({
    name,
    on: countOn(rules),
    found: rules.filter(({ label, description }) =>
      `${label} ${description}`.toLowerCase().includes(words),
    ),
  })).filter(({ found }) => found.length > 0);
  const list = (
    <div className="space-y-2">
      {!folded && (
        <h3 className="text-text-theme-primary text-sm font-semibold">
          {CORE_RULES_HEADING}
        </h3>
      )}
      <SearchField
        variant="compact"
        label="Search Core rules"
        value={search}
        onChange={setSearch}
        onKeyDown={(event) => {
          // It would send the form around it.
          if (event.key === 'Enter') event.preventDefault();
        }}
      />
      {groups.map(({ name, on, found }) => (
        <Disclosure
          // A new search opens the fold again, and none closes it.
          key={`${name} ${words}`}
          open={words !== '' || undefined}
          title={titleWithCount(name, on)}
        >
          <div className="space-y-4">{found.map(renderRule)}</div>
        </Disclosure>
      ))}
      {groups.length === 0 && (
        <p role="status" className="text-text-theme-secondary text-sm">
          No Core rule has these words.
        </p>
      )}
    </div>
  );
  return folded ? (
    <Disclosure title={titleWithCount(CORE_RULES_HEADING, countOn(CORE_RULES))}>
      {list}
    </Disclosure>
  ) : (
    list
  );
}
