import { useRouter } from 'next/router';
/**
 * Create Encounter Page
 * Wizard for setting up a new encounter configuration.
 */
import { useState, useCallback } from 'react';

import { CampaignChoiceCard } from '@/components/campaign/CampaignChoiceCard';
import { useToast } from '@/components/shared/Toast';
import {
  PageLayout,
  Card,
  CardSection,
  Input,
  Notice,
  Textarea,
  Button,
} from '@/components/ui';
import { buildEncounterDetailHref } from '@/lib/encounters/encounterRouteIdentity';
import { useEncounterSelector } from '@/stores/useEncounterStore';
import { SCENARIO_TEMPLATES, ScenarioTemplateType } from '@/types/encounter';

// =============================================================================
// Main Page Component
// =============================================================================

export default function CreateEncounterPage(): React.ReactElement {
  const router = useRouter();
  const createEncounter = useEncounterSelector(
    (state) => state.createEncounter,
  );
  const isLoading = useEncounterSelector((state) => state.isLoading);
  const error = useEncounterSelector((state) => state.error);
  const clearError = useEncounterSelector((state) => state.clearError);
  const { showToast } = useToast();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedTemplate, setSelectedTemplate] =
    useState<ScenarioTemplateType | null>(null);
  const [nameError, setNameError] = useState<string | null>(null);

  // Handle form submission
  const handleSubmit = useCallback(
    async (e: React.FormEvent) => {
      e.preventDefault();
      clearError();
      setNameError(null);

      if (!name.trim()) {
        setNameError('Encounter name is required');
        return;
      }

      const id = await createEncounter({
        name: name.trim(),
        description: description.trim() || undefined,
        template: selectedTemplate || undefined,
      });

      if (id) {
        showToast({
          message: `Encounter "${name.trim()}" created successfully!`,
          variant: 'success',
        });
        router.push(buildEncounterDetailHref(id, {}));
      } else {
        showToast({ message: 'Failed to create encounter', variant: 'error' });
      }
    },
    [
      name,
      description,
      selectedTemplate,
      createEncounter,
      router,
      clearError,
      showToast,
    ],
  );

  // Handle cancel
  const handleCancel = useCallback(() => {
    router.push('/gameplay/encounters');
  }, [router]);

  return (
    <PageLayout
      title="New Encounter"
      subtitle="Configure a battle scenario"
      maxWidth="default"
    >
      <form onSubmit={handleSubmit}>
        {/* Basic Info */}
        <Card className="mb-6">
          <CardSection title="Basic Information" className="mb-4" />

          <div className="space-y-4">
            <Input
              id="name"
              type="text"
              label="Encounter Name *"
              placeholder="e.g., Operation Serpent - Battle 1"
              value={name}
              onChange={(e) => setName(e.target.value)}
              error={nameError ?? undefined}
              required
              data-testid="encounter-name-input"
            />

            <Textarea
              id="description"
              label="Description"
              placeholder="Optional description of this encounter..."
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              data-testid="encounter-description-input"
            />
          </div>
        </Card>

        {/* Template Selection */}
        <section className="mb-6">
          <CardSection title="Scenario Template" className="mb-4" />
          <p className="text-text-theme-secondary mb-4 text-sm">
            Choose a template to pre-configure map size, victory conditions, and
            recommended force sizes. You can customize these settings after
            creation.
          </p>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {SCENARIO_TEMPLATES.map((template) => (
              <CampaignChoiceCard
                key={template.type}
                icon="encounter"
                title={template.name}
                description={template.description}
                features={[
                  `${template.suggestedUnitCount} ${
                    template.suggestedUnitCount === 1 ? 'unit' : 'units'
                  } per side`,
                  `${template.suggestedBVRange.min.toLocaleString()} - ${template.suggestedBVRange.max.toLocaleString()} BV`,
                  `Map radius ${template.defaultMapConfig.radius} hexes`,
                ]}
                selected={selectedTemplate === template.type}
                onSelect={() => setSelectedTemplate(template.type)}
                data-testid={`template-${template.type}`}
              />
            ))}
          </div>

          {selectedTemplate && (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="mt-4"
              onClick={() => setSelectedTemplate(null)}
            >
              Clear Template Selection
            </Button>
          )}
        </section>

        <Notice className="mb-6">{error}</Notice>

        {/* Actions */}
        <div className="flex justify-end gap-3">
          <Button
            type="button"
            variant="ghost"
            onClick={handleCancel}
            data-testid="cancel-btn"
          >
            Cancel
          </Button>
          <Button
            type="submit"
            variant="primary"
            disabled={isLoading}
            data-testid="submit-encounter-btn"
          >
            {isLoading ? 'Creating...' : 'Create Encounter'}
          </Button>
        </div>
      </form>
    </PageLayout>
  );
}
