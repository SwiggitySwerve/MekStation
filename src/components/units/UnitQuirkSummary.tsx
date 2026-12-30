import { Button, Card, CardSection } from '@/components/ui';

import { QuirkList, type IUnitQuirkSummaryProps } from './QuirkList';
import styles from './UnitQuirkSummary.module.css';

export function UnitQuirkSummary(
  props: IUnitQuirkSummaryProps,
): React.ReactElement {
  return (
    <QuirkList
      {...props}
      collapsible={!!props.collapsible}
      renderRemove={(label, remove) => (
        <Button
          variant="secondary"
          className="mt-1"
          aria-label={label}
          onClick={remove}
        >
          Remove
        </Button>
      )}
      wrap={(content) => (
        <Card
          variant="dark"
          className={`${styles.summary} ${props.className ?? ''}`}
        >
          <CardSection title="Quirks" />
          {content}
        </Card>
      )}
    />
  );
}
