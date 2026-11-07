// The map of the app: which URL shows which screen.
import { Route, Routes } from 'react-router';
import AppLayout from './components/AppLayout';
import LibraryView from './views/LibraryView';
import PageView from './views/PageView';
import VocabularyView from './views/VocabularyView';
import SettingsView from './views/SettingsView';
import NotFoundView from './views/NotFoundView';

export default function App() {
  return (
    <Routes>
      {/* AppLayout draws the header + navigation; the matching screen appears inside it. */}
      <Route element={<AppLayout />}>
        <Route index element={<LibraryView />} />
        <Route path="pages/:pageId" element={<PageView />} />
        <Route path="vocabulary" element={<VocabularyView />} />
        <Route path="settings" element={<SettingsView />} />
        <Route path="*" element={<NotFoundView />} />
      </Route>
    </Routes>
  );
}
