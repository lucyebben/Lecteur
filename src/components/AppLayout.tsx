// The frame around every screen: the header, the navigation, and a slot (<Outlet />) for the screen itself.
//
// On a phone the navigation is a tab bar along the bottom (easy to reach with a thumb); on wider screens
// the same links sit in the header. One set of links, repositioned by CSS — see AppLayout.module.css.
import { Link, Outlet, useLocation } from 'react-router';
import styles from './AppLayout.module.css';

const NAV_ITEMS = [
  { to: '/', label: 'Library', isActive: (path: string) => path === '/' || path.startsWith('/pages') },
  { to: '/vocabulary', label: 'Vocabulary', isActive: (path: string) => path.startsWith('/vocabulary') },
  { to: '/settings', label: 'Settings', isActive: (path: string) => path.startsWith('/settings') },
];

export default function AppLayout() {
  const { pathname } = useLocation();

  return (
    <div className={styles.shell}>
      <header className={styles.header}>
        <Link to="/" className={styles.brand}>
          Lecteur
        </Link>
        <nav className={styles.nav}>
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className={item.isActive(pathname) ? `${styles.navLink} ${styles.active}` : styles.navLink}
            >
              {item.label}
            </Link>
          ))}
        </nav>
      </header>
      <main className={styles.main}>
        <Outlet />
      </main>
    </div>
  );
}
