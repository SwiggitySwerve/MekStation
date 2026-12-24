import Link from 'next/link';
import React, { useState } from 'react';

import { CompendiumLayout } from '@/components/compendium';
import { RULE_SECTIONS } from '@/components/compendium/compendium.constants';
import {
  Button,
  Card,
  CardSection,
  EmptyState,
  SearchField,
  StatList,
  StatRow,
} from '@/components/ui';
import { AppIcon, type AppIconName } from '@/components/ui/AppIcon';

const CATALOGS: readonly {
  readonly href: string;
  readonly title: string;
  readonly description: string;
  readonly icon: AppIconName;
  readonly testId?: string;
}[] = [
  {
    href: '/compendium/units',
    title: 'Unit Database',
    description: 'BattleMechs, vehicles, aerospace and more',
    icon: 'mech',
  },
  {
    href: '/compendium/equipment',
    title: 'Equipment Catalog',
    description: 'Weapons, electronics and mech components',
    icon: 'equipment',
    testId: 'compendium-equipment-section',
  },
  {
    href: '/compendium/chassis',
    title: 'Chassis Index',
    description: 'BattleMech chassis, alternate names and variants',
    icon: 'structure',
  },
];

export default function CompendiumPage(): React.ReactElement {
  const [searchQuery, setSearchQuery] = useState('');

  const filteredSections = RULE_SECTIONS.filter((section) =>
    section.title.toLowerCase().includes(searchQuery.toLowerCase()),
  );

  return (
    <CompendiumLayout
      title="Compendium"
      subtitle="Pick a catalog, or look up a construction rule."
      data-testid="compendium-hub"
    >
      <section
        className="mb-6 grid gap-3 sm:grid-cols-3 sm:gap-4"
        data-testid="compendium-units-section"
      >
        {CATALOGS.map((catalog) => (
          <Link
            prefetch={false}
            key={catalog.href}
            href={catalog.href}
            data-testid={catalog.testId}
            className="group bg-surface-base/40 border-border-theme-subtle hover:border-accent focus-visible:ring-accent flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors focus-visible:ring-2 focus-visible:outline-none sm:block sm:p-5"
          >
            <AppIcon
              name={catalog.icon}
              className="text-accent shrink-0 sm:mb-3"
            />
            <div className="min-w-0">
              <h2 className="text-text-theme-primary group-hover:text-accent text-lg font-semibold">
                {catalog.title}
              </h2>
              <p className="text-text-theme-secondary text-sm sm:mt-1">
                {catalog.description}
              </p>
            </div>
          </Link>
        ))}
      </section>

      <div className="grid items-start gap-4 lg:grid-cols-3">
        <section
          className="lg:col-span-2"
          data-testid="compendium-rules-section"
        >
          <Card>
            <div className="mb-4 flex items-center justify-between gap-3">
              <CardSection title="Construction Rules" />
              <Link
                prefetch={false}
                href="/compendium/rules"
                className="text-accent focus-visible:ring-accent flex min-h-11 items-center gap-1 rounded text-sm focus-visible:ring-2 md:pointer-fine:min-h-8"
              >
                View All
                <AppIcon name="arrow-right" size="inline" />
              </Link>
            </div>
            <SearchField
              label="Filter rule sections"
              role="searchbox"
              placeholder="Filter rule sections…"
              value={searchQuery}
              onChange={setSearchQuery}
              data-testid="compendium-search"
            />
            <nav aria-label="Construction rules sections" className="mt-3">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                {filteredSections.map((section) => (
                  <Link
                    prefetch={false}
                    key={section.id}
                    href={`/compendium/rules#${section.id}`}
                    className="border-border-theme-subtle text-text-theme-secondary hover:border-accent hover:text-text-theme-primary focus-visible:ring-accent flex min-h-11 items-center gap-2 rounded-lg border px-3 text-sm transition-colors focus-visible:ring-2"
                    data-testid={`rule-category-${section.id}`}
                  >
                    {section.icon}
                    {section.title}
                  </Link>
                ))}
              </div>
            </nav>
            {filteredSections.length === 0 && (
              <EmptyState
                title="No sections match your search."
                action={
                  <Button onClick={() => setSearchQuery('')}>
                    Clear Search
                  </Button>
                }
              />
            )}
          </Card>
        </section>

        <div data-testid="compendium-quick-reference">
          <CardSection asCard title="Quick Reference">
            <StatList>
              <StatRow label="Total Critical Slots" value="78" />
              <StatRow label="Min Heat Sinks" value="10" />
              <StatRow label="Max Head Armor" value="9" />
              <StatRow label="Structure Weight" value="10%" />
            </StatList>
          </CardSection>
        </div>
      </div>
    </CompendiumLayout>
  );
}
