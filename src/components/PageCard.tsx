// One page in the library grid: thumbnail, title, date, and phrase count. Tapping it opens the page.
import { Link } from 'react-router';
import type { Page } from '../types/models';
import StatusBadge from './StatusBadge';
import styles from './PageCard.module.css';

interface PageCardProps {
  page: Page;
  phraseCount: number;
}

export default function PageCard({ page, phraseCount }: PageCardProps) {
  return (
    <Link to={`/pages/${page.id}`} className={styles.card}>
      {/* milestone 2: this will show a small stored thumbnail rather than the full photo */}
      <img src={page.imageUrl} alt="" className={styles.thumbnail} />
      <div className={styles.info}>
        <span className={styles.title}>{page.title}</span>
        <span className="muted">
          {new Date(page.createdAt).toLocaleDateString()} · {phraseCount} {phraseCount === 1 ? 'phrase' : 'phrases'}
        </span>
        <StatusBadge status={page.status} />
      </div>
    </Link>
  );
}
