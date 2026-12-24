/**
 * Medical Bay — render tests
 *
 * The list, the recovery note and the empty state. The care controls are in
 * PatientCare.test.tsx.
 */

import { render, screen } from '@testing-library/react';
import React from 'react';

import { SAMPLE_MEDICAL_BAY } from '../__fixtures__/bayFixtures';
import { MedicalBay } from '../MedicalBay';

describe('MedicalBay', () => {
  it('renders a row for every injured pilot', () => {
    render(<MedicalBay medicalBay={SAMPLE_MEDICAL_BAY} />);
    for (const item of SAMPLE_MEDICAL_BAY) {
      expect(
        screen.getByTestId(`medical-bay-row-${item.pilotId}`),
      ).toBeInTheDocument();
    }
  });

  it('shows injury level, days-to-recover and status', () => {
    render(<MedicalBay medicalBay={SAMPLE_MEDICAL_BAY} />);
    // pilot-1: serious / 14 days / recovering
    const row = screen.getByTestId('medical-bay-row-pilot-1');
    expect(row).toHaveTextContent('serious');
    expect(row).toHaveTextContent('recovering');
    expect(
      screen.getByTestId('medical-bay-recovery-pilot-1'),
    ).toHaveTextContent('14 days to recover');
    // pilot-2 is ready — cleared for active duty.
    expect(
      screen.getByTestId('medical-bay-recovery-pilot-2'),
    ).toHaveTextContent('Cleared for active duty');
  });

  it('shows recovery copy indicating healing happens on day advancement', () => {
    render(<MedicalBay medicalBay={SAMPLE_MEDICAL_BAY} />);
    const note = screen.getByTestId('medical-bay-recovery-note');
    expect(note).toHaveTextContent(/advance the day/i);
  });

  it('explains Advanced Medical instead of the week a wound', () => {
    render(<MedicalBay medicalBay={SAMPLE_MEDICAL_BAY} advanced />);
    const note = screen.getByTestId('medical-bay-recovery-note');
    expect(note).toHaveTextContent(/side by side/i);
    expect(note).not.toHaveTextContent(/a week each/i);
  });

  it('shows an empty state — not an error — when no pilots are injured', () => {
    render(<MedicalBay medicalBay={[]} />);
    expect(screen.getByTestId('bay-empty')).toBeInTheDocument();
    expect(screen.queryByTestId('bay-error')).not.toBeInTheDocument();
    expect(screen.queryByTestId('medical-bay-list')).not.toBeInTheDocument();
  });
});
