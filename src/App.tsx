import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { AuthProvider, useAuth } from './context/AuthContext';
import { LoginScreen } from './screens/LoginScreen';
import { HomeScreen } from './screens/HomeScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { FeedScreen } from './screens/FeedScreen';
import { ProfileScreen } from './screens/ProfileScreen';
import { AddWorkoutScreen } from './screens/AddWorkoutScreen';
import { WorkoutScreen } from './screens/WorkoutScreen';
import { OnboardingScreen } from './screens/OnboardingScreen';
import { RecordsScreen } from './screens/RecordsScreen';
import { ChaseScreen } from './screens/ChaseScreen';
import { CoachHandoffScreen } from './screens/CoachHandoffScreen';
import { SettingsScreen } from './screens/SettingsScreen';
import { ProfileSettingsScreen } from './components/settings';
import { BottomNav, UpdatePill } from './components/ui';
import { BoardPicker } from './components/ui/BoardPicker';
import { restingPlaceholder, type ChatStart } from './components/tellWodi/chatStart';
import { useBoardPicker } from './hooks/useBoardPicker';
import { useFirstTime } from './hooks/useFirstTime';
import { TodayComposer } from './components/home/TodayComposer';
import { WrappedStoryScreen } from './components/recap/WrappedStoryScreen';
import { WeekDropPage } from './components/recap/WeekDropPage';
import type { Screen, PlannedWorkout } from './types';
import type { WorkoutWithStats } from './hooks/useWorkouts';
import { useAppVersion } from './hooks/useAppVersion';
import { useScreenNav, type OpenPoster, type PosterOrigin } from './hooks/useScreenNav';
import { usePushDevice, usePushLink } from './hooks/useWodiNotifications';
import { useRecapSeen } from './hooks/useRecapSeen';
import type { RecapData } from './hooks/useRecapData';
import { track } from './services/analytics';
import './styles/variables.css';
import styles from './App.module.css';
import { SOCIAL_FEED_ON } from './config/features';

// Screens that show the bottom nav
const MAIN_SCREENS: Screen[] = ['home', 'feed', 'history', 'profile', 'settings'];

