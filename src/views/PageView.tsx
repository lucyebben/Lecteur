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
import ProcessingSteps, { type BusyState } from '../components/ProcessingSteps';
import StatusBadge from '../components/StatusBadge';
import {
  deletePage,
  deletePhrase,
  findPageUnderlines,
  readPageText,
  renamePage,
  savePhrase,
  updatePhrase,
} from '../db/libraryActions';
import { translatePagePhrases, translatePhrases } from '../db/translationActions';
import { useOcrWords, usePage, usePagePhoto, usePhrasesForPage, useUnderlineStrokes } from '../db/libraryHooks';
import type { OcrWord, Page, Phrase, StrokeSegment } from '../types/models';
import { createId } from '../utils/createId';
import { buildPhraseFromWords } from '../utils/phraseHelpers';
import { useObjectUrl } from '../utils/useObjectUrl';
import styles from './PageView.module.css';

export default function PageView() {
  const { pageId = '' } = useParams();
  const page = usePage(pageId);
  const words = useOcrWords(pageId);
  const phrases = usePhrasesForPage(pageId);
  const strokes = useUnderlineStrokes(pageId);

  if (page === undefined || words === undefined || phrases === undefined || strokes === undefined) {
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
  return <PageWorkspace key={page.id} page={page} words={words} savedPhrases={phrases} strokes={strokes} />;
}

interface PageWorkspaceProps {
  page: Page;
  words: OcrWord[];
  savedPhrases: Phrase[];
  strokes: StrokeSegment[];
}

function PageWorkspace({ page, words, savedPhrases, strokes }: PageWorkspaceProps) {
  const navigate = useNavigate();
  const imageUrl = useObjectUrl(usePagePhoto(page.id)?.image);
  const [selectedPhraseId, setSelectedPhraseId] = useState<string | null>(null);
  const [showAllBoxes, setShowAllBoxes] = useState(false);
  const [showStrokes, setShowStrokes] = useState(false);
  const [zoomed, setZoomed] = useState(false);
  const [busy, setBusy] = useState<BusyState | null>(null);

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
    const phrase = draftPhrase?.id === phraseId ? draftPhrase : savedPhrases.find((p) => p.id === phraseId);
    if (!phrase) return;
    const updated = { ...phrase, ...changes };
    const saved = draftPhrase?.id === phraseId ? savePhrase(updated) : updatePhrase(phraseId, changes);
    if (draftPhrase?.id === phraseId) setDraftPhrase(null);
    // English left empty: translate it in the background, as the edit box promises.
    if (!changes.translation) translatePhrases([updated], saved).catch((e) => console.warn('Translation:', e.message));
  }

  async function handleTranslate() {
    setBusy({ label: 'Translating', fraction: null });
    try {
      await translatePagePhrases(page.id);
    } catch (error) {
      window.alert(error instanceof Error ? error.message : String(error));
    } finally {
      setBusy(null);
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

  async function handleReadText() {
    setBusy({ label: 'Starting', fraction: 0 });
    try {
      const wordCount = await readPageText(page, setBusy);
      if (wordCount === 0) {
        window.alert('No text was found on this photo. Is it in focus, well lit, and the right way up?');
      } else {
        setShowAllBoxes(true); // show what OCR found, so you can judge how well it did
      }
    } catch (error) {
      window.alert(`Reading the text failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(null);
    }
  }

  async function handleFindUnderlines() {
    const detected = savedPhrases.filter((p) => p.source === 'detected').length;
    if (detected > 0) {
      const ok = window.confirm(
        `Find underlines again? This replaces the ${detected} phrases found automatically, including any edits ` +
          'to them. Phrases you added by hand are kept.',
      );
      if (!ok) return;
    }
    setBusy({ label: 'Looking for underlines', fraction: null });
    try {
      const count = await findPageUnderlines(page);
      setShowAllBoxes(false);
      setSelectedPhraseId(null);
      if (count === 0) window.alert('No underlined words were found on this page. You can still tap words to add them.');
    } catch (error) {
      window.alert(`Finding underlines failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(null);
    }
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
          ← Bibliotheque
        </Link>
        <EditableTitle title={page.title} onRename={(title) => void renamePage(page.id, title)} />
        <div className={styles.meta}>
          <StatusBadge status={page.status} />
          <span className="muted">Added {new Date(page.createdAt).toLocaleDateString()}</span>
        </div>
      </div>

      <div className={styles.workspace}>
        <div className={styles.photoColumn}>
          <ProcessingSteps
            status={page.status}
            busy={busy}
            strokesFound={strokes.length > 0}
            canReadAgain={savedPhrases.length === 0}
            onReadText={handleReadText}
            onFindUnderlines={handleFindUnderlines}
            untranslated={savedPhrases.filter((p) => p.text.trim() && !p.translation).length}
            onTranslate={handleTranslate}
          />
          <div className={styles.photoTools}>
            <div className={styles.toggles}>
              <label className={styles.toggle}>
                <input type="checkbox" checked={showAllBoxes} onChange={(e) => setShowAllBoxes(e.target.checked)} />
                Show all word boxes
              </label>
              {strokes.length > 0 && (
                <label className={styles.toggle}>
                  <input type="checkbox" checked={showStrokes} onChange={(e) => setShowStrokes(e.target.checked)} />
                  Show pencil strokes
                </label>
              )}
            </div>
            <button className="small" onClick={() => setZoomed(!zoomed)}>
              {zoomed ? 'Zoom out' : 'Zoom in'}
            </button>
          </div>
          {showAllBoxes && words.length > 0 && (
            <p className={styles.legend}>
              {words.length} words read. Red dashed outline = OCR wasn’t sure (tap and hold a box to see the word).
            </p>
          )}
          {showStrokes && strokes.length > 0 && (
            <p className={styles.legend}>
              {strokes.length} pencil strokes found, drawn in blue. Words count as underlined when a stroke runs under
              at least half of them.
            </p>
          )}
          <PagePhoto
            imageUrl={imageUrl}
            width={page.width}
            height={page.height}
            words={words}
            phrases={phrases}
            selectedPhraseId={selectedPhraseId}
            showAllBoxes={showAllBoxes}
            strokes={showStrokes ? strokes : []}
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
