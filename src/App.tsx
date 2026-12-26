import { useEffect, useReducer, useState } from 'react';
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
import { TodayComposer } from './components/home/TodayComposer';
import { WrappedStoryScreen } from './components/recap/WrappedStoryScreen';
import { WeekDropPage } from './components/recap/WeekDropPage';
import type { Screen, PlannedWorkout } from './types';
import type { WorkoutWithStats } from './hooks/useWorkouts';
import { initialPosterLayer, posterLayerReducer, type PosterOrigin } from './hooks/posterLayer';
import { useAppVersion } from './hooks/useAppVersion';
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
  const [currentScreen, setCurrentScreen] = useState<Screen>('home');
  const [homeRingsKey, setHomeRingsKey] = useState(0);
  const [pendingImage, setPendingImage] = useState<File | null>(null);
  // Add Workout opens on the Tell Wodi chat rather than the capture step.
  const [startInChat, setStartInChat] = useState(false);
  const [pendingPlannedWorkout, setPendingPlannedWorkout] = useState<PlannedWorkout | null>(null);
  // Where that board was opened from — Back from its chat returns there.
  const [plannedFromToday, setPlannedFromToday] = useState(false);
  // A fresh chat each time a board is left for later — the board it was on now waits in the thread.
  const [chatSession, setChatSession] = useState(0);
  const [showRecentWorkoutsOnOpen, setShowRecentWorkoutsOnOpen] = useState(false);
  const [editingWorkout, setEditingWorkout] = useState<WorkoutWithStats | null>(null);
  // A saved poster is a layer on top of the screen it was opened from (Today, the Gallery, the
  // chat), never a screen of its own: that screen stays mounted underneath, so putting the poster
  // away lands on it exactly as it was left — same scroll, nothing reloading, the chat's answers kept.
  const [poster, dispatchPoster] = useReducer(posterLayerReducer, initialPosterLayer);
  // The workout the chat just logged and opened as its celebration — its poster performs itself.
  const [justLoggedId, setJustLoggedId] = useState<string | null>(null);
  const [pendingRecapData, setPendingRecapData] = useState<RecapData | null>(null);
  // Installed from the home screen there is no browser chrome and so no reload
  // gesture; this is the app's only route onto a newer deploy.
  const { updateReady, applyUpdate } = useAppVersion();

  // Existing users without onboardingComplete field are treated as complete; only new users onboard.
  const needsOnboarding = user?.onboardingComplete === false;
  // The screen actually in front of them: a visitor who hasn't signed in is on the sign-in page, not
  // Home. Nothing is sent while the account is still loading.
  const shownScreen = loading ? null : !user ? 'login' : needsOnboarding ? 'onboarding'
    : poster.shown ? 'workout-detail' : currentScreen;
  useEffect(() => {
    if (shownScreen) track('screen_view', { screen_name: shownScreen });
  }, [shownScreen]);

  const handleOpenRecap = (recapData: RecapData) => {
    recapSeen.markOpened(recapData.id);
    setPendingRecapData(recapData);
    setCurrentScreen('recap');
  };
  const openPoster = (workout: WorkoutWithStats, origin: PosterOrigin): void => {
    dispatchPoster({ type: 'open', workout, origin });
  };
  const handleEditWorkout = (workout: WorkoutWithStats) => {
    dispatchPoster({ type: 'putAway' });
    setEditingWorkout(workout);
    setPendingImage(null);
    setShowRecentWorkoutsOnOpen(false);
    setStartInChat(false);
    setCurrentScreen('add-workout');
  };

  // A repaired workout goes straight back to its own poster, over the screen it was opened from.
  // Home and Gallery unmount during the edit and refetch on return, so only the poster needs the
  // fresh doc.
  const handleWorkoutUpdated = (workout: WorkoutWithStats) => {
    setEditingWorkout(null);
    setCurrentScreen(poster.origin);
    dispatchPoster({ type: 'reopen', workout });
  };

  // Today's ways in — shared by the Wodi message, the empty poster card and the docked composer.
  const openForm = (): void => {
    dispatchPoster({ type: 'close' });
    setEditingWorkout(null);
    setPendingImage(null);
    setPendingPlannedWorkout(null);
    setShowRecentWorkoutsOnOpen(false);
    setStartInChat(false);
    setCurrentScreen('add-workout');
  };

  /** The Wodi thread — with a board photo already sent, when given. */
  const openWodi = (photo: File | null = null): void => {
    dispatchPoster({ type: 'close' });
    setEditingWorkout(null);
    setPendingImage(photo);
    setPendingPlannedWorkout(null);
    setShowRecentWorkoutsOnOpen(false);
    setStartInChat(true);
    setCurrentScreen('add-workout');
  };

  // A tapped notification opens the thread; where nudges are on, this phone's push address stays fresh.
  usePushLink(() => openWodi(), Boolean(user) && !needsOnboarding);
  usePushDevice(user?.id ?? null);

  const handleLogPlannedWorkout = (planned: PlannedWorkout, fromToday: boolean) => {
    setPendingPlannedWorkout(planned);
    setPlannedFromToday(fromToday);
    setPendingImage(null);
    setShowRecentWorkoutsOnOpen(false);
    setStartInChat(false);
    setEditingWorkout(null);
    setCurrentScreen('add-workout');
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


  // Render current screen
  const renderScreen = () => {
    switch (currentScreen) {
      case 'add-workout':
        return (
          <AddWorkoutScreen
            // A parked board opened from the thread is a different chat: start it fresh. So is an
            // edit begun from a poster opened over the chat — the screen doesn't change for that.
            key={editingWorkout?.id ?? pendingPlannedWorkout?.id ?? `new-${chatSession}`}
            onOpenWorkout={(workout, justLogged) => {
              setJustLoggedId(justLogged ? workout.id : null);
              // An edit begun from this poster returns to Today, once the chat has given way to it.
              openPoster(workout, 'home');
            }}
            onOpenPlanned={(planned) => handleLogPlannedWorkout(planned, false)}
            onLeaveBoard={() => {
              setChatSession((n) => n + 1);
              openWodi();
            }}
            onBack={() => {
              setPendingImage(null);
              setShowRecentWorkoutsOnOpen(false);
              setStartInChat(false);
              setEditingWorkout(null);
              setPendingPlannedWorkout(null);
              if (editingWorkout) {
                setCurrentScreen(poster.origin);
                dispatchPoster({ type: 'reopen' });
              } else {
                setCurrentScreen('home');
              }
            }}
            // A saved board that was just logged is cleared by the save itself (clearWaitingBoard).
            onWorkoutCreated={() => {
              setPendingImage(null);
              setShowRecentWorkoutsOnOpen(false);
              setStartInChat(false);
              setEditingWorkout(null);
              setPendingPlannedWorkout(null);
              setHomeRingsKey((prev) => prev + 1);
              setCurrentScreen('home');
            }}
            onSavedForLater={() => {
              setPendingImage(null);
              setShowRecentWorkoutsOnOpen(false);
              setStartInChat(false);
              setEditingWorkout(null);
              setPendingPlannedWorkout(null);
              setCurrentScreen('home');
            }}
            onWorkoutUpdated={handleWorkoutUpdated}
            initialImage={pendingImage}
            showRecentOnOpen={showRecentWorkoutsOnOpen}
            editWorkout={editingWorkout}
            plannedWorkout={pendingPlannedWorkout}
            plannedFromToday={plannedFromToday}
            startInChat={startInChat}
          />
        );
      case 'feed':
        return <FeedScreen />;
      case 'history':
        return (
          <HistoryScreen
            onSelectWorkout={(workout) => openPoster(workout, 'history')}
          />
        );
      case 'profile':
        return (
          <ProfileScreen
            onNavigateToRecords={() => setCurrentScreen('records')}
            onNavigateToSettings={() => setCurrentScreen('settings')}
            onNavigateToProfile={() => setCurrentScreen('profile-settings')}
            onOpenHandoff={() => setCurrentScreen('handoff')}
            onOpenChase={() => setCurrentScreen('chase')}
            onOpenRecap={handleOpenRecap}
          />
        );
      case 'settings':
        return (
          <SettingsScreen
            onBack={() => setCurrentScreen('profile')}
            onNavigateToProfile={() => setCurrentScreen('profile-settings')}
            onSignOut={signOut}
            user={user}
          />
        );
      // Back goes to Me, not Settings: Me is where the pencil that opens this
      // lives, and Settings is now the side door rather than the way in.
      case 'profile-settings':
        return (
          <ProfileSettingsScreen
            onBack={() => setCurrentScreen('profile')}
            onOpenSettings={() => setCurrentScreen('settings')}
          />
        );
      case 'records':
        return (
          <RecordsScreen
            onBack={() => setCurrentScreen('profile')}
          />
        );
      case 'chase':
        return <ChaseScreen onBack={() => setCurrentScreen('profile')} />;
      case 'handoff':
        return <CoachHandoffScreen onBack={() => setCurrentScreen('profile')} />;
      case 'recap': {
        if (!pendingRecapData) return null;
        const closeRecap = () => { setPendingRecapData(null); setCurrentScreen('home'); };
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
            onOpenProfile={() => setCurrentScreen('profile')}
            onSelectWorkout={(workout) => openPoster(workout, 'home')}
            onLogPlannedWorkout={(planned) => handleLogPlannedWorkout(planned, true)}
            onOpenRecap={handleOpenRecap}
            onOpenFeed={SOCIAL_FEED_ON ? () => setCurrentScreen('feed') : undefined}
            onOpenGallery={() => setCurrentScreen('history')}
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

      {/* The saved poster, over the screen it was opened from. It rises in; pulled away, it fades
          off and that screen is simply there underneath, untouched. */}
      {poster.shown && poster.workout && (
        <motion.div
          className={styles.posterLayer}
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.28, ease: [0.2, 0.7, 0.3, 1] }}
        >
          <WorkoutScreen
            key={poster.workout.id}
            mode="detail"
            workout={poster.workout}
            justLogged={poster.workout.id === justLoggedId}
            onBack={() => { dispatchPoster({ type: 'close' }); setJustLoggedId(null); }}
            onEditWorkout={() => { if (poster.workout) handleEditWorkout(poster.workout); }}
          />
        </motion.div>
      )}

      {/* Bottom Navigation - only on main screens */}
      {showBottomNav && (
        <BottomNav
          currentScreen={currentScreen}
          onNavigate={(screen) => setCurrentScreen(screen)}
          accessory={currentScreen === 'home' ? (
            <TodayComposer
              onTellWodi={() => openWodi()}
              onPhoto={(file) => openWodi(file)}
            />
          ) : undefined}
        />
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
