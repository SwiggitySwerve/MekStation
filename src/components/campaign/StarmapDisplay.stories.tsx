import type { Meta, StoryObj } from '@storybook/react';

import { useState } from 'react';

import type { IStarmapDisplaySystem } from './StarmapDisplay.model';

import { StarmapDisplay } from './StarmapDisplay';

const OWNERS = [
  { name: 'Lyran Commonwealth', color: '#0072bc' },
  { name: 'Federated Suns', color: '#ffdd00' },
  { name: 'Draconis Combine', color: '#ed1c24' },
];

/** Systems on a slightly shifted grid, one jump or less apart. */
function gridOfSystems(columns: number, rows: number): IStarmapDisplaySystem[] {
  return Array.from({ length: columns * rows }, (_, index) => {
    const column = index % columns;
    const row = Math.floor(index / columns);
    const owner = OWNERS[Math.floor((column / columns) * OWNERS.length)];
    return {
      id: `system-${index}`,
      name: `System ${index}`,
      position: {
        x: column * 20 + ((row * 7) % 11),
        y: row * 20 + ((column * 5) % 9),
      },
      faction: owner.name,
      color: owner.color,
      population: ((index * 7919) % 5_000) * 1_000_000,
    };
  });
}

const meta: Meta<typeof StarmapDisplay> = {
  title: 'Campaign/StarmapDisplay',
  component: StarmapDisplay,
  parameters: { layout: 'fullscreen' },
  tags: ['autodocs'],
  decorators: [
    (Story) => (
      <div className="h-[700px] w-full">
        <Story />
      </div>
    ),
  ],
};

export default meta;
type Story = StoryObj<typeof StarmapDisplay>;

const fewSystems = gridOfSystems(6, 5);

export const ChooseADestination: Story = {
  render: function ChooseADestination() {
    const [selected, setSelected] = useState('system-9');
    return (
      <StarmapDisplay
        systems={fewSystems}
        legend={OWNERS}
        currentSystem="system-14"
        selectedSystem={selected}
        jumpRangeLy={30}
        route={[fewSystems[14].position, fewSystems[9].position]}
        systemAnnotations={{ 'system-9': { label: '2 jumps', tone: 'safe' } }}
        onSystemClick={setSelected}
      />
    );
  },
};

export const FullInnerSphere: Story = {
  args: { systems: gridOfSystems(64, 50), legend: OWNERS },
};
