// The map of the app: which URL shows which screen.
import { Route, Routes } from 'react-router';
import AppLayout from './components/AppLayout';
import BiblioView from './views/BiblioView';
import PageView from './views/PageView';
import VocabView from './views/VocabView';
import ReglosView from './views/ReglosView';
import NotFoundView from './views/NotFoundView';

export default function App() {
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
