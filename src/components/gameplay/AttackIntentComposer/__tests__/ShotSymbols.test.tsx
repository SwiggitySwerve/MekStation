import { render, screen } from '@testing-library/react';
import React from 'react';

import { TerrainType } from '@/types/gameplay/TerrainTypes';
import { calculatePrecipitationModifier } from '@/utils/gameplay/environmentalModifiers';
import { calculateTargetTerrainModifier } from '@/utils/gameplay/toHit/environmentModifiers';

import { shotModifierSymbol, ShotReading, ShotSymbolKey } from '../ShotSymbols';

// Observed output names from calculateToHit, C3, terrain, the ranged SPA
// and quirk collectors, weather, and the simulator's extra equipment terms.
const ranged = [
  'Accurate Weapon',
  'Actuator Damage',
  'Aerospace Pilot Hits',
  'Aircraft',
  'Anti-Air Targeting',
  'Attack from the air',
  'Attacker Movement',
  'Attacker Prone',
  'Attacker Spotting',
  'Battle Armor Target',
  'Blood Stalker',
  'Blowing Sand',
  'C3 Network',
  'Called Shot',
  'Chin Turret Pivot',
  'Commander Hit',
  'Copilot Hit',
  'Distracting',
  'Dodge Maneuver',
  'Environmental Specialist (Fog)',
  'Environmental Specialist (Light)',
  'Environmental Specialist (Rain)',
  'Environmental Specialist (Snow)',
  'Environmental Specialist (Wind)',
  'Fog',
  'Forest Ranger',
  'Grounded Small Craft',
  'Gunnery Skill',
  'Gunnery Specialist',
  'Heat',
  'Hopping Jack',
  'Hull-Down',
  'Improved Targeting',
  'Inaccurate Weapon',
  'iNARC Haywire',
  'iNARC Homing',
  'Indirect Fire',
  'Infantry range',
  'Intervening Terrain',
  'Jumping Jack',
  'LB-X cluster mode',
  'Light Conditions',
  'Stealth Armor',
  'Low Profile',
  'Minimum Range',
  'Multi-Tasker',
  'Multi-Trac',
  'Narc Pod (Core Rule)',
  'Partial Cover',
  'Pilot Wounds',
  'Point-blank burst fire',
  'Point-blank support weapon',
  'Point-blank weapon',
  'Poor Targeting',
  'Precipitation',
  'Prototype DNI',
  'Range (medium)',
  'Range Master',
  'Secondary Target',
  'Semi-guided TAG indirect fire',
  'Semi-guided TAG target movement',
  'Sensor Damage',
  'Sensor Ghosts',
  'Shaky Stick',
  'Sniper',
  'Stable Weapon',
  'Swamp Beast',
  'Target Evasion',
  'Target Immobile',
  'Target Movement (TMM)',
  'Target Prone',
  'Target Sprinted',
  'Target Terrain',
  'Targeting Computer',
  'VDNI',
  'Weapon Accuracy',
  'Weapon Specialist',
  'Wind (Missiles)',
  'Trench',
];

it('gives every named ranged source a distinct picture in the compact guide', () => {
  const { container } = render(<ShotSymbolKey />);
  const shapes = new Set<string>();
  for (const name of ranged) {
    const symbol = shotModifierSymbol({
      name,
      value: 1,
      source: name.startsWith('Range (') ? 'range' : 'other',
    });
    expect({ name, symbol }).not.toEqual({ name, symbol: 'other' });
    expect(symbol).toBeDefined();
    const row = container.querySelector('[data-shot-symbol="' + symbol + '"]');
    expect(row).toHaveTextContent(/\w/);
    const svg = row!.querySelector('svg');
    expect(svg).toHaveAttribute('aria-hidden', 'true');
    expect(svg!.querySelector('text')).toBeNull();
    expect(shapes.has(svg!.innerHTML)).toBe(false);
    shapes.add(svg!.innerHTML);
  }
  expect(shapes.size).toBe(ranged.length);
});

it('uses the actual projection detail for terrain and weather without guessing when it is absent', () => {
  const woods = { type: TerrainType.LightWoods, level: 1 };
  const smoke = { type: TerrainType.Smoke, level: 1 };
  const terrain = (
    features: Parameters<typeof calculateTargetTerrainModifier>[0],
  ) => shotModifierSymbol(calculateTargetTerrainModifier(features)!);
  expect(terrain([woods])).toBe('light_woods');
  expect(terrain([{ type: TerrainType.HeavyWoods, level: 1 }])).toBe(
    'heavy_woods',
  );
  expect(terrain([smoke])).toBe('smoke');
  expect(terrain([woods, smoke])).toBe('woods_and_smoke');
  expect(
    shotModifierSymbol({ name: 'Target Terrain', source: 'terrain', value: 1 }),
  ).toBe('target_terrain');
  expect(shotModifierSymbol(calculatePrecipitationModifier('snow')!)).toBe(
    'snow',
  );
  expect(
    shotModifierSymbol(calculatePrecipitationModifier('heavy_rain')!),
  ).toBe('rain');
  expect(
    shotModifierSymbol({
      name: 'Precipitation',
      source: 'environmental',
      value: 1,
    }),
  ).toBe('precipitation');
});

it('uses the round in the spoken label and the fallback tooltip, preserving steering', () => {
  render(
    <ShotReading symbol="other" value="+1" label="Can turn left this turn" />,
  );
  const chip = screen.getByRole('img', { name: 'Can turn left this round +1' });
  expect(chip).toHaveAttribute('title', 'Can turn left this round');
});

it('keeps a readable fallback for extension modifiers and never treats a property name as a symbol', () => {
  for (const name of [
    // Saved replays may hold this line of a removed rule.
    'Ground-to-air altitude',
    'Custom benefit',
    'constructor',
    'toString',
    '__proto__',
  ]) {
    expect(shotModifierSymbol({ name, source: 'other', value: -2 })).toBe(
      'other',
    );
  }
  render(
    <ShotReading
      symbol="other"
      value="-2"
      label="Custom benefit"
      description="Scenario rule"
    />,
  );
  const chip = screen.getByRole('img', { name: 'Custom benefit -2' });
  expect(chip).toHaveTextContent(/^-2$/);
  expect(chip).toHaveAccessibleDescription('Scenario rule');
  expect(chip.querySelector('svg')).toBeInTheDocument();
});
