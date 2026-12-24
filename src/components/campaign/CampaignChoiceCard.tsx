import { useId } from 'react';

import { AppIcon, Badge } from '@/components/ui';
import { type AppIconName } from '@/components/ui/AppIcon';

interface CampaignChoiceCardProps {
  readonly icon: AppIconName;
  readonly title: string;
  readonly description: string;
  readonly features?: readonly string[];
  readonly selected: boolean;
  readonly onSelect: () => void;
  readonly 'data-testid'?: string;
}

/** One of several campaign types or presets to choose from. */
export function CampaignChoiceCard({
  icon,
  title,
  description,
  features,
  selected,
  onSelect,
  'data-testid': testId,
}: CampaignChoiceCardProps): React.ReactElement {
  const id = useId();
  // `!`: the global button rule is outside the layers and would win.
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClick={onSelect}
      data-testid={testId}
      className={`focus-visible:ring-text-theme-primary flex w-full flex-col items-start gap-3 !rounded-xl border !p-4 text-left focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none ${
        selected
          ? 'border-accent ring-accent/30 bg-accent/5 ring-2'
          : 'border-border-theme-subtle bg-surface-base/50 hover:border-accent/50 hover:bg-surface-raised/50'
      }`}
    >
      <span className="flex items-start gap-3">
        <AppIcon name={icon} size="feature" className="shrink-0" />
        <span
          id={`${id}-title`}
          className="text-text-theme-primary text-lg font-semibold"
        >
          {title}
        </span>
      </span>
      <span id={`${id}-text`} className="flex flex-col gap-3">
        <span className="text-text-theme-secondary text-sm font-normal">
          {description}
        </span>
        {features && (
          <span className="flex flex-wrap gap-1.5">
            {features.map((feature) => (
              <Badge key={feature} variant="info">
                {feature}
              </Badge>
            ))}
          </span>
        )}
      </span>
    </button>
  );
}
