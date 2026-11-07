// One phrase: the French in its context, the English, and Edit/Delete buttons.
// Tapping the card selects it, which highlights its words on the photo.
import { useState } from 'react';
import type { Phrase } from '../types/models';
import styles from './PhraseCard.module.css';

interface PhraseCardProps {
  phrase: Phrase;
  isSelected: boolean;
  onSelect: () => void;
  onSave: (changes: Pick<Phrase, 'text' | 'translation'>) => void;
  onDelete: () => void;
}

export default function PhraseCard({ phrase, isSelected, onSelect, onSave, onDelete }: PhraseCardProps) {
  // A phrase with no text was just added by hand, so open it straight into edit mode.
  const [isEditing, setIsEditing] = useState(phrase.text === '');
  const [draftText, setDraftText] = useState(phrase.text);
  const [draftTranslation, setDraftTranslation] = useState(phrase.translation);

  function startEditing() {
    setDraftText(phrase.text);
    setDraftTranslation(phrase.translation);
    setIsEditing(true);
  }

  function save() {
    if (draftText.trim() === '') return;
    onSave({ text: draftText.trim(), translation: draftTranslation.trim() });
    setIsEditing(false);
  }

  function cancel() {
    if (phrase.text === '') onDelete(); // cancelling a brand-new empty phrase removes it
    else setIsEditing(false);
  }

  const className = isSelected ? `${styles.card} ${styles.selected}` : styles.card;

  if (isEditing) {
    return (
      <li className={className}>
        <label className={styles.field}>
          French
          <input type="text" value={draftText} onChange={(e) => setDraftText(e.target.value)} autoFocus />
        </label>
        <label className={styles.field}>
          English
          <input
            type="text"
            value={draftTranslation}
            placeholder="Leave empty to translate automatically"
            onChange={(e) => setDraftTranslation(e.target.value)}
          />
        </label>
        <div className={styles.actions}>
          <button className="small" onClick={cancel}>
            Cancel
          </button>
          <button className="primary small" onClick={save} disabled={draftText.trim() === ''}>
            Save
          </button>
        </div>
      </li>
    );
  }

  return (
    <li className={className} onClick={onSelect}>
      <p className={styles.french}>{phrase.text}</p>
      {phrase.translation ? (
        <p className={styles.english}>{phrase.translation}</p>
      ) : (
        <p className={`${styles.english} muted`}>Not translated yet</p>
      )}
      {(phrase.contextBefore || phrase.contextAfter) && (
        <p className={styles.context}>
          {phrase.contextBefore && `…${phrase.contextBefore} `}
          <mark>{phrase.text}</mark>
          {phrase.contextAfter && ` ${phrase.contextAfter}…`}
        </p>
      )}
      <div className={styles.actions}>
        {phrase.source === 'manual' && <span className={styles.tag}>added by hand</span>}
        {/* stopPropagation: clicking a button shouldn't also count as clicking the card */}
        <button
          className="small"
          onClick={(e) => {
            e.stopPropagation();
            startEditing();
          }}
        >
          Edit
        </button>
        <button
          className="small danger"
          onClick={(e) => {
            e.stopPropagation();
            onDelete();
          }}
        >
          Delete
        </button>
      </div>
    </li>
  );
}
