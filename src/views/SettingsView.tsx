// Settings and housekeeping: translation info, storage use, and backup.
import { comingSoon } from '../utils/comingSoon';
import styles from './SettingsView.module.css';

export default function SettingsView() {
  return (
    <>
      <h1 className={styles.heading}>Settings</h1>

      <section className={styles.section}>
        <h2>Translation</h2>
        <p>
          Phrases are translated by DeepL through Lecteur’s small server function. Only the selected phrases and a
          few words of context are sent — never your photos. Translations are saved on this device, so you only
          need a connection the first time.
        </p>
        <p className="muted">Available in milestone 6.</p>
      </section>

      <section className={styles.section}>
        <h2>Storage</h2>
        <p>Everything — photos, text, and translations — is stored only on this device.</p>
        <p className="muted">Storage used: — (shown in milestone 2)</p>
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
    </>
  );
}
