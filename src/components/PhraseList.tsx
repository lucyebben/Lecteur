// The panel next to (or below) the photo: every phrase found on this page.
import type { Phrase } from '../types/models';
import PhraseCard from './PhraseCard';
import styles from './PhraseList.module.css';

interface PhraseListProps {
  phrases: Phrase[];
  hasText: boolean; // has OCR run on this page yet?
  selectedPhraseId: string | null;
  onSelect: (phraseId: string) => void;
  onSave: (phraseId: string, changes: Pick<Phrase, 'text' | 'translation'>) => void;
  onDelete: (phraseId: string) => void;
  onAdd: () => void;
}

export default function PhraseList(props: PhraseListProps) {
  const { phrases, hasText, selectedPhraseId, onSelect, onSave, onDelete, onAdd } = props;

  return (
    <section className={styles.panel}>
      <div className={styles.header}>
        <h2>Phrases ({phrases.length})</h2>
        <button className="small" onClick={onAdd}>
          + Add phrase
        </button>
      </div>

      {phrases.length === 0 && (
        <p className={styles.hint}>
          {hasText
            ? 'No underlined phrases found. Tap words on the photo to add them.'
            : 'This page hasn’t been processed yet. Press “Process page” to find the underlined words.'}
        </p>
      )}

      <ul className={styles.list}>
        {phrases.map((phrase) => (
          <PhraseCard
            key={phrase.id}
            phrase={phrase}
            isSelected={phrase.id === selectedPhraseId}
            onSelect={() => onSelect(phrase.id)}
            onSave={(changes) => onSave(phrase.id, changes)}
            onDelete={() => onDelete(phrase.id)}
          />
        ))}
      </ul>

      {hasText && phrases.length > 0 && (
        <p className={styles.hint}>
          Tip: tap a word on the photo to start a new phrase, then tap the next word to extend it.
        </p>
      )}
    </section>
  );
}
