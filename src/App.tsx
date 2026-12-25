// The map of the app: which URL shows which screen.
import { useEffect } from 'react';
import { Route, Routes } from 'react-router';
import { translateAllPending } from './db/translationActions';
import { prepareOcrForOffline } from './pipeline/ocr/recognizeText';
import AppLayout from './components/AppLayout';
import BiblioView from './views/BiblioView';
import PageView from './views/PageView';
import VocabView from './views/VocabView';
import ReglosView from './views/ReglosView';
import NotFoundView from './views/NotFoundView';

export default function App() {
  useBackgroundUpkeep();
  return (
    <Routes>
      {/* AppLayout draws the header + navigation; the matching screen appears inside it. */}
      <Route element={<AppLayout />}>
        <Route index element={<BiblioView />} />
        <Route path="pages/:pageId" element={<PageView />} />
        <Route path="vocabulary" element={<VocabView />} />
        <Route path="settings" element={<ReglosView />} />
        <Route path="*" element={<NotFoundView />} />
      </Route>
    </Routes>
  );
}

/**
 * Background jobs that keep the app ready, with nothing shown on screen:
 *  - get OCR ready to work offline (once per device);
 *  - translate phrases that were found while offline — now, and whenever the device comes back online.
 */
function useBackgroundUpkeep() {
  useEffect(() => {
    prepareOcrForOffline();
    const translatePending = () =>
      translateAllPending().catch((error) => console.warn('Translating pending phrases:', error.message));
    translatePending();
    window.addEventListener('online', translatePending);
    return () => window.removeEventListener('online', translatePending);
  }, []);
}
