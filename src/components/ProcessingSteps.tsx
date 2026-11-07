// Shows the three pipeline steps (read text → find underlines → translate) and which are done,
// with the buttons that will run them.
import type { PageStatus } from '../types/models';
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

export default function ProcessingSteps({ status }: { status: PageStatus }) {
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
      {stepsDone < 2 && (
        <button className="primary small" onClick={() => comingSoon('Reading text and finding underlines', 3)}>
          Process page
        </button>
      )}
      {stepsDone === 2 && (
        <button className="primary small" onClick={() => comingSoon('Translation', 6)}>
          Translate phrases
        </button>
      )}
    </div>
  );
}
