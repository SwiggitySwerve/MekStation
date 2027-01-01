/** The words of "Mountain On" agree with the picture of the map. */
import '@testing-library/jest-dom';
import { fireEvent, render, screen } from '@testing-library/react';
import React, { useState } from 'react';

import type { IPictureHex } from '@/components/gameplay/battlefieldPicture.model';
import type { IMapChoice } from '@/types/battlefield/MapChoice';

import { frameOf } from '@/components/gameplay/battlefieldPicture.geometry';
import { MapSiteForm } from '@/components/gameplay/mapPicker/MapSiteForm';
import { battlefieldOf } from '@/utils/gameplay/battlefield/generate';
import {
  changeSite,
  firstRecipe,
} from '@/utils/gameplay/battlefield/siteChoice';
import { sizeOf } from '@/utils/gameplay/boardShape';
import { startRowOf } from '@/utils/gameplay/deployRows';
import { RECTANGLE_SIZES } from '@/utils/gameplay/mapRadii';

import { mapPictureOf } from '../mapPictureOf';

let value: IMapChoice;
const last = () => value.recipe;
function Form({ first }: { readonly first: IMapChoice }) {
  const [now, setNow] = useState(first);
  return (
    <MapSiteForm
      value={now}
      onChange={(next) => {
        value = next;
        setNow(next);
      }}
      shapes
      open
      onOpen={() => {}}
    />
  );
}
const field = (name: string) => screen.getByLabelText(name);
const choose = (name: string, to: string) =>
  fireEvent.change(field(name), { target: { value: to } });
const shaped = (shape: 'long' | 'wide') => ({
  recipe: changeSite(
    { recipe: firstRecipe({ climate: 'temperate' }) },
    undefined,
    {
      choices: { landform: 'mountain_side' },
      size: RECTANGLE_SIZES[shape],
    },
  ).recipe,
});

it.each(['long', 'wide'] as const)(
  'says where the mountain is in the picture of a %s map',
  (shape) => {
    render(<Form first={shaped(shape)} />);
    const options = [...field('Mountain On').querySelectorAll('option')].filter(
      ({ value }) => value !== '',
    );
    expect(options).toHaveLength(2);
    for (const { value, textContent: words } of options) {
      choose('Mountain On', value);
      for (let seed = 1; seed <= 5; seed++) {
        const made = battlefieldOf({ ...last(), seed }, undefined);
        if (!made.ok) throw new Error('no map');
        const picture = mapPictureOf(made.battlefield);
        const { placed } = frameOf(picture.hexes, picture.turn);
        const middle = (of: (hex: IPictureHex) => boolean) => {
          const some = placed.filter(({ hex }) => of(hex));
          const mean = (axis: 'x' | 'y') =>
            some.reduce((sum, hex) => sum + hex[axis], 0) / some.length;
          return { x: mean('x'), y: mean('y') };
        };
        const all = middle(() => true);
        const wall = middle(({ level }) => level >= 6);
        const mine = middle(
          ({ r }) => r === startRowOf('player', sizeOf(last())),
        );
        const [x, y] = [wall.x - all.x, wall.y - all.y];
        // Farther toward the side the words name than along it.
        const far = Math.min(...[x, y].map(Math.abs));
        const named = words!.match(/Above|Below/)?.[0] ?? words!;
        const toward = { Above: -y, Below: y, Left: -x, Right: x }[named]!;
        expect(toward).toBeGreaterThan(far);
        // And on that hand of the player, who looks at the enemy.
        const ahead = { x: all.x - mine.x, y: all.y - mine.y };
        const right = ahead.x * y - ahead.y * x;
        expect(Math.sign(right)).toBe(words!.startsWith('Right') ? 1 : -1);
      }
    }
  },
);
