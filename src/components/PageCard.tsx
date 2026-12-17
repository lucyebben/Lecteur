// One page in the library grid: thumbnail, title, date, and phrase count. Tapping it opens the page.
import { Link } from 'react-router';
import { usePagePhoto } from '../db/libraryHooks';
import type { Page } from '../types/models';
import { useObjectUrl } from '../utils/useObjectUrl';
import StatusBadge from './StatusBadge';
import styles from './PageCard.module.css';

interface PageCardProps {
  page: Page;
  phraseCount: number;
}

export default function PageCard({ page, phraseCount }: PageCardProps) {
  const thumbnailUrl = useObjectUrl(usePagePhoto(page.id)?.thumbnail);

  return (
    <Link to={`/pages/${page.id}`} className={styles.card}>
      <img src={thumbnailUrl} alt="" className={styles.thumbnail} />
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
