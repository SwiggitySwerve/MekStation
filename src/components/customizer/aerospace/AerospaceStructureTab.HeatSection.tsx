import React from 'react';

import { Checkbox } from '@/components/ui/Checkbox';
import { Input } from '@/components/ui/Input';
import { Stepper } from '@/components/ui/Stepper';
import { useAerospaceStore } from '@/stores/useAerospaceStore';

import { customizerStyles as cs } from '../styles';

interface HeatSectionProps {
  readOnly: boolean;
}

export function HeatSection({
  readOnly,
}: HeatSectionProps): React.ReactElement {
  const tonnage = useAerospaceStore((s) => s.tonnage);
  const heatSinks = useAerospaceStore((s) => s.heatSinks);
  const doubleHeatSinks = useAerospaceStore((s) => s.doubleHeatSinks);
  const heatSinkPool = useAerospaceStore((s) => s.heatSinkPool);
  const hasBombBay = useAerospaceStore((s) => s.hasBombBay);
  const bombCapacity = useAerospaceStore((s) => s.bombCapacity);

  const setHeatSinks = useAerospaceStore((s) => s.setHeatSinks);
  const setDoubleHeatSinks = useAerospaceStore((s) => s.setDoubleHeatSinks);
  const setHasBombBay = useAerospaceStore((s) => s.setHasBombBay);
  const setBombCapacity = useAerospaceStore((s) => s.setBombCapacity);

  return (
    <section data-testid="aerospace-heat-section">
      <h3 className={cs.text.sectionTitle}>Heat Management & Special</h3>

      <div className="space-y-4">
        <div>
          <div className={cs.text.label}>Heat Sinks</div>
          <div className="mt-1">
            <Stepper
              label="Heat Sinks"
              value={heatSinks}
              min={0}
              onChange={setHeatSinks}
              disabled={readOnly}
              testIds={{
                decrease: 'aerospace-heatsinks-decrease',
                input: 'aerospace-heatsinks-input',
                increase: 'aerospace-heatsinks-increase',
              }}
            />
          </div>
        </div>

        <Checkbox
          label="Double Heat Sinks"
          description={
            <span data-testid="aerospace-heat-dissipation">
              {`${heatSinkPool} heat dissipation`}
            </span>
          }
          checked={doubleHeatSinks}
          onChange={setDoubleHeatSinks}
          disabled={readOnly}
          data-testid="aerospace-double-heatsinks-checkbox"
        />

        <Checkbox
          label="Bomb Bay"
          checked={hasBombBay}
          onChange={setHasBombBay}
          disabled={readOnly}
          data-testid="aerospace-bombbay-checkbox"
        />

        {hasBombBay && (
          <Input
            variant="compact"
            label="Bomb Capacity (t)"
            type="number"
            value={bombCapacity}
            onChange={(event) => setBombCapacity(Number(event.target.value))}
            min={0}
            max={tonnage / 2}
            disabled={readOnly}
          />
        )}
      </div>
    </section>
  );
}
