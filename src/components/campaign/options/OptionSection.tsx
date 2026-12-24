/**
 * One section of options behind a line that opens. The closed line says how
 * many of its settings differ from a new campaign.
 */
import React from 'react';

import { Badge, Button, Disclosure } from '@/components/ui';

export const sectionElementId = (title: string): string =>
  `option-section-${title.toLowerCase().replace(/[^a-z]+/g, '-')}`;

export interface OptionSectionProps {
  readonly title: string;
  readonly changed: number;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  /** Absent when nothing can be changed. */
  readonly onReset?: () => void;
  readonly children: React.ReactNode;
}

export function OptionSection({
  title,
  changed,
  open,
  onOpenChange,
  onReset,
  children,
}: OptionSectionProps): React.ReactElement {
  return (
    <div id={sectionElementId(title)} className="scroll-mt-4">
      <Disclosure
        open={open}
        onOpenChange={onOpenChange}
        className="border-border-theme-subtle bg-surface-base/50 rounded-xl border"
        data-testid={sectionElementId(title)}
        title={
          <span className="flex flex-1 items-center justify-between gap-2">
            <span className="text-text-theme-primary text-base font-semibold">
              {title}
            </span>
            {changed > 0 && (
              <Badge variant="amber" size="sm">
                {changed} changed
              </Badge>
            )}
          </span>
        }
      >
        {onReset && changed > 0 && (
          <div className="mb-3 flex justify-end">
            <Button variant="danger" onClick={onReset}>
              Reset {title}
            </Button>
          </div>
        )}
        <div className="divide-border-theme-subtle divide-y">{children}</div>
      </Disclosure>
    </div>
  );
}
