// A small colored label showing how far a page has been processed.
import type { PageStatus } from '../types/models';
import styles from './StatusBadge.module.css';

const LABELS: Record<PageStatus, string> = {
  new: 'Not processed',
  'text-recognized': 'Text recognized',
  'phrases-found': 'Needs translation',
  translated: 'Translated',
};

export default function StatusBadge({ status }: { status: PageStatus }) {
  return <span className={`${styles.badge} ${styles[status]}`}>{LABELS[status]}</span>;
}
