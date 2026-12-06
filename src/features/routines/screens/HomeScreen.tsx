import { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { useNavigation } from '../../../app/navigation/NavigationContext';
import { useServices } from '../../../app/providers/ServicesContext';
import { useSettings } from '../../../app/providers/SettingsContext';
import { useLanguage } from '../../../app/providers/LanguageContext';
import type { TrainingTypeInfo } from '../../../domain/statistics/history';
import { useSpeech } from '../../../app/providers/SpeechContext';
import { AppButton } from '../../../shared/components/AppButton';
import { EmptyState } from '../../../shared/components/Layout';
import { NoticeBanner } from '../../../shared/components/NoticeBanner';
import { Screen } from '../../../shared/components/Screen';
import { colors, spacing } from '../../../shared/theme';
import { ActiveSessionBanner } from '../../runner/components/ActiveSessionBanner';
import { StartConflictPrompt } from '../../runner/components/StartConflictPrompt';
import { useStartRoutine } from '../../runner/hooks/useStartRoutine';
import { RoutineCard } from '../components/RoutineCard';
import { LastTrainingCard } from '../components/LastTrainingCard';
import { groupRoutines } from '../services/routineGroups';
import { useRoutines } from '../hooks/useRoutines';
import { useLastTraining } from '../hooks/useLastTraining';

export function HomeScreen() {
  const navigation = useNavigation();
  const services = useServices();
  const { tts } = useSpeech();
  const { settings } = useSettings();
  const { language, t } = useLanguage();
  const { routines, activeSession, loading, error, refresh } = useRoutines(services);

  // 2026-12-06: one-line quick start for the routine trained last time.
  // A deleted routine has nothing to start, so the card stays hidden.
  const lastTraining = useLastTraining(services);
  const lastRoutine = useMemo(
    () =>
      lastTraining
        ? routines.find((routine) => routine.id === lastTraining.routineId) ?? null
        : null,
    [lastTraining, routines],
  );

  // Home groups follow the training-type table (TASK-021-F2), so Home and the
  // statistics page always agree. Read failure degrades to "every routine is
  // unclassified" instead of hiding the list.
  const [trainingTypes, setTrainingTypes] = useState<TrainingTypeInfo[]>([]);
  useEffect(() => {
    let cancelled = false;
    services.history
      .listTrainingTypes()
      .then((loaded) => {
        if (!cancelled) setTrainingTypes(loaded);
      })
      .catch(() => {
        if (!cancelled) setTrainingTypes([]);
      });
    return () => {
      cancelled = true;
    };
  }, [services]);

  const typeNames = useMemo(() => {
    const names: Record<string, string> = {};
    for (const type of trainingTypes) {
      names[type.typeId] = language === 'zh' ? type.nameZh : type.nameEn;
    }
    return names;
  }, [trainingTypes, language]);

  const routineGroups = useMemo(
    () => groupRoutines(routines, typeNames, t('stats.type.unclassified')),
    [routines, typeNames, t],
  );

  const openRunner = useCallback(() => navigation.navigate('Runner', undefined), [navigation]);
  const startFlow = useStartRoutine(services, tts, settings, openRunner);

  const openRoutine = useCallback(
    (routineId: string) => navigation.navigate('RoutineDetail', { routineId }),
    [navigation],
  );

  const startRoutine = useCallback(
    (routineId: string) => {
      void startFlow.start(routineId);
    },
    [startFlow],
  );

  const startFresh = useCallback(
    (routineId: string) => {
      void startFlow.startFresh(routineId);
    },
    [startFlow],
  );

  const continueSession = useCallback(() => {
    void startFlow.resume();
  }, [startFlow]);

  return (
    <Screen
      title={t('home.title')}
      showTitle={false}
      headerRight={
        <>
          <AppButton
            label={t('home.newRoutine')}
            variant="secondary"
            compact
            onPress={() => navigation.navigate('RoutineEditor', {})}
            testID="home-new-routine"
            style={styles.toolbarButton}
          />
          <AppButton
            label={t('home.historyStats')}
            variant="secondary"
            compact
            onPress={() => navigation.navigate('Stats', undefined)}
            testID="home-history-stats"
            style={styles.toolbarButton}
          />
          <AppButton
            label={t('home.actionLibrary')}
            variant="secondary"
            compact
            onPress={() => navigation.navigate('ActionLibrary', undefined)}
            testID="home-action-library"
            style={styles.toolbarButton}
          />
          <AppButton
            label={t('home.settings')}
            variant="secondary"
            compact
            onPress={() => navigation.navigate('Settings', undefined)}
            testID="home-settings"
            style={styles.toolbarButton}
          />
        </>
      }
    >
      {lastRoutine ? (
        <LastTrainingCard
          routineName={lastRoutine.name}
          busy={startFlow.state.status === 'busy'}
          onStart={() => startFresh(lastRoutine.id)}
        />
      ) : null}

      {error ? (
        <NoticeBanner
          tone="error"
          title={t('home.readError')}
          message={error}
          actionLabel={t('common.retry')}
          onAction={() => {
            void refresh();
          }}
        />
      ) : null}

      {startFlow.state.status === 'error' ? (
        <NoticeBanner
          tone="error"
          title={t('home.startError')}
          message={startFlow.state.message}
          actionLabel={t('common.gotIt')}
          onAction={startFlow.dismissError}
        />
      ) : null}

      {startFlow.state.status === 'conflict' ? (
        <StartConflictPrompt
          currentRoutineName={startFlow.state.currentRoutineName}
          onContinue={() => {
            void startFlow.continueCurrent();
          }}
          onReplace={() => {
            void startFlow.replaceCurrent();
          }}
          onCancel={startFlow.cancel}
          busy={false}
        />
      ) : null}

      {activeSession ? (
        <ActiveSessionBanner
          session={activeSession}
          onContinue={continueSession}
          busy={startFlow.state.status === 'busy'}
        />
      ) : null}

      {loading ? null : routines.length === 0 ? (
        <EmptyState
          title={t('home.noRoutines')}
          description={t('home.noRoutinesDesc')}
          actionLabel={t('home.newRoutine')}
          onAction={() => navigation.navigate('RoutineEditor', {})}
        />
      ) : (
        <View>
          <Text style={styles.groupCaption} maxFontSizeMultiplier={1.4}>
            {t('home.routineCount', { count: routines.length })}
          </Text>
          {routineGroups.map((group) => (
            <View key={group.key} testID={group.key}>
              <Text style={styles.groupCaption} maxFontSizeMultiplier={1.4}>
                {`${group.name} (${group.count})`}
              </Text>
              {group.routines.map((summary) => (
                <RoutineCard
                  key={summary.id}
                  summary={summary}
                  hasActiveSession={activeSession?.routineId === summary.id}
                  onOpen={() => openRoutine(summary.id)}
                  onStart={() => startRoutine(summary.id)}
                  badge={group.scene === 'CORE' ? summary.difficulty : undefined}
                  scene={group.scene}
                />
              ))}
            </View>
          ))}
        </View>
      )}
    </Screen>
  );
}

const styles = StyleSheet.create({
  toolbarButton: {
    flex: 1,
  },
  groupCaption: {
    marginTop: spacing.md,
    marginBottom: spacing.xs,
    fontSize: 13,
    fontWeight: '600',
    color: colors.textMuted,
  },
});
