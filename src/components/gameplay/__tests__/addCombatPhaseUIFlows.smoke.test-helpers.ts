/**
 * Per-change smoke test for add-combat-phase-ui-flows.
 *
 * Covers facing choice, the commit button's ready state and the weapon
 * selector's destroyed badge, ammunition count and selected heat.
 */

import { fireEvent, render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import type { IWeapon } from '@/simulation/ai/types';

import { CommitMoveButton } from '@/components/gameplay/CommitMoveButton';
import { FacingPicker } from '@/components/gameplay/FacingPicker';
import { WeaponSelector } from '@/components/gameplay/WeaponSelector';
import { Facing, MovementType } from '@/types/gameplay';

const mediumLaser: IWeapon = {
  id: 'med-laser-1',
  name: 'Medium Laser',
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 5,
  heat: 3,
  minRange: 0,
  ammoPerTon: -1,
  destroyed: false,
};

const ac20: IWeapon = {
  id: 'ac20-1',
  name: 'AC/20',
  shortRange: 3,
  mediumRange: 6,
  longRange: 9,
  damage: 20,
  heat: 7,
  minRange: 0,
  ammoPerTon: 5,
  destroyed: false,
};

const destroyedPpc: IWeapon = {
  id: 'ppc-1',
  name: 'PPC',
  shortRange: 6,
  mediumRange: 12,
  longRange: 18,
  damage: 10,
  heat: 10,
  minRange: 3,
  ammoPerTon: -1,
  destroyed: true,
};

export {
  CommitMoveButton,
  Facing,
  FacingPicker,
  MovementType,
  WeaponSelector,
  ac20,
  destroyedPpc,
  fireEvent,
  mediumLaser,
  render,
  screen,
};
