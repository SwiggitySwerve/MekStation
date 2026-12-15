import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React from 'react';

import { NewTabModal } from '@/components/customizer/tabs/NewTabModal';

describe('NewTabModal', () => {
  const defaultProps = {
    isOpen: true,
    onClose: jest.fn(),
    onCreateUnit: jest.fn().mockReturnValue('unit-1'),
  };

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should render when open', () => {
    render(<NewTabModal {...defaultProps} />);

    expect(screen.getByText('Create New Unit')).toBeInTheDocument();
  });

  it('should not render when closed', () => {
    render(<NewTabModal {...defaultProps} isOpen={false} />);

    expect(screen.queryByText('Create New Unit')).not.toBeInTheDocument();
  });

  it('offers setup in a named dialog without a false copy action', () => {
    render(<NewTabModal {...defaultProps} />);
    expect(
      screen.getByRole('dialog', { name: 'Create New Unit' }),
    ).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Close unit setup' }),
    ).toHaveFocus();
    expect(screen.queryByText('Copy Current')).not.toBeInTheDocument();
    expect(screen.queryByText('Import Data')).not.toBeInTheDocument();
  });

  it('should call onCreateUnit when create button is clicked', async () => {
    const user = userEvent.setup();
    render(<NewTabModal {...defaultProps} />);

    const createButton = screen.getByRole('button', { name: /Create Unit/i });
    await user.click(createButton);

    expect(defaultProps.onCreateUnit).toHaveBeenCalled();
  });

  it('should call onClose when cancel button is clicked', async () => {
    const user = userEvent.setup();
    render(<NewTabModal {...defaultProps} />);

    // Use Cancel button which has visible text
    const cancelButton = screen.getByRole('button', { name: /cancel/i });
    await user.click(cancelButton);

    expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
  });
});
