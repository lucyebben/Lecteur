// Home screen: every uploaded page, newest first, plus the button to add a new one.
import { Link } from 'react-router';
import PageCard from '../components/PageCard';
import UploadButton from '../components/UploadButton';
import { usePages, usePhraseCounts } from '../db/libraryHooks';
import styles from './BiblioView.module.css';

export default function BiblioView() {
  const pages = usePages();
  const phraseCounts = usePhraseCounts();

  if (!pages || !phraseCounts) return <p className="muted">Loading…</p>;

  return (
    <>
      <div className={styles.toolbar}>
        <div>
          <h1>Bibliotheque</h1>
          <p className="muted">
            {pages.length} {pages.length === 1 ? 'page' : 'pages'}
          </p>
        </div>
        <UploadButton />
      </div>

      {pages.length === 0 ? (
        <p className={styles.empty}>
          No pages yet. Photograph a page you've underlined and add it here.
          <br />
          (To try things out first, load the sample pages from <Link to="/settings">Reglages</Link>.)
        </p>
      ) : (
        <div className={styles.grid}>
          {pages.map((page) => (
            <PageCard key={page.id} page={page} phraseCount={phraseCounts.get(page.id) ?? 0} />
          ))}
        </div>
      )}
    </>
  );
}
