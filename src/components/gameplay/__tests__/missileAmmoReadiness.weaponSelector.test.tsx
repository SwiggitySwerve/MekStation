import '@testing-library/jest-dom';
import { render, screen } from '@testing-library/react';
import React from 'react';

import {
  baseAttacker,
  baseTarget,
  mediumLaser,
} from '@/components/gameplay/__tests__/addWhatIfToHitPreview.smoke.test-helpers';
import { WeaponSelector } from '@/components/gameplay/WeaponSelector';
import {
  ammoFromWeapons,
  extractWeapons,
} from '@/engine/adapters/CompendiumAdapter.weapons';
import { createAmmoBin } from '@/simulation/runner/__tests__/weaponAttackInvalidation.behavior.test-helpers';
import {
  missile,
  nativeRacks,
} from '@/utils/gameplay/__tests__/missileAmmoReadiness.test-helpers';

describe.each(['selector'] as const)(
  'strict missile ammunition in the real %s preview',
  () => {
    const cases = [
      // Unknown capacity (-1) is set explicitly: since sweep batch 5 these
      // ProtoMech racks carry their Java ammoPerTon (100) in the catalog.
      ...['clan-srm-1', 'clan-srm-3', 'clan-srm-5'].map((id) => ({
        label: id,
        makeWeapon: () => ({
          ...extractWeapons([{ equipmentId: id }], 'preview-proto', {})[0],
          ammoPerTon: -1,
        }),
      })),
      ...nativeRacks.map((rack) => ({
        label: `pending native LRM ${rack}`,
        makeWeapon: () => missile(rack),
      })),
    ];

    it.each(cases)(
      'updates $label from compatible bins without a combat action',
      ({ makeWeapon }) => {
        const weapon = makeWeapon();
        expect(weapon).toBeDefined();
        expect(weapon.ammoPerTon).toBe(-1);
        const weapons = [weapon, mediumLaser];
        const onToggle = jest.fn();
        const project = (
          remainingRounds: number,
          weaponType = weapon.ammoWeaponType ?? weapon.name,
        ) =>
          ammoFromWeapons(weapons, {
            bin: createAmmoBin({ binId: 'bin', weaponType, remainingRounds }),
          });
        const preview = (ammo: Record<string, number>) =>
          React.createElement(WeaponSelector, {
            weapons,
            rangeToTarget: 1,
            selectedWeaponIds: [weapon.id],
            ammo,
            attacker: baseAttacker,
            target: baseTarget,
            previewEnabled: true,
            onToggle,
          });
        const prefix = 'weapon';
        const damage = (id: string) =>
          Number(
            screen.getByTestId(`${prefix}-preview-expdmg-${id}`).textContent,
          );
        const supplied = project(10);
        expect(supplied[weapon.id]).toBe(10);
        const { rerender } = render(preview(supplied));
        expect(damage(weapon.id)).toBeGreaterThan(0);
        const energyDamage = damage(mediumLaser.id);
        expect(energyDamage).toBeGreaterThan(0);

        for (const unavailable of [
          project(0),
          ammoFromWeapons(weapons, {}),
          project(10, 'unrelated-ammo-family'),
          project(0.5),
          project(Infinity),
          {},
        ]) {
          rerender(preview(unavailable));
          expect(damage(weapon.id)).toBe(0);
          expect(
            screen.getByTestId(`${prefix}-preview-stddev-${weapon.id}`),
          ).toHaveTextContent('0.0');
          expect(damage(mediumLaser.id)).toBe(energyDamage);
        }

        rerender(preview(project(1)));
        expect(damage(weapon.id)).toBeGreaterThan(0);
        expect(damage(mediumLaser.id)).toBe(energyDamage);
        expect(onToggle).not.toHaveBeenCalled();
      },
    );
  },
);
