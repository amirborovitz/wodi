import styles from './BottomNav.module.css';
import type { Screen } from '../../types';
import { SOCIAL_FEED_ON } from '../../config/features';

type NavScreen = 'home' | 'feed' | 'history' | 'profile';

interface BottomNavProps {
  currentScreen: Screen;
  onNavigate: (screen: NavScreen) => void;
  /** Docked on top of the tabs in the same surface — Today's composer. */
  accessory?: React.ReactNode;
}

interface NavItem {
  id: NavScreen;
  label: string;
  icon: React.ReactNode;
}

const allNavItems: NavItem[] = [
  {
    id: 'home',
    label: 'Today',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 9l9-7 9 7v11a2 2 0 01-2 2H5a2 2 0 01-2-2V9z" strokeLinecap="round" strokeLinejoin="round" />
        <path d="M9 22V12h6v10" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'feed',
    label: 'Feed',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M3 12h3.5L9 5l4 14 2.5-7H21" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
  {
    id: 'history',
    label: 'Gallery',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <rect x="3" y="3" width="8" height="8" rx="1.5" />
        <rect x="13" y="3" width="8" height="8" rx="1.5" />
        <rect x="3" y="13" width="8" height="8" rx="1.5" />
        <rect x="13" y="13" width="8" height="8" rx="1.5" />
      </svg>
    ),
  },
  {
    id: 'profile',
    label: 'Me',
    icon: (
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
        <path d="M20 21v-2a4 4 0 00-4-4H8a4 4 0 00-4 4v2" strokeLinecap="round" strokeLinejoin="round" />
        <circle cx="12" cy="7" r="4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    ),
  },
];

const navItems = allNavItems.filter((item) => item.id !== 'feed' || SOCIAL_FEED_ON);

export function BottomNav({ currentScreen, onNavigate, accessory }: BottomNavProps) {
  return (
    <nav className={accessory ? `${styles.nav} ${styles.navWithAccessory}` : styles.nav}>
      {accessory}
      <div className={styles.container}>
        {navItems.map((item) => {
          const isActive = currentScreen === item.id || (item.id === 'profile' && currentScreen === 'settings');
          return (
            <button
              key={item.id}
              className={`${styles.navItem} ${isActive ? styles.active : ''}`}
              onClick={() => onNavigate(item.id)}
            >
              <span className={styles.icon}>{item.icon}</span>
              <span className={styles.label}>{item.label}</span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
