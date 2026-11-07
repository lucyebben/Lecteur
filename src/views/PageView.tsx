// The main workspace for one page: the photo with its word overlay, the processing steps, and the
// phrase list. This is where you check what was detected and fix mistakes.
//
// Right now edits live only in this screen's memory (React state) and vanish when you leave.
// Milestone 2 saves them to IndexedDB.
import { useState } from 'react';
import { Link, useParams } from 'react-router';
import PagePhoto from '../components/PagePhoto';
import PhraseList from '../components/PhraseList';
import ProcessingSteps from '../components/ProcessingSteps';
import StatusBadge from '../components/StatusBadge';
import { getPage, getPhrasesForPage, getWordsForPage } from '../mock/mockLibrary';
import type { Page, Phrase } from '../types/models';
import { comingSoon } from '../utils/comingSoon';
import { createId } from '../utils/createId';
import { buildPhraseFromWords } from '../utils/phraseHelpers';
import styles from './PageView.module.css';

export default function PageView() {
  const { pageId = '' } = useParams();
  const page = getPage(pageId);

  if (!page) {
    return (
      <p>
        Page not found. <Link to="/">Back to the library</Link>
      </p>
    );
  }
  // key={page.id} gives each page a fresh workspace, so state never leaks from one page to another.
  return <PageWorkspace key={page.id} page={page} />;
}

function PageWorkspace({ page }: { page: Page }) {
  const words = getWordsForPage(page.id);
  const [phrases, setPhrases] = useState<Phrase[]>(() => getPhrasesForPage(page.id));
  const [selectedPhraseId, setSelectedPhraseId] = useState<string | null>(null);
  const [showAllBoxes, setShowAllBoxes] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  /**
   * Tapping a word on the photo:
   *  - word already in a phrase          → select that phrase
   *  - word right next to the selected phrase → add it to that phrase
   *  - any other word                    → start a new phrase with just that word
   */
  function handleWordTap(wordId: string) {
    const owner = phrases.find((p) => p.wordIds.includes(wordId));
    if (owner) {
      setSelectedPhraseId(owner.id);
      return;
    }

    const selected = phrases.find((p) => p.id === selectedPhraseId);
    if (selected && isNextTo(selected, wordId)) {
      const grown = buildPhraseFromWords(page.id, words, [...selected.wordIds, wordId], selected.source);
      replacePhrase(selected.id, { ...grown, id: selected.id, translation: '' });
      return;
    }

    const created = buildPhraseFromWords(page.id, words, [wordId], 'manual');
    setPhrases([...phrases, created]);
    setSelectedPhraseId(created.id);
  }

  function isNextTo(phrase: Phrase, wordId: string): boolean {
    const tapped = words.findIndex((w) => w.id === wordId);
    const indexes = phrase.wordIds.map((id) => words.findIndex((w) => w.id === id));
    return tapped === Math.min(...indexes) - 1 || tapped === Math.max(...indexes) + 1;
  }

  function replacePhrase(phraseId: string, updated: Phrase) {
    setPhrases(phrases.map((p) => (p.id === phraseId ? updated : p)));
  }

  function handleSave(phraseId: string, changes: Pick<Phrase, 'text' | 'translation'>) {
    const phrase = phrases.find((p) => p.id === phraseId);
    if (phrase) replacePhrase(phraseId, { ...phrase, ...changes });
  }

  function handleDelete(phraseId: string) {
    setPhrases(phrases.filter((p) => p.id !== phraseId));
    if (selectedPhraseId === phraseId) setSelectedPhraseId(null);
  }

  /** "+ Add phrase": a blank phrase you type in yourself (for when OCR misread or missed it). */
  function handleAdd() {
    const blank: Phrase = {
      id: createId(),
      pageId: page.id,
      text: '',
      wordIds: [],
      contextBefore: '',
      contextAfter: '',
      translation: '',
      source: 'manual',
      createdAt: Date.now(),
    };
    setPhrases([...phrases, blank]);
    setSelectedPhraseId(blank.id);
  }

  return (
    <>
      <div className={styles.header}>
        <Link to="/" className={styles.back}>
          ← Library
        </Link>
        <div className={styles.titleRow}>
          <h1>{page.title}</h1>
          <StatusBadge status={page.status} />
        </div>
        <p className="muted">Added {new Date(page.createdAt).toLocaleDateString()}</p>
      </div>

      <div className={styles.workspace}>
        <div className={styles.photoColumn}>
          <ProcessingSteps status={page.status} />
          <div className={styles.photoTools}>
            <label className={styles.toggle}>
              <input type="checkbox" checked={showAllBoxes} onChange={(e) => setShowAllBoxes(e.target.checked)} />
              Show all word boxes
            </label>
            <button className="small" onClick={() => setZoomed(!zoomed)}>
              {zoomed ? 'Zoom out' : 'Zoom in'}
            </button>
          </div>
          <PagePhoto
            imageUrl={page.imageUrl}
            width={page.width}
            height={page.height}
            words={words}
            phrases={phrases}
            selectedPhraseId={selectedPhraseId}
            showAllBoxes={showAllBoxes}
            zoomed={zoomed}
            onWordTap={handleWordTap}
          />
          <button className={`small danger ${styles.deleteButton}`} onClick={() => comingSoon('Deleting pages', 2)}>
            Delete page
          </button>
        </div>

        <PhraseList
          phrases={phrases}
          hasText={words.length > 0}
          selectedPhraseId={selectedPhraseId}
          onSelect={setSelectedPhraseId}
          onSave={handleSave}
          onDelete={handleDelete}
          onAdd={handleAdd}
        />
      </div>
    </>
  );
}
