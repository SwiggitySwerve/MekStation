import React from 'react';

import { Checkbox } from '@/components/ui/Checkbox';

import { customizerStyles as cs } from '../styles';

interface VehicleSpecialFeaturesSectionProps {
  readOnly: boolean;
  hasEnvironmentalSealing: boolean;
  hasFlotationHull: boolean;
  isAmphibious: boolean;
  hasTrailerHitch: boolean;
  isTrailer: boolean;
  setEnvironmentalSealing: (enabled: boolean) => void;
  setFlotationHull: (enabled: boolean) => void;
  setAmphibious: (enabled: boolean) => void;
  setTrailerHitch: (enabled: boolean) => void;
  setIsTrailer: (enabled: boolean) => void;
}

export function VehicleSpecialFeaturesSection({
  readOnly,
  hasEnvironmentalSealing,
  hasFlotationHull,
  isAmphibious,
  hasTrailerHitch,
  isTrailer,
  setEnvironmentalSealing,
  setFlotationHull,
  setAmphibious,
  setTrailerHitch,
  setIsTrailer,
}: VehicleSpecialFeaturesSectionProps): React.ReactElement {
  const features = [
    ['Environmental Sealing', hasEnvironmentalSealing, setEnvironmentalSealing],
    ['Flotation Hull', hasFlotationHull, setFlotationHull],
    ['Amphibious', isAmphibious, setAmphibious],
    ['Trailer Hitch', hasTrailerHitch, setTrailerHitch],
    ['Is Trailer (No Engine)', isTrailer, setIsTrailer],
  ] as const;

  return (
    <section>
      <h3 className={cs.text.sectionTitle}>Special Features</h3>

      <div className="space-y-2">
        {features.map(([label, checked, onChange]) => (
          <Checkbox
            key={label}
            label={label}
            checked={checked}
            onChange={onChange}
            disabled={readOnly}
          />
        ))}
      </div>
    </section>
  );
}
