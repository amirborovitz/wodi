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
import { TodayComposer } from './components/home/TodayComposer';
import { WrappedStoryScreen } from './components/recap/WrappedStoryScreen';
import { WeekDropPage } from './components/recap/WeekDropPage';
import type { Screen, PlannedWorkout } from './types';
import type { WorkoutWithStats } from './hooks/useWorkouts';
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
  const [selectedWorkout, setSelectedWorkout] = useState<WorkoutWithStats | null>(null);
  const [editingWorkout, setEditingWorkout] = useState<WorkoutWithStats | null>(null);
  const [workoutList, setWorkoutList] = useState<WorkoutWithStats[]>([]);
  const [navDir, setNavDir] = useState<'up' | 'down' | null>(null);
  const [workoutDetailOrigin, setWorkoutDetailOrigin] = useState<'home' | 'history'>('history');
  // Leaving a poster, the screen it was opened from slides back in from the left as the poster
  // slides away to the right. Read once, as that screen mounts.
  const [backFromPoster, setBackFromPoster] = useState(false);
  // A poster opened from the Wodi chat (a past workout it pointed at) sits ON TOP of the chat
  // rather than replacing it: the conversation lives in memory, so leaving the screen lost the
  // board, the game plan and every answer so far. Back closes the poster and the chat is as it was.
  const [posterOverChat, setPosterOverChat] = useState(false);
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
  const shownScreen = loading ? null : !user ? 'login' : needsOnboarding ? 'onboarding' : currentScreen;
  useEffect(() => {
    if (shownScreen) track('screen_view', { screen_name: shownScreen });
  }, [shownScreen]);

  const handleOpenRecap = (recapData: RecapData) => {
    recapSeen.markOpened(recapData.id);
    setPendingRecapData(recapData);
    setCurrentScreen('recap');
  };
  const handleEditWorkout = (workout: WorkoutWithStats) => {
    setPosterOverChat(false);
    setEditingWorkout(workout);
    setPendingImage(null);
    setShowRecentWorkoutsOnOpen(false);
    setStartInChat(false);
    setCurrentScreen('add-workout');
  };

  // A repaired workout goes straight back to its own poster. Home and Gallery unmount during the
  // edit and refetch on return, so only the two lists this screen owns need the fresh doc — the
  // swipe order comes from `workoutList`, and re-sorting is unnecessary since a repair can't
  // change the trained date (that's edited on the poster itself).
  const handleWorkoutUpdated = (workout: WorkoutWithStats) => {
    setSelectedWorkout(workout);
    setWorkoutList((prev) => prev.map((w) => (w.id === workout.id ? workout : w)));
    setEditingWorkout(null);
    setNavDir(null);
    setCurrentScreen('workout-detail');
  };

  // Today's ways in — shared by the Wodi message, the empty poster card and the docked composer.
  const openForm = (): void => {
    setEditingWorkout(null);
    setPendingImage(null);
    setPendingPlannedWorkout(null);
    setShowRecentWorkoutsOnOpen(false);
    setStartInChat(false);
    setCurrentScreen('add-workout');
  };

  /** The Wodi thread — with a board photo already sent, when given. */
  const openWodi = (photo: File | null = null): void => {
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

  // The poster of one workout, swiping through `workoutList` — on its own screen or over the chat.
  const renderPoster = (workout: WorkoutWithStats, onBack: () => void) => {
    const selectedIdx = workoutList.findIndex(w => w.id === workout.id);
    const enterFrom = navDir === 'up' ? 'bottom' : navDir === 'down' ? 'top' : undefined;
    return (
      <WorkoutScreen
        key={workout.id}
        mode="detail"
        enterFrom={enterFrom}
        workout={workout}
        justLogged={workout.id === justLoggedId}
        onBack={() => { setNavDir(null); onBack(); }}
        onEditWorkout={() => handleEditWorkout(workout)}
        onPrevWorkout={selectedIdx > 0 ? () => {
          setNavDir('down');
          setSelectedWorkout(workoutList[selectedIdx - 1]);
        } : undefined}
        onNextWorkout={selectedIdx < workoutList.length - 1 ? () => {
          setNavDir('up');
          setSelectedWorkout(workoutList[selectedIdx + 1]);
        } : undefined}
      />
    );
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
            onOpenWorkout={(workout, list, justLogged) => {
              setNavDir(null);
              setJustLoggedId(justLogged ? workout.id : null);
              setSelectedWorkout(workout);
              setWorkoutList(list);
              // Where an edit begun from this poster returns to, once the chat has given way to it.
              setWorkoutDetailOrigin('home');
              setPosterOverChat(true);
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
              setCurrentScreen(editingWorkout ? 'workout-detail' : 'home');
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
          {posterOverChat && selectedWorkout && (
            <div className={styles.posterOverChat}>
              {renderPoster(selectedWorkout, () => { setPosterOverChat(false); setJustLoggedId(null); })}
            </div>
          )}
          </>
        );
      case 'workout-detail': {
        return selectedWorkout ? (
          renderPoster(selectedWorkout, () => {
            setBackFromPoster(true);
            setCurrentScreen(workoutDetailOrigin);
          })
        ) : (
          <HistoryScreen
            onSelectWorkout={(workout, sortedList) => {
              setSelectedWorkout(workout);
              setWorkoutList(sortedList);
              setWorkoutDetailOrigin('history');
              setCurrentScreen('workout-detail');
            }}
          />
        );
      }
      case 'feed':
        return <FeedScreen />;
      case 'history':
        return (
          <HistoryScreen
            onSelectWorkout={(workout, sortedList) => {
              setNavDir(null);
              setSelectedWorkout(workout);
              setWorkoutList(sortedList);
              setWorkoutDetailOrigin('history');
              setCurrentScreen('workout-detail');
            }}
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
            onSelectWorkout={(workout, sortedList) => {
              setNavDir(null);
              setSelectedWorkout(workout);
              setWorkoutList(sortedList);
              setWorkoutDetailOrigin('home');
              setCurrentScreen('workout-detail');
            }}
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
          their own entrance (a poster sliding in, the chat) still do. The one entrance here is a
          slide, never a fade: the screen a poster was opened from, coming back as the poster leaves. */}
      <motion.div
        key={currentScreen}
        initial={backFromPoster ? { x: '-25%' } : false}
        animate={{ x: 0 }}
        transition={{ type: 'spring', stiffness: 380, damping: 38 }}
        onAnimationComplete={() => setBackFromPoster(false)}
      >
        {renderScreen()}
      </motion.div>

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
