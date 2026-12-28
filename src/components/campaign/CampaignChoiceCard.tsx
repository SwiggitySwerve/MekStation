import { useId } from 'react';

import { AppIcon, Badge, choiceClasses } from '@/components/ui';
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
  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-labelledby={`${id}-title`}
      aria-describedby={`${id}-text`}
      onClick={onSelect}
      data-testid={testId}
      className={`focus-visible:ring-text-theme-primary rounded-box flex w-full flex-col items-start gap-3 p-4 text-left focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:outline-none ${choiceClasses(selected)}`}
    >
      <span className="flex items-start gap-3">
        <AppIcon name={icon} size="feature" className="shrink-0" />
        <span id={`${id}-title`} className="text-text-theme-primary text-card">
          {title}
        </span>
      </span>
      <span id={`${id}-text`} className="flex flex-col gap-3">
        <span className="text-text-theme-secondary text-sm font-normal">
          {description}
        </span>
        {features && (
          <span className="flex flex-wrap gap-2">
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
