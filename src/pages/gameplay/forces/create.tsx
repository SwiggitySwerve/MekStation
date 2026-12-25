import { useRouter } from 'next/router';
/**
 * Force Creation Page
 * Create a new force with name, type, and affiliation.
 */
import { useState, useCallback, useId } from 'react';

import { useToast } from '@/components/shared/Toast';
import {
  PageLayout,
  Button,
  Input,
  Textarea,
  Badge,
  Notice,
} from '@/components/ui';
import { AppIcon } from '@/components/ui/AppIcon';
import { useForceSelector } from '@/stores/useForceStore';
import { ForceType } from '@/types/force';
import { plural } from '@/utils/formatting/plural';

// =============================================================================
// Force Type Options
// =============================================================================

interface ForceTypeOption {
  type: ForceType;
  name: string;
  description: string;
  slots: number;
}

const FORCE_TYPE_OPTIONS: ForceTypeOption[] = [
  {
    type: ForceType.Lance,
    name: 'Lance',
    description: 'Standard Inner Sphere tactical unit',
    slots: 4,
  },
  {
    type: ForceType.Star,
    name: 'Star',
    description: 'Standard Clan tactical unit',
    slots: 5,
  },
  {
    type: ForceType.Level_II,
    name: 'Level II',
    description: 'ComStar/Word of Blake tactical unit',
    slots: 6,
  },
  {
    type: ForceType.Company,
    name: 'Company',
    description: 'Three lances combined',
    slots: 12,
  },
  {
    type: ForceType.Binary,
    name: 'Binary',
    description: 'Two stars combined',
    slots: 10,
  },
  {
    type: ForceType.Custom,
    name: 'Custom',
    description: 'Custom force configuration',
    slots: 4,
  },
];

// =============================================================================
// Sub-Components
// =============================================================================

interface ForceTypeCardProps {
  option: ForceTypeOption;
  isSelected: boolean;
  onClick: () => void;
}

function ForceTypeCard({
  option,
  isSelected,
  onClick,
}: ForceTypeCardProps): React.ReactElement {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid={`force-type-${option.type}`}
      aria-pressed={isSelected}
      className={`rounded-lg border-2 p-4 text-left transition-all duration-200 ${
        isSelected
          ? 'border-accent bg-accent/10'
          : 'border-border-theme-subtle hover:border-border-theme bg-surface-raised/50'
      } `}
    >
      <div className="mb-2 flex items-start justify-between gap-2">
        <h3 className="text-text-theme-primary font-bold">{option.name}</h3>
        <Badge variant={isSelected ? 'amber' : 'slate'} size="sm">
          {plural(option.slots, 'slot')}
        </Badge>
      </div>
      <p className="text-text-theme-secondary text-sm">{option.description}</p>
    </button>
  );
}

// =============================================================================
// Main Page Component
// =============================================================================

export default function CreateForcePage(): React.ReactElement {
  const router = useRouter();
  const createForce = useForceSelector((state) => state.createForce);
  const isLoading = useForceSelector((state) => state.isLoading);
  const error = useForceSelector((state) => state.error);
  const clearError = useForceSelector((state) => state.clearError);
  const { showToast } = useToast();

  // Form state
  const [name, setName] = useState('');
  const [forceType, setForceType] = useState<ForceType>(ForceType.Lance);
  const [affiliation, setAffiliation] = useState('');
  const [description, setDescription] = useState('');

  // Validation
  const isValid = name.trim().length >= 2;
  const reasonId = useId();

  // Handle form submission
  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      if (!isValid) return;

      clearError();

      const forceId = await createForce({
        name: name.trim(),
        forceType,
        affiliation: affiliation.trim() || undefined,
        description: description.trim() || undefined,
      });

      if (forceId) {
        showToast({
          message: `Force "${name.trim()}" created successfully!`,
          variant: 'success',
        });
        router.push(`/gameplay/forces/${forceId}`);
      } else {
        showToast({ message: 'Failed to create force', variant: 'error' });
      }
    },
    [
      isValid,
      name,
      forceType,
      affiliation,
      description,
      createForce,
      router,
      clearError,
      showToast,
    ],
  );

  // Handle cancel
  const handleCancel = useCallback(() => {
    router.push('/gameplay/forces');
  }, [router]);

  return (
    <PageLayout
      title="Create Force"
      subtitle="Organize your combat units into a tactical formation"
      backLink="/gameplay/forces"
      backLabel="Back to Roster"
    >
      <form onSubmit={handleSubmit} className="mx-auto max-w-3xl space-y-6">
        <Notice>{error}</Notice>

        <div className="space-y-4">
          <Input
            id="name"
            label="Force Name *"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Enter force name..."
            required
            autoFocus
            data-testid="force-name-input"
          />
          <Input
            id="affiliation"
            label="Affiliation"
            type="text"
            value={affiliation}
            onChange={(e) => setAffiliation(e.target.value)}
            placeholder="e.g., House Steiner, Clan Wolf..."
            data-testid="force-affiliation-input"
          />
          <Textarea
            id="description"
            label="Description"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Optional notes about this force..."
            rows={3}
            data-testid="force-description-input"
          />
        </div>

        <fieldset>
          <legend className="text-text-theme-primary mb-3 text-lg font-semibold">
            Force Type
          </legend>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {FORCE_TYPE_OPTIONS.map((option) => (
              <ForceTypeCard
                key={option.type}
                option={option}
                isSelected={forceType === option.type}
                onClick={() => setForceType(option.type)}
              />
            ))}
          </div>
        </fieldset>

        {/* Actions */}
        <div className="border-border-theme-subtle flex flex-wrap items-center justify-end gap-2 border-t pt-4">
          <Button
            type="button"
            variant="ghost"
            onClick={handleCancel}
            disabled={isLoading}
            data-testid="cancel-btn"
            className="mr-auto"
          >
            Cancel
          </Button>
          {!isValid && (
            <p id={reasonId} className="text-text-theme-secondary text-xs">
              Enter a force name of at least 2 characters.
            </p>
          )}
          <Button
            type="submit"
            variant="primary"
            disabled={!isValid}
            isLoading={isLoading}
            data-testid="submit-force-btn"
            aria-describedby={isValid ? undefined : reasonId}
            leftIcon={<AppIcon name="add" size="inline" />}
          >
            Create Force
          </Button>
        </div>
      </form>
    </PageLayout>
  );
}
