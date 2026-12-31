import React from 'react';

import type { IGeneratedScenario } from '@/types/scenario';

import { Card, Button } from '@/components/ui';
import { type IMapConfiguration, TerrainPreset } from '@/types/encounter';
import { plural } from '@/utils/formatting/plural';
import { replacedMapWords } from '@/utils/gameplay/terrainSummary';

import { generatedEncounterMap } from './generatedEncounterMap';

const TERRAIN_LABELS: Readonly<Record<TerrainPreset, string>> = {
  [TerrainPreset.Clear]: 'Open Ground',
  [TerrainPreset.LightWoods]: 'Light Woods',
  [TerrainPreset.HeavyWoods]: 'Heavy Woods',
  [TerrainPreset.Urban]: 'Urban',
  [TerrainPreset.Rough]: 'Rough',
};

interface ScenarioPreviewProps {
  scenario: IGeneratedScenario;
  onAccept: () => void;
  onRegenerate: () => void;
  /** The map on the encounter now. */
  storedMap?: IMapConfiguration;
}

export function ScenarioPreview({
  scenario,
  onAccept,
  onRegenerate,
  storedMap,
}: ScenarioPreviewProps): React.ReactElement {
  const { mapPreset, opFor } = scenario;
  const map = generatedEncounterMap(mapPreset);
  const replaced = storedMap && replacedMapWords(storedMap);

  return (
    <Card data-testid="scenario-preview">
      <h3 className="text-text-theme-primary text-card mb-4">
        Generated Scenario Preview
      </h3>

      <h4 className="text-text-theme-secondary mb-2 text-sm font-semibold">
        Map
      </h4>
      <div>
        <div className="text-text-theme-primary font-normal">
          {TERRAIN_LABELS[map.terrain]}, {map.radius * 2 + 1}x
          {map.radius * 2 + 1} hexes
        </div>
        <div className="text-text-theme-muted mt-1 text-sm">
          Your victory conditions stay as you set them.
        </div>
        {replaced && (
          <div className="mt-1 text-sm text-amber-300">{replaced}</div>
        )}
      </div>

      <div className="border-edge-box mt-3 border-t pt-3">
        <h4 className="text-text-theme-secondary mb-2 text-sm font-semibold">
          Generated Opposition Force
        </h4>
        <div>
          <div className="flex items-center justify-between">
            <div>
              <span className="text-text-theme-primary font-normal">
                {plural(opFor.units.length, 'unit')}
              </span>
              <span className="text-text-theme-muted mx-2">|</span>
              <span className="text-text-theme-primary">
                {opFor.totalBV.toLocaleString()} BV
              </span>
              <span className="text-text-theme-muted ml-2 text-sm">
                (Target: {opFor.targetBV.toLocaleString()})
              </span>
            </div>
            <div className="text-text-theme-muted text-sm">
              {opFor.metadata.lanceCount} lance
              {opFor.metadata.lanceCount !== 1 ? 's' : ''}
            </div>
          </div>

          <div className="mt-3 grid grid-cols-2 gap-2 md:grid-cols-3 lg:grid-cols-4">
            {opFor.units.slice(0, 8).map((unit, i) => (
              <div key={i} className="text-text-theme-muted text-xs">
                <span className="text-text-theme-primary">
                  {unit.designation}
                </span>
                <span className="block">
                  {unit.pilot.gunnery}/{unit.pilot.piloting} - {unit.bv} BV
                </span>
              </div>
            ))}
            {opFor.units.length > 8 && (
              <div className="text-text-theme-muted text-xs">
                +{opFor.units.length - 8} more...
              </div>
            )}
          </div>
        </div>
      </div>

      <div className="mt-6 flex justify-end gap-3">
        <Button
          variant="secondary"
          onClick={onRegenerate}
          data-testid="regenerate-btn"
        >
          Regenerate
        </Button>
        <Button
          variant="primary"
          onClick={onAccept}
          data-testid="accept-scenario-btn"
        >
          Use This Scenario
        </Button>
      </div>
    </Card>
  );
}
