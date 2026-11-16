// The main workspace for one page: the photo with its word overlay, the processing steps, and the
// phrase list. This is where you check what was detected and fix mistakes.
//
// Every change is written straight to the database (src/db/libraryActions.ts). We don't copy the
// phrases into this screen's own state: the useLiveQuery hooks notice the database changed and
// re-render with the new data, so the database is the single source of truth.
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import EditableTitle from '../components/EditableTitle';
import PagePhoto from '../components/PagePhoto';
import PhraseList from '../components/PhraseList';
import ProcessingSteps from '../components/ProcessingSteps';
import StatusBadge from '../components/StatusBadge';
import { deletePage, deletePhrase, renamePage, savePhrase, updatePhrase } from '../db/libraryActions';
import { useOcrWords, usePage, usePhrasesForPage } from '../db/libraryHooks';
import type { OcrWord, Page, Phrase } from '../types/models';
import { createId } from '../utils/createId';
import { buildPhraseFromWords } from '../utils/phraseHelpers';
import { useObjectUrl } from '../utils/useObjectUrl';
import styles from './PageView.module.css';

export default function PageView() {
  const { pageId = '' } = useParams();
  const page = usePage(pageId);
  const words = useOcrWords(pageId);
  const phrases = usePhrasesForPage(pageId);

  if (page === undefined || words === undefined || phrases === undefined) {
    return <p className="muted">Loading…</p>;
  }
  if (page === null) {
    return (
      <p>
        Page not found. <Link to="/">Back to the library</Link>
      </p>
    );
  }
  // key={page.id} gives each page a fresh workspace, so state never leaks from one page to another.
  return <PageWorkspace key={page.id} page={page} words={words} savedPhrases={phrases} />;
}

interface PageWorkspaceProps {
  page: Page;
  words: OcrWord[];
  savedPhrases: Phrase[];
}

function PageWorkspace({ page, words, savedPhrases }: PageWorkspaceProps) {
  const navigate = useNavigate();
  const imageUrl = useObjectUrl(page.image);
  const [selectedPhraseId, setSelectedPhraseId] = useState<string | null>(null);
  const [showAllBoxes, setShowAllBoxes] = useState(false);
  const [zoomed, setZoomed] = useState(false);

  // A phrase you're typing in with "+ Add phrase" stays here, unsaved, until you press Save —
  // so leaving the page halfway through doesn't leave a blank phrase in your library.
  const [draftPhrase, setDraftPhrase] = useState<Phrase | null>(null);
  const phrases = draftPhrase ? [...savedPhrases, draftPhrase] : savedPhrases;

  /**
   * Tapping a word on the photo:
   *  - word already in a phrase               → select that phrase
   *  - word right next to the selected phrase → add it to that phrase
   *  - any other word                         → start a new phrase with just that word
   */
  function handleWordTap(wordId: string) {
    const owner = savedPhrases.find((p) => p.wordIds.includes(wordId));
    if (owner) {
      setSelectedPhraseId(owner.id);
      return;
    }

    const selected = savedPhrases.find((p) => p.id === selectedPhraseId);
    if (selected && isNextTo(selected, wordId)) {
      const grown = buildPhraseFromWords(page.id, words, [...selected.wordIds, wordId], selected.source);
      // Keep the phrase's identity; the old translation no longer matches the longer text, so clear it.
      void savePhrase({ ...grown, id: selected.id, createdAt: selected.createdAt, translation: '' });
      return;
    }

    const created = buildPhraseFromWords(page.id, words, [wordId], 'manual');
    void savePhrase(created);
    setSelectedPhraseId(created.id);
  }

  function isNextTo(phrase: Phrase, wordId: string): boolean {
    const tapped = words.findIndex((w) => w.id === wordId);
    const indexes = phrase.wordIds.map((id) => words.findIndex((w) => w.id === id));
    return tapped === Math.min(...indexes) - 1 || tapped === Math.max(...indexes) + 1;
  }

  function handleSave(phraseId: string, changes: Pick<Phrase, 'text' | 'translation'>) {
    if (draftPhrase?.id === phraseId) {
      void savePhrase({ ...draftPhrase, ...changes });
      setDraftPhrase(null);
    } else {
      void updatePhrase(phraseId, changes);
    }
  }

  function handleDelete(phraseId: string) {
    if (draftPhrase?.id === phraseId) setDraftPhrase(null);
    else void deletePhrase(phraseId);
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
    setDraftPhrase(blank);
    setSelectedPhraseId(blank.id);
  }

  async function handleDeletePage() {
    const ok = window.confirm(`Delete “${page.title}” and its ${savedPhrases.length} phrases? This can’t be undone.`);
    if (!ok) return;
    await deletePage(page.id);
    navigate('/');
  }

  return (
    <>
      <div className={styles.header}>
        <Link to="/" className={styles.back}>
          ← Bibliothèque
        </Link>
        <EditableTitle title={page.title} onRename={(title) => void renamePage(page.id, title)} />
        <div className={styles.meta}>
          <StatusBadge status={page.status} />
          <span className="muted">Added {new Date(page.createdAt).toLocaleDateString()}</span>
        </div>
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
            imageUrl={imageUrl}
            width={page.width}
            height={page.height}
            words={words}
            phrases={phrases}
            selectedPhraseId={selectedPhraseId}
            showAllBoxes={showAllBoxes}
            zoomed={zoomed}
            onWordTap={handleWordTap}
          />
          <button className={`small danger ${styles.deleteButton}`} onClick={handleDeletePage}>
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
