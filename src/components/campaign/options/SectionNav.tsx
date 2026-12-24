/** Jumps to a section: a list beside the page, a Select on a phone. */
import React from 'react';

import { Badge, Button, Select } from '@/components/ui';

export interface SectionNavProps {
  readonly sections: readonly {
    readonly title: string;
    readonly changed: number;
  }[];
  readonly onGo: (title: string) => void;
}

export function SectionNav({
  sections,
  onGo,
}: SectionNavProps): React.ReactElement {
  return (
    <>
      <div className="lg:hidden">
        <Select
          label="Go To Section"
          placeholder="Choose a section"
          value=""
          options={sections.map(({ title, changed }) => ({
            value: title,
            label: changed ? `${title} (${changed} changed)` : title,
          }))}
          onChange={(event) => onGo(event.target.value)}
        />
      </div>
      <nav
        aria-label="Sections"
        className="sticky top-4 hidden self-start lg:block"
      >
        <ul>
          {sections.map(({ title, changed }) => (
            <li key={title}>
              <Button
                variant="ghost"
                className="w-full !justify-between"
                onClick={() => onGo(title)}
              >
                {title}
                {changed > 0 && (
                  <Badge variant="amber" size="sm">
                    {changed}
                  </Badge>
                )}
              </Button>
            </li>
          ))}
        </ul>
      </nav>
    </>
  );
}
