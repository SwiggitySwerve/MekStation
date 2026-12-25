/**
 * Scenario Generator Component
 * UI for generating scenarios with configurable difficulty and modifiers.
 */
import { useState, useCallback, useRef } from 'react';

import { runBusyErrorOperation } from '@/components/common/runUiOperation';
import { Card, Button, Select, Notice } from '@/components/ui';
import {
  ENEMY_ERA_OPTIONS,
  enemyFactionsForEra,
  loadEnemyForces,
  resolveEnemyChoice,
} from '@/constants/scenario/rats';
import { scenarioGenerator } from '@/services/generators';
import {
  BiomeType,
  type IGeneratedScenario,
  OpForSkillLevel,
  ScenarioObjectiveType,
} from '@/types/scenario';
import { Era } from '@/types/temporal/Era';
import { plural } from '@/utils/formatting/plural';

import {
  GeneratorConfig,
  BIOME_OPTIONS,
  DIFFICULTY_OPTIONS,
  SKILL_LEVEL_OPTIONS,
} from './scenarioGenerator.helpers';
import { ScenarioPreview } from './ScenarioPreview';

// =============================================================================
// Types
// =============================================================================

export interface ScenarioGeneratorProps {
  playerBV: number;
  playerUnitCount: number;
  onGenerate: (scenario: IGeneratedScenario) => void;
  variant?: 'panel' | 'modal';
}

// =============================================================================
// Component
// =============================================================================

export function ScenarioGenerator({
  playerBV,
  playerUnitCount,
  onGenerate,
  variant = 'panel',
}: ScenarioGeneratorProps): React.ReactElement {
  const [config, setConfig] = useState<GeneratorConfig>({
    faction: 'PIR',
    era: Era.CLAN_INVASION,
    biome: '',
    difficulty: 1.0,
    skillLevel: OpForSkillLevel.Regular,
  });

  const [isGenerating, setIsGenerating] = useState(false);
  const [preview, setPreview] = useState<IGeneratedScenario | null>(null);
  const [error, setError] = useState<string | null>(null);

  // A force asked for before the settings changed is dropped.
  const request = useRef(0);

  // Update config field
  const updateConfig = useCallback(
    <K extends keyof GeneratorConfig>(field: K, value: GeneratorConfig[K]) => {
      setConfig((prev) => ({ ...prev, [field]: value }));
      setPreview(null); // Clear preview when config changes
      request.current += 1;
    },
    [],
  );

  // Generate scenario
  const handleGenerate = useCallback(async () => {
    const asked = ++request.current;
    await runBusyErrorOperation(
      setIsGenerating,
      setError,
      'Failed to generate scenario',
      async () => {
        await loadEnemyForces();
        if (asked !== request.current) return;
        const scenario = scenarioGenerator.generate({
          playerBV,
          playerUnitCount,
          // An encounter cannot hold a base, convoy or exit to fight over, nor
          // battle modifiers, so none are generated for it.
          scenarioType: ScenarioObjectiveType.Destroy,
          faction: config.faction,
          era: config.era,
          biome: config.biome || undefined,
          difficulty: config.difficulty,
          skillLevel: config.skillLevel,
          maxModifiers: 0,
          allowNegativeModifiers: false,
        });

        setPreview(scenario);
      },
    );
  }, [playerBV, playerUnitCount, config]);

  // Accept generated scenario
  const handleAccept = useCallback(() => {
    if (preview) {
      request.current += 1;
      onGenerate(preview);
      setPreview(null);
    }
  }, [preview, onGenerate]);

  // Regenerate with same settings
  const handleRegenerate = useCallback(() => {
    handleGenerate();
  }, [handleGenerate]);

  const isCompact = variant === 'panel';

  return (
    <div className={isCompact ? '' : 'space-y-6'}>
      {/* Configuration Form */}
      <Card className={isCompact ? 'p-4' : ''}>
        <h3 className="text-text-theme-primary mb-4 text-lg font-medium">
          Generate Scenario
        </h3>

        <div
          className={`grid gap-4 ${isCompact ? 'grid-cols-2' : 'grid-cols-1 md:grid-cols-2 lg:grid-cols-3'}`}
        >
          {/* Enemy Faction */}
          <Select
            label="Enemy Faction"
            options={[...enemyFactionsForEra(config.era)]}
            value={config.faction}
            onChange={(e) => updateConfig('faction', e.target.value)}
            data-testid="faction-select"
          />

          {/* Era */}
          <Select
            label="Era"
            options={[...ENEMY_ERA_OPTIONS]}
            value={config.era}
            onChange={(e) => {
              const era = e.target.value as Era;
              const { faction } = resolveEnemyChoice({ ...config, era });
              updateConfig('era', era);
              updateConfig('faction', faction);
            }}
            data-testid="era-select"
          />

          {/* Biome */}
          <Select
            label="Terrain Biome"
            options={BIOME_OPTIONS}
            value={config.biome}
            onChange={(e) =>
              updateConfig('biome', e.target.value as BiomeType | '')
            }
            data-testid="biome-select"
          />

          {/* Difficulty */}
          <Select
            label="Difficulty (BV Multiplier)"
            options={DIFFICULTY_OPTIONS}
            value={config.difficulty.toString()}
            onChange={(e) =>
              updateConfig('difficulty', parseFloat(e.target.value))
            }
            data-testid="difficulty-select"
          />

          {/* Skill Level */}
          <Select
            label="Enemy Skill Level"
            options={SKILL_LEVEL_OPTIONS}
            value={config.skillLevel}
            onChange={(e) =>
              updateConfig('skillLevel', e.target.value as OpForSkillLevel)
            }
            data-testid="skill-level-select"
          />
        </div>

        {/* Player Force Info */}
        <div className="bg-surface-raised/50 border-border-theme-subtle mt-4 rounded-lg border p-3">
          <div className="text-text-theme-secondary text-sm">
            Player Force:{' '}
            <span className="text-text-theme-primary font-medium">
              {plural(playerUnitCount, 'unit')}
            </span>{' '}
            |{' '}
            <span className="text-text-theme-primary font-medium">
              {playerBV.toLocaleString()} BV
            </span>
          </div>
          <div className="text-text-theme-muted text-sm">
            Target OpFor BV: ~
            {Math.round(playerBV * config.difficulty).toLocaleString()}
          </div>
        </div>

        <Notice className="mt-4">{error}</Notice>

        {/* Generate Button */}
        <div className="mt-4 flex justify-end">
          <Button
            variant="primary"
            onClick={handleGenerate}
            disabled={isGenerating || playerBV <= 0}
            data-testid="generate-scenario-btn"
          >
            {isGenerating ? 'Generating...' : 'Generate Scenario'}
          </Button>
        </div>
      </Card>

      {/* Preview */}
      {preview && (
        <ScenarioPreview
          scenario={preview}
          onAccept={handleAccept}
          onRegenerate={handleRegenerate}
        />
      )}
    </div>
  );
}
