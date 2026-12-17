// Settings and housekeeping: translation info, storage use, backup, and sample pages.
import { useEffect, useState } from 'react';
import { usePages } from '../db/libraryHooks';
import { requestPersistentStorage } from '../db/libraryActions';
import {
  getTranslationPassword,
  requestTranslations,
  setTranslationPassword,
} from '../pipeline/translate/requestTranslations';
import { addSamplePages } from '../samples/samplePages';
import { comingSoon } from '../utils/comingSoon';
import styles from './ReglosView.module.css';

export default function ReglosView() {
  const pages = usePages(); // re-checking storage whenever the page list changes keeps the numbers current
  const storage = useStorageInfo(pages?.length);
  const [isLoadingSamples, setIsLoadingSamples] = useState(false);

  async function handleLoadSamples() {
    setIsLoadingSamples(true);
    try {
      await addSamplePages();
    } finally {
      setIsLoadingSamples(false);
    }
  }

  return (
    <>
      <h1 className={styles.heading}>Reglages</h1>

      <section className={styles.section}>
        <h2>Translation</h2>
        <p>
          Phrases are translated by DeepL through Lecteur’s small server function. Only the selected phrases and a
          few words of context are sent — never your photos. Translations are saved on this device, so you only
          need a connection the first time.
        </p>
        <TranslationPassword />
        <TranslationTest />
      </section>

      <section className={styles.section}>
        <h2>Storage</h2>
        <p>Everything — photos, text, and translations — is stored only on this device.</p>
        <p className="muted">
          {pages ? `${pages.length} ${pages.length === 1 ? 'page' : 'pages'}` : '…'}
          {storage.usedBytes !== undefined && ` · ${formatMegabytes(storage.usedBytes)} used`}
        </p>
        <p className="muted">
          Protected from automatic cleanup:{' '}
          {storage.persisted === undefined ? 'unknown' : storage.persisted ? 'yes' : 'not yet'}
        </p>
        {storage.persisted === false && (
          <button className="small" onClick={() => void requestPersistentStorage().then(storage.refresh)}>
            Ask for protection
          </button>
        )}
      </section>

      <section className={styles.section}>
        <h2>Backup</h2>
        <p>
          Since your library lives only on this device, export a backup now and then. You can also use it to move
          your library to another device.
        </p>
        <div className={styles.buttons}>
          <button onClick={() => comingSoon('Export', 7)}>Export library</button>
          <button onClick={() => comingSoon('Import', 7)}>Import library</button>
        </div>
      </section>

      <section className={styles.section}>
        <h2>Sample pages</h2>
        <p>
          Adds three made-up pages with underlines already found, for trying the app out. Loading them again resets
          them. Delete them like any other page.
        </p>
        <button onClick={handleLoadSamples} disabled={isLoadingSamples}>
          {isLoadingSamples ? 'Loading…' : 'Load sample pages'}
        </button>
      </section>
    </>
  );
}

/**
 * The online app's translation function asks for a password, so strangers can't use up the DeepL allowance.
 * Type it once per device; it's remembered in this browser.
 */
function TranslationPassword() {
  const [password, setPassword] = useState(getTranslationPassword);
  const [saved, setSaved] = useState(false);
  return (
    <form
      className={styles.password}
      onSubmit={(e) => {
        e.preventDefault();
        setTranslationPassword(password.trim());
        setSaved(true);
      }}
    >
      <label>
        Translation password <span className="muted">(only for the online app)</span>
        <input
          type="password"
          value={password}
          autoComplete="current-password"
          onChange={(e) => {
            setPassword(e.target.value);
            setSaved(false);
          }}
        />
      </label>
      <button type="submit" className="small">
        {saved ? 'Saved' : 'Save'}
      </button>
    </form>
  );
}

/**
 * "Test translation": sends one phrase and shows the answer and how long it took — split into DeepL's own time
 * and everything else (the trip from this device to the server function and back, and waking the function up).
 */
function TranslationTest() {
  const [result, setResult] = useState<string | null>(null);
  const [isTesting, setIsTesting] = useState(false);

  async function test() {
    setIsTesting(true);
    setResult(null);
    const started = performance.now();
    try {
      const { translations, deeplMs } = await requestTranslations(
        ['pas d’affolement'],
        'L’opinion publique, c’est sacré : pas d’affolement, surtout pas d’affolement.',
      );
      const total = Math.round(performance.now() - started);
      setResult(`“pas d’affolement” → “${translations[0]}” in ${total} ms (DeepL ${deeplMs} ms, the rest ${total - deeplMs} ms)`);
    } catch (error) {
      setResult(error instanceof Error ? error.message : String(error));
    } finally {
      setIsTesting(false);
    }
  }

  return (
    <>
      <button className="small" onClick={test} disabled={isTesting}>
        {isTesting ? 'Testing…' : 'Test translation'}
      </button>
      {result && <p className="muted">{result}</p>}
    </>
  );
}

/**
 * Asks the browser how much space we're using and whether our data is protected from automatic cleanup.
 * (Browsers may delete a site's stored data when the device runs low on space, unless it's "persisted".)
 */
function useStorageInfo(recheckWhenThisChanges: unknown) {
  const [usedBytes, setUsedBytes] = useState<number>();
  const [persisted, setPersisted] = useState<boolean>();
  const [refreshCount, setRefreshCount] = useState(0);

  useEffect(() => {
    if (!navigator.storage) return;
    navigator.storage.estimate().then((estimate) => setUsedBytes(estimate.usage));
    navigator.storage.persisted?.().then(setPersisted);
  }, [recheckWhenThisChanges, refreshCount]);

  return { usedBytes, persisted, refresh: () => setRefreshCount((n) => n + 1) };
}

function formatMegabytes(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}
