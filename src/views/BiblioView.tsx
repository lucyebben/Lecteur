// Home screen: every uploaded page, newest first, plus the button to add a new one.
import PageCard from '../components/PageCard';
import UploadButton from '../components/UploadButton';
import { getAllPages, getPhrasesForPage } from '../mock/mockLibrary';
import styles from './BiblioView.module.css';

export default function BiblioView() {
  const pages = getAllPages();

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
        <p className={styles.empty}>No pages yet. Photograph a page you've underlined and add it here.</p>
      ) : (
        <div className={styles.grid}>
          {pages.map((page) => (
            <PageCard key={page.id} page={page} phraseCount={getPhrasesForPage(page.id).length} />
          ))}
        </div>
      )}
    </>
  );
}
