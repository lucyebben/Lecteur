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
import { exportLibrary, importLibrary } from '../db/backup';
import { isOcrReadyForOffline } from '../pipeline/ocr/recognizeText';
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
          your library to another device or address: export here, import there. Importing only adds pages; pages
          already here are left as they are.
        </p>
        <BackupButtons />
      </section>

      <section className={styles.section}>
        <h2>Offline</h2>
        <OfflineStatus />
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

/** Export (share sheet on phones, a download elsewhere) and import (pick a backup file). */
function BackupButtons() {
  const [message, setMessage] = useState<string | null>(null);
  const [isWorking, setIsWorking] = useState(false);

  async function handleExport() {
    setIsWorking(true);
    setMessage(null);
    try {
      const file = await exportLibrary();
      // On phones, the share sheet is the dependable way to save a file ("Save to Files", AirDrop…).
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], title: file.name }).catch(() => {}); // cancelling isn't an error
      } else {
        const url = URL.createObjectURL(file);
        const link = Object.assign(document.createElement('a'), { href: url, download: file.name });
        link.click();
        setTimeout(() => URL.revokeObjectURL(url), 10_000);
      }
      setMessage(`Backup ready: ${file.name} (${(file.size / 1024 / 1024).toFixed(1)} MB).`);
    } catch (error) {
      setMessage(`Export failed: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setIsWorking(false);
    }
  }

  async function handleImport(file: File | undefined) {
    if (!file) return;
    setIsWorking(true);
    setMessage(null);
    try {
      const { added, skipped } = await importLibrary(file);
      setMessage(`Added ${added} ${added === 1 ? 'page' : 'pages'}${skipped ? `; ${skipped} already here, left as they are` : ''}.`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : String(error));
    } finally {
      setIsWorking(false);
    }
  }

  return (
    <>
      <div className={styles.buttons}>
        <button onClick={handleExport} disabled={isWorking}>
          Export library
        </button>
        <label className="button" aria-disabled={isWorking}>
          Import library
          <input
            type="file"
            accept="application/json,.json"
            hidden
            onChange={(e) => {
              void handleImport(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </label>
      </div>
      {message && <p className="muted">{message}</p>}
    </>
  );
}

/** Is this device ready to work without a connection? */
function OfflineStatus() {
  const [appSaved, setAppSaved] = useState<boolean | null>(null);
  const [ocrSaved, setOcrSaved] = useState<boolean | null>(null);

  useEffect(() => {
    // The service worker only exists in the built app (online, or `npm run preview`), not in `npm run dev`.
    navigator.serviceWorker?.getRegistration().then((r) => setAppSaved(Boolean(r?.active))) ?? setAppSaved(false);
    isOcrReadyForOffline().then(setOcrSaved);
  }, []);

  const mark = (value: boolean | null) => (value === null ? '…' : value ? '✓' : 'not yet');
  return (
    <>
      <p>
        Lecteur works without a connection once it has saved its files on this device. Only translation needs the
        internet; phrases found offline are translated automatically when you’re back online.
      </p>
      <p className="muted">App saved for offline use: {mark(appSaved)}</p>
      <p className="muted">Text recognition (OCR) saved for offline use: {mark(ocrSaved)}</p>
      {appSaved === false && (
        <p className="muted">(Offline use only works in the online app, not while running `npm run dev`.)</p>
      )}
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
      // Getting an answer at all means the password (if one is needed) was right — so: "c'est parti!"
      const { translations, deeplMs } = await requestTranslations(['c’est parti !'], 'Tout est prêt : c’est parti !');
      const total = Math.round(performance.now() - started);
      setResult(`Correct! “c’est parti !” → “${translations[0]}” in ${total} ms (DeepL ${deeplMs} ms, the rest ${total - deeplMs} ms)`);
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
