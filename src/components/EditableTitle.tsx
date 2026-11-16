// A page title with a "Rename" button that turns it into a text field.
import { useState, type FormEvent } from 'react';
import styles from './EditableTitle.module.css';

interface EditableTitleProps {
  title: string;
  onRename: (newTitle: string) => void;
}

export default function EditableTitle({ title, onRename }: EditableTitleProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [draft, setDraft] = useState(title);

  function startEditing() {
    setDraft(title);
    setIsEditing(true);
  }

  // Using a <form> means pressing Enter (or "Go" on the iPhone keyboard) saves.
  function save(event: FormEvent) {
    event.preventDefault();
    if (draft.trim()) onRename(draft.trim());
    setIsEditing(false);
  }

  if (isEditing) {
    return (
      <form className={styles.form} onSubmit={save}>
        <input type="text" value={draft} onChange={(e) => setDraft(e.target.value)} autoFocus />
        <button type="button" className="small" onClick={() => setIsEditing(false)}>
          Cancel
        </button>
        <button type="submit" className="primary small" disabled={!draft.trim()}>
          Save
        </button>
      </form>
    );
  }

  return (
    <div className={styles.row}>
      <h1>{title}</h1>
      <button className="small" onClick={startEditing}>
        Rename
      </button>
    </div>
  );
}
