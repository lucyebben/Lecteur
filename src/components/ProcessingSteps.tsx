// Shows the three pipeline steps (read text → find underlines → translate), which are done, the buttons
// for the next step, and a progress bar while a step is running.
import type { PageStatus } from '../types/models';
import styles from './ProcessingSteps.module.css';

// How many steps each status has completed.
const STEPS_DONE: Record<PageStatus, number> = {
  new: 0,
  'text-recognized': 1,
  'phrases-found': 2,
  translated: 3,
};

const STEP_NAMES = ['Read text', 'Find underlines', 'Translate'];

/** What's running right now. `fraction` is null when we can't tell how far along it is. */
export interface BusyState {
  label: string;
  fraction: number | null;
}

interface ProcessingStepsProps {
  status: PageStatus;
  busy: BusyState | null;
  strokesFound: boolean; // has underline detection run on this page?
  canReadAgain: boolean; // re-reading is only safe while the page has no phrases (their words would change)
  untranslated: number; // phrases on the page without a translation yet
  onReadText: () => void;
  onFindUnderlines: () => void;
  onTranslate: () => void;
}

export default function ProcessingSteps(props: ProcessingStepsProps) {
  const { status, busy, strokesFound, canReadAgain, untranslated, onReadText, onFindUnderlines, onTranslate } = props;
  const stepsDone = STEPS_DONE[status];

  return (
    <div className={styles.bar}>
      <ol className={styles.steps}>
        {STEP_NAMES.map((name, i) => (
          <li key={name} className={i < stepsDone ? styles.done : undefined}>
            <span className={styles.marker}>{i < stepsDone ? '✓' : i + 1}</span>
            {name}
          </li>
        ))}
      </ol>

      {busy ? (
        <div className={styles.progress} role="status">
          <span>
            {busy.label}…{busy.fraction !== null && ` ${Math.round(busy.fraction * 100)}%`}
          </span>
          {/* A <progress> with no value shows an "in progress, can't say how long" animation. */}
          {busy.fraction !== null ? <progress value={busy.fraction} max={1} /> : <progress />}
        </div>
      ) : (
        <div className={styles.buttons}>
          {stepsDone === 0 && (
            <button className="primary small" onClick={onReadText}>
              Read text
            </button>
          )}
          {stepsDone === 1 && (
            <button className="primary small" onClick={onFindUnderlines}>
              {strokesFound ? 'Find underlines again' : 'Find underlines'}
            </button>
          )}
          {stepsDone === 1 && canReadAgain && (
            <button className="small" onClick={onReadText}>
              Read text again
            </button>
          )}
          {stepsDone >= 2 && untranslated > 0 && (
            <button className="primary small" onClick={onTranslate}>
              Translate {untranslated === 1 ? '1 phrase' : `${untranslated} phrases`}
            </button>
          )}
          {stepsDone >= 2 && (
            <button className="small" onClick={onFindUnderlines}>
              Find underlines again
            </button>
          )}
        </div>
      )}
    </div>
  );
}