function AppContent() {
  const { user, loading, refreshUser, signOut } = useAuth();
  const recapSeen = useRecapSeen();
  // Screens and saved posters: one owner (useScreenNav), so where a poster opens and closes to
  // can't drift between the ways in.
  const [nav, dispatchNav] = useScreenNav();
  const currentScreen = nav.screen;
  const go = (screen: Screen): void => dispatchNav({ type: 'go', screen });
  const editingWorkout = nav.editing?.workout ?? null;
  const [homeRingsKey, setHomeRingsKey] = useState(0);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  // Add Workout opens on the Tell Wodi chat rather than the capture step, and with what: null = not the chat.
  const [chatStart, setChatStart] = useState<ChatStart | null>(null);
  const [pendingPlannedWorkout, setPendingPlannedWorkout] = useState<PlannedWorkout | null>(null);
  // Where that board was opened from — Back from its chat returns there.
  const [plannedFromToday, setPlannedFromToday] = useState(false);
  // A fresh chat each time a board is left for later — the board it was on now waits in the thread.
  const [chatSession, setChatSession] = useState(0);
  const [showRecentWorkoutsOnOpen, setShowRecentWorkoutsOnOpen] = useState(false);
  const [pendingRecapData, setPendingRecapData] = useState<RecapData | null>(null);
  // Installed from the home screen there is no browser chrome and so no reload
  // gesture; this is the app's only route onto a newer deploy.
  const { updateReady, applyUpdate } = useAppVersion();

  // Existing users without onboardingComplete field are treated as complete; only new users onboard.
  const needsOnboarding = user?.onboardingComplete === false;
  // The screen actually in front of them: a visitor who hasn't signed in is on the sign-in page, not
  // Home. Nothing is sent while the account is still loading.
  // A saved poster counts as its own screen ('workout-detail'), whichever screen it covers.
  const firstTime = useFirstTime(currentScreen === 'home' && !needsOnboarding);
  const isNew = firstTime.phase === 'first';
  const shownScreen = loading ? null : !user ? 'login' : needsOnboarding ? 'onboarding' : nav.poster ? 'workout-detail' : currentScreen;
  useEffect(() => {
    if (shownScreen) track('screen_view', { screen_name: shownScreen });
  }, [shownScreen]);

  const handleOpenRecap = (recapData: RecapData) => {
    recapSeen.markOpened(recapData.id);
    setPendingRecapData(recapData);
    go('recap');
  };
  const handleEditWorkout = () => {
    setPendingImage(null);
    setShowRecentWorkoutsOnOpen(false);
    setChatStart(null);
    dispatchNav({ type: 'editPoster' });
  };

  // A repaired workout goes straight back to its own poster. Home and Gallery unmount during the
  // edit and refetch on return, so only the poster needs the fresh doc.
  const handleWorkoutUpdated = (workout: WorkoutWithStats) => dispatchNav({ type: 'finishEdit', workout });

  // Today's ways in — shared by the Wodi message, the empty poster card and the docked composer.
  const openForm = (): void => {
    setPendingImage(null);
    setPendingPlannedWorkout(null);
    setShowRecentWorkoutsOnOpen(false);
    setChatStart(null);
    go('add-workout');
  };

  /** The Wodi thread — with a board photo already sent, words in the message box, or listening, when given. */
  const openWodi = (photo: File | null = null, start: ChatStart = {}): void => {
    setPendingImage(photo);
    setPendingPlannedWorkout(null);
    setShowRecentWorkoutsOnOpen(false);
    setChatStart(start);
    go('add-workout');
  };

  const boardPicker = useBoardPicker((file) => openWodi(file), isNew);

  // A tapped notification opens the thread; where nudges are on, this phone's push address stays fresh.
  usePushLink(() => openWodi(), Boolean(user) && !needsOnboarding);
  usePushDevice(user?.id ?? null);

  const handleLogPlannedWorkout = (planned: PlannedWorkout, fromToday: boolean) => {
    setPendingPlannedWorkout(planned);
    setPlannedFromToday(fromToday);
    setPendingImage(null);
    setShowRecentWorkoutsOnOpen(false);
    setChatStart(null);
    go('add-workout');
  };

  // Loading state
  if (loading) {
    return (
      <div className="loading-screen">
        <motion.div
          initial={{ opacity: 0, scale: 0.9 }}
          animate={{ opacity: 1, scale: 1 }}
          className="loading-content"
        >
          <img className="loading-logo" src="/wodi-mark.svg" alt="wodi" />
        </motion.div>
      </div>
    );
  }

  // Not authenticated
  if (!user) {
    return <LoginScreen />;
  }

  if (needsOnboarding) {
    return (
      <OnboardingScreen
        onComplete={() => {
          refreshUser();
        }}
      />
    );
  }

  // Check if we should show bottom nav
  const showBottomNav = MAIN_SCREENS.includes(currentScreen);

  // The poster on show, on top of the screen it was opened from.
  const renderPoster = (poster: OpenPoster) => (
    <WorkoutScreen
      key={poster.workout.id}
      mode="detail"
      workout={poster.workout}
      justLogged={poster.justLogged}
      onBack={() => dispatchNav({ type: 'closePoster' })}
      onEditWorkout={handleEditWorkout}
    />
  );
  const openPoster = (from: PosterOrigin) => (workout: WorkoutWithStats, justLogged?: boolean): void => {
    if (justLogged) firstTime.markLogged();
    dispatchNav({ type: 'openPoster', workout, from, justLogged });
  };

  // Render current screen
  const renderScreen = () => {
    switch (currentScreen) {
      case 'add-workout':
        return (
          <>
          <AddWorkoutScreen
            // A parked board opened from the thread is a different chat: start it fresh. So is an
            // edit begun from a poster opened over the chat — the screen doesn't change for that.
            key={editingWorkout?.id ?? pendingPlannedWorkout?.id ?? `new-${chatSession}`}
            onOpenWorkout={openPoster('chat')}
            onOpenPlanned={(planned) => handleLogPlannedWorkout(planned, false)}
            onLeaveBoard={() => {
              setChatSession((n) => n + 1);
              openWodi();
            }}
            onBack={() => {
              setPendingImage(null);
              setShowRecentWorkoutsOnOpen(false);
              setChatStart(null);
              setPendingPlannedWorkout(null);
              if (editingWorkout) dispatchNav({ type: 'finishEdit' });
              else go('home');
            }}
            // A saved board that was just logged is cleared by the save itself (clearWaitingBoard).
            onWorkoutCreated={() => {
              firstTime.markLogged();
              setPendingImage(null);
              setShowRecentWorkoutsOnOpen(false);
              setChatStart(null);
              setPendingPlannedWorkout(null);
              setHomeRingsKey((prev) => prev + 1);
              go('home');
            }}
            onSavedForLater={() => {
              setPendingImage(null);
              setShowRecentWorkoutsOnOpen(false);
              setChatStart(null);
              setPendingPlannedWorkout(null);
              go('home');
            }}
            onWorkoutUpdated={handleWorkoutUpdated}
            initialImage={pendingImage}
            showRecentOnOpen={showRecentWorkoutsOnOpen}
            editWorkout={editingWorkout}
            plannedWorkout={pendingPlannedWorkout}
            plannedFromToday={plannedFromToday}
            startWith={chatStart}
            isNew={isNew}
          />
          </>
        );
      case 'feed':
        return <FeedScreen />;
      case 'history':
        return (
          <HistoryScreen
            onSelectWorkout={openPoster('history')}
          />
        );
      case 'profile':
        return (
          <ProfileScreen
            onNavigateToRecords={() => go('records')}
            onNavigateToSettings={() => go('settings')}
            onNavigateToProfile={() => go('profile-settings')}
            onOpenHandoff={() => go('handoff')}
            onOpenChase={() => go('chase')}
            onOpenRecap={handleOpenRecap}
          />
        );
      case 'settings':
        return (
          <SettingsScreen
            onBack={() => go('profile')}
            onNavigateToProfile={() => go('profile-settings')}
            onSignOut={signOut}
            user={user}
          />
        );
      // Back goes to Me, not Settings: Me is where the pencil that opens this
      // lives, and Settings is now the side door rather than the way in.
      case 'profile-settings':
        return (
          <ProfileSettingsScreen
            onBack={() => go('profile')}
            onOpenSettings={() => go('settings')}
          />
        );
      case 'records':
        return (
          <RecordsScreen
            onBack={() => go('profile')}
          />
        );
      case 'chase':
        return <ChaseScreen onBack={() => go('profile')} />;
      case 'handoff':
        return <CoachHandoffScreen onBack={() => go('profile')} />;
      case 'recap': {
        if (!pendingRecapData) return null;
        const closeRecap = () => { setPendingRecapData(null); go('home'); };
        // One route, one pending recap — the scope decides which face renders it.
        // A week is too thin for the card deck, so it gets the single page instead.
        return pendingRecapData.scope === 'week' ? (
          <WeekDropPage data={pendingRecapData} onClose={closeRecap} />
        ) : (
          <WrappedStoryScreen data={pendingRecapData} onClose={closeRecap} />
        );
      }
      case 'home':
      default:
        return (
          <HomeScreen
            onAddWorkout={openForm}
            onOpenProfile={() => go('profile')}
            onSelectWorkout={openPoster('home')}
            onLogPlannedWorkout={(planned) => handleLogPlannedWorkout(planned, true)}
            onOpenRecap={handleOpenRecap}
            onOpenFeed={SOCIAL_FEED_ON ? () => go('feed') : undefined}
            onOpenGallery={() => go('history')}
            firstTime={firstTime.showTiles ? {
              onSnap: boardPicker.openCamera,
              onPickScreenshot: boardPicker.openLibrary,
              onSay: () => openWodi(null, { listen: true }),
              onHide: firstTime.hideTiles,
            } : undefined}
            checkingFirstTime={firstTime.phase === 'checking'}
            examplesDocked={firstTime.examples.length > 0}
            ringsKey={homeRingsKey}
          />
        );
    }
  };

  return (
    <>
      <UpdatePill visible={updateReady} onApply={applyUpdate} />

      {/* Screens switch in ONE step. A fade-out-then-fade-in ("wait") left a frame with no screen
          at all, and the docked nav + Today's composer — outside the fade — vanished before the
          old screen finished leaving: both read as a flicker on every tap. Screens that animate
          their own entrance (the chat) still do. */}
      <div key={currentScreen}>
        {renderScreen()}
      </div>

      {/* Bottom Navigation - only on main screens */}
      {showBottomNav && (
        <BottomNav
          currentScreen={currentScreen}
          onNavigate={(screen) => go(screen)}
          accessory={currentScreen === 'home' ? (
            <TodayComposer
              placeholder={restingPlaceholder(isNew)}
              examples={firstTime.examples}
              onExample={(draft) => openWodi(null, { draft })}
              onTellWodi={() => openWodi()}
              onSpeak={() => openWodi(null, { listen: true })}
              onCamera={boardPicker.openCamera}
              onLibrary={boardPicker.openLibrary}
            />
          ) : undefined}
        />
      )}
      {currentScreen === 'home' && <BoardPicker {...boardPicker.picker} />}

      {/* A saved poster sits ON TOP of the screen it was opened from — Today, the Gallery or the
          chat — and that screen stays mounted underneath, exactly as it was. Pulling the poster
          away fades it to show the real screen behind it; nothing reloads or jumps to the top. */}
      {nav.poster && (
        <div className={styles.posterOver}>
          {renderPoster(nav.poster)}
        </div>
      )}
    </>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;
