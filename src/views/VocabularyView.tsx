// Every saved phrase from every page in one searchable list — for reviewing what you've collected.
import { useState } from 'react';
import { Link } from 'react-router';
import { getAllPhrases, getPage } from '../mock/mockLibrary';
import styles from './VocabularyView.module.css';

export default function VocabularyView() {
  const [search, setSearch] = useState('');
  const query = search.trim().toLowerCase();

  const phrases = getAllPhrases()
    .filter((p) => p.text.toLowerCase().includes(query) || p.translation.toLowerCase().includes(query))
    .sort((a, b) => a.text.localeCompare(b.text, 'fr'));

  return (
    <>
      <h1 className={styles.heading}>Vocabulary</h1>
      <input
        type="search"
        placeholder="Search French or English…"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        className={styles.search}
      />

      {phrases.length === 0 ? (
        <p className="muted">{query ? 'No matches.' : 'No phrases saved yet.'}</p>
      ) : (
        <ul className={styles.list}>
          {phrases.map((phrase) => (
            <li key={phrase.id} className={styles.row}>
              <div>
                <span className={styles.french}>{phrase.text}</span>
                <span className={phrase.translation ? undefined : 'muted'}>
                  {phrase.translation || 'not translated yet'}
                </span>
              </div>
              <Link to={`/pages/${phrase.pageId}`} className={styles.source}>
                {getPage(phrase.pageId)?.title ?? 'page'}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </>
  );
}
