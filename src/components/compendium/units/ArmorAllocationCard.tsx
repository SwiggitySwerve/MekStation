import { Card, CardSection } from '@/components/ui';
import { enumWords } from '@/pages-modules/units/unitWords';
import { type IArmorConfig, isArmorFrontRear } from '@/types/pages';

export function ArmorAllocationCard({
  armor,
}: {
  readonly armor?: IArmorConfig;
}): React.ReactElement | null {
  if (!armor?.allocation) return null;

  return (
    <Card variant="dark" className="mb-6">
      <CardSection title="Armor Allocation" />
      <div className="mt-3 grid grid-cols-4 gap-2 lg:grid-cols-8">
        {Object.entries(armor.allocation).map(([location, value]) => (
          <div
            key={location}
            className="bg-surface-raised/30 rounded-control flex flex-col justify-between p-2 text-center"
          >
            <div className="text-text-theme-secondary mb-1 text-xs">
              {enumWords(location)}
            </div>
            <div className="text-text-theme-primary font-mono">
              {typeof value === 'number' ? (
                value
              ) : isArmorFrontRear(value) ? (
                <>
                  {value.front}
                  {value.rear > 0 && (
                    <span className="text-text-theme-muted text-sm">
                      {' '}
                      / {value.rear}
                    </span>
                  )}
                </>
              ) : null}
            </div>
          </div>
        ))}
      </div>
    </Card>
  );
}
