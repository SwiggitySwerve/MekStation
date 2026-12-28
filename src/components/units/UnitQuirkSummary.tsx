import { Card, CardSection } from '@/components/ui';

import { QuirkList, type IUnitQuirkSummaryProps } from './QuirkList';
import styles from './UnitQuirkSummary.module.css';

export function UnitQuirkSummary(
  props: IUnitQuirkSummaryProps,
): React.ReactElement {
  return (
    <QuirkList
      {...props}
      collapsible={!!props.collapsible}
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
