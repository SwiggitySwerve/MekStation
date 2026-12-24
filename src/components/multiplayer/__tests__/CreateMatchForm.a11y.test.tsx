import { fireEvent, render, screen } from '@testing-library/react';

import { axe } from '@/__tests__/helpers/axe';
import { usePilotStore } from '@/stores/usePilotStore';
import { IPilot, PilotStatus } from '@/types/pilot';

import { CreateMatchForm } from '../CreateMatchForm';

describe('CreateMatchForm accessibility', () => {
  it.each(['preset', 'custom'])(
    'has no axe violations with a %s roster',
    async (mode) => {
      const { container } = render(<CreateMatchForm onSubmit={jest.fn()} />);
      if (mode === 'custom') {
        fireEvent.change(screen.getByLabelText("'Mechs"), {
          target: { value: 'custom' },
        });
      }

      expect(await axe(container)).toHaveNoViolations();
    },
  );
});

describe('CreateMatchForm saved pilot accessibility', () => {
  it('has no axe violations with saved pilots offered', async () => {
    usePilotStore.setState({
      pilots: [
        {
          id: 'pilot-1',
          name: 'Ace Ann',
          status: PilotStatus.Active,
          skills: { gunnery: 2, piloting: 3 },
          abilities: [],
        } as unknown as IPilot,
      ],
      loadPilots: jest.fn().mockResolvedValue(undefined),
    });
    const { container } = render(<CreateMatchForm onSubmit={jest.fn()} />);
    fireEvent.change(screen.getByLabelText("'Mechs"), {
      target: { value: 'custom' },
    });
    fireEvent.change(screen.getByLabelText('Alpha 1 Saved Pilot'), {
      target: { value: 'pilot-1' },
    });

    expect(await axe(container)).toHaveNoViolations();
  });
});
