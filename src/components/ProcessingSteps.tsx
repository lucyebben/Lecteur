// Shows the three pipeline steps (read text → find underlines → translate), which are done, the button
// for the next step, and a progress bar while a step is running.
import type { PageStatus } from '../types/models';
import type { OcrProgress } from '../pipeline/ocr/recognizeText';
import { comingSoon } from '../utils/comingSoon';
import styles from './ProcessingSteps.module.css';

// How many steps each status has completed.
const STEPS_DONE: Record<PageStatus, number> = {
  new: 0,
  'text-recognized': 1,
  'phrases-found': 2,
  translated: 3,
};

const STEP_NAMES = ['Read text', 'Find underlines', 'Translate'];

interface ProcessingStepsProps {
  status: PageStatus;
  progress: OcrProgress | null; // non-null while OCR is running
  onReadText: () => void;
}

export default function ProcessingSteps({ status, progress, onReadText }: ProcessingStepsProps) {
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

      {progress ? (
        <div className={styles.progress} role="status">
          <span>
            {progress.label}… {Math.round(progress.fraction * 100)}%
          </span>
          <progress value={progress.fraction} max={1} />
        </div>
      ) : (
        <>
          {stepsDone === 0 && (
            <button className="primary small" onClick={onReadText}>
              Read text
            </button>
          )}
          {stepsDone === 1 && (
            <button className="primary small" onClick={() => comingSoon('Finding underlines', 4)}>
              Find underlines
            </button>
          )}
          {stepsDone === 2 && (
            <button className="primary small" onClick={() => comingSoon('Translation', 6)}>
              Translate phrases
            </button>
          )}
        </>
      )}
    </div>
  );
}
