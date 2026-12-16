/** @spec openspec/specs/customizer-tabs/spec.md */
import { useState, type InputHTMLAttributes } from 'react';

/**
 * Keep the empty field and leading zero of a decimal out of the design.
 * A completed edit uses the family's own setter and range policy.
 */
export function useDesignTonnageInput(
  tonnage: number,
  commit: (value: number) => void,
): Pick<
  InputHTMLAttributes<HTMLInputElement>,
  'value' | 'onBlur' | 'onChange'
> {
  const [partial, setPartial] = useState<string | null>(null);
  return {
    value: partial ?? tonnage,
    onBlur: () => setPartial(null),
    onChange: ({ currentTarget }) => {
      const { value, valueAsNumber } = currentTarget;
      if (
        !Number.isFinite(valueAsNumber) ||
        (valueAsNumber === 0 && currentTarget.matches(':focus'))
      ) {
        setPartial(value);
        return;
      }
      setPartial(null);
      commit(valueAsNumber);
    },
  };
}
