/**
 * The swarm orders show only what they do: neither damages anything by itself,
 * and letting go needs no roll. The panel's guidance holds in a shared hex.
 */
import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import { readFileSync } from 'fs';
import { join } from 'path';
import React from 'react';

import type {
  IPhysicalAttackInput,
  IPhysicalAttackOption,
} from '@/utils/gameplay/physicalAttacks';

import { PhysicalAttackPreview } from '../PhysicalAttackPanel.preview';
import { PhysicalAttackPlanView } from '../PhysicalAttackPlanView';
import { PhysicalControls } from '../soloBattle/SoloBattleControls';
import { CommandPreviewPanel } from '../TacticalActionDock/TacticalActionDock.preview';

const option = (attackType: 'swarm' | 'stop-swarm', finalToHit: number) =>
  ({
    attackType,
    toHit: { baseToHit: finalToHit, finalToHit, modifiers: [], allowed: true },
    damage: { targetDamage: 0, attackerDamage: 0, hitTable: 'normal' },
    selfRisk: { damageToAttacker: 0 },
    restrictionsFailed: [],
  }) as unknown as IPhysicalAttackOption;

const view = (options: IPhysicalAttackOption[]) => (
  <PhysicalAttackPlanView
    attackerPosition={{ q: 0, r: 0 }}
    meleeTargets={[
      {
        id: 'mech',
        carrierUnitId: 'mech',
        name: 'Awesome AWS-8Q',
        position: { q: 0, r: 0 },
      },
    ]}
    selectedTargetId="mech"
    onSelectTarget={jest.fn()}
    hasTarget
    options={options}
    onRowHover={jest.fn()}
    onRowLeave={jest.fn()}
    onDeclare={jest.fn()}
    onPreview={jest.fn()}
    previewedOption={null}
    preview={null}
    previewId="preview"
  />
);

const row = (name: string) => screen.getByRole('group', { name });

it('shows letting go with neither a roll nor damage', () => {
  render(view([option('stop-swarm', 0)]));
  expect(row('Stop Swarming')).not.toHaveTextContent(/0\+|dmg|TN/);
});

it('shows a swarm attack with its roll and no damage figure', () => {
  render(view([option('swarm', 7)]));
  expect(row('Swarm Attack — TN 7+')).toHaveTextContent('7+');
  expect(row('Swarm Attack — TN 7+')).not.toHaveTextContent('dmg');
});

it('does not call a target in the same hex adjacent', () => {
  render(view([]));
  expect(screen.getByTestId('physical-attack-panel')).not.toHaveTextContent(
    /adjacent/i,
  );
});

it('forecasts no roll and no damage for letting go', () => {
  render(
    <PhysicalAttackPreview
      attackInput={
        {
          attackType: 'stop-swarm',
          swarm: { attachedToTarget: true },
          pilotingSkill: 5,
          attackerTonnage: 5,
          targetTonnage: 80,
          componentDamage: { actuators: {} },
        } as unknown as IPhysicalAttackInput
      }
      onDeclare={jest.fn()}
      onClose={jest.fn()}
    />,
  );
  expect(screen.getByTestId('physical-forecast-confirm-button')).toBeEnabled();
  expect(screen.queryByTestId('physical-forecast-tn-section')).toBeNull();
  expect(screen.queryByTestId('physical-forecast-damage-section')).toBeNull();
});

it('lists the orders the same way in a hosted turn and in the dock', () => {
  render(
    <>
      <PhysicalControls
        unitId="squad"
        targets={[{ unitId: 'mech', name: 'Awesome AWS-8Q', distance: 0 }]}
        targetId="mech"
        options={[option('swarm', 7), option('stop-swarm', 0)]}
        optionKey={null}
        busy={false}
        onTarget={jest.fn()}
        onOption={jest.fn()}
        onAction={jest.fn()}
      />
      <CommandPreviewPanel
        preview={{
          kind: 'physical-attack',
          targetUnitId: 'mech',
          attackType: 'stop-swarm',
          attackable: true,
          toHit: 0,
          damage: 0,
          selfDamage: 0,
          requiresPSR: false,
        }}
      />
    </>,
  );
  expect(document.body).not.toHaveTextContent(/dmg|Damage|TN ?0/);
  expect(document.body).toHaveTextContent(/TN ?7/);
});

// jsdom lays nothing out, so the rule that keeps the sentence short is read.
it("keeps the dock's sentence at its own height in the battle panel", () => {
  const css = readFileSync(
    join(__dirname, '../compactBattle/CompactBattle.module.css'),
    'utf8',
  );
  expect(css).toMatch(
    /\.orderBody \[data-testid='tactical-action-dock-instruction'\] \{\s*flex: none;/,
  );
});
