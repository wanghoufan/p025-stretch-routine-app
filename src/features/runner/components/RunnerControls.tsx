import { StyleSheet, View } from 'react-native';
import { useLanguage } from '../../../app/providers/LanguageContext';
import { AppButton } from '../../../shared/components/AppButton';
import { spacing } from '../../../shared/theme';

/**
 * Playback controls (T053, FR-021..FR-025).
 *
 * Every control updates authoritative runner state; none of them just nudges a
 * visual counter (Constitution X). All copy goes through the i18n dictionary
 * (TASK-021-B4, HD-7) so a language switch takes effect immediately.
 *
 * 2026-12-06: the 「+10 秒」 button was removed — next to 「上一个」 it read as a
 * second navigation control and made the row ambiguous. 「跳过」 was renamed
 * 「下一个」 with the same behaviour.
 */
export function RunnerControls({
  isPaused,
  canGoPrevious,
  canRestartStep,
  onPrevious,
  onTogglePause,
  onRestart,
  onSkip,
  onEnd,
}: {
  isPaused: boolean;
  canGoPrevious: boolean;
  canRestartStep: boolean;
  onPrevious: () => void;
  onTogglePause: () => void;
  /** 「重来」: restart the current action from 0:00. */
  onRestart: () => void;
  /** 「下一个」: end this step now and move on. */
  onSkip: () => void;
  onEnd: () => void;
}) {
  const { t } = useLanguage();

  return (
    <View>
      <View style={styles.row}>
        <AppButton
          label={isPaused ? t('runner.resume') : t('runner.pause')}
          onPress={onTogglePause}
          compact
          testID="runner-pause"
          accessibilityHint={isPaused ? t('runner.hint.resume') : t('runner.hint.pause')}
          style={styles.rowItem}
        />
        <AppButton
          label={t('runner.previous')}
          variant="secondary"
          onPress={onPrevious}
          disabled={!canGoPrevious}
          compact
          testID="runner-previous"
          accessibilityHint={canGoPrevious ? t('runner.hint.previous') : t('runner.hint.firstStep')}
          style={styles.rowItem}
        />
        <AppButton
          label={t('runner.restart')}
          variant="secondary"
          onPress={onRestart}
          disabled={!canRestartStep}
          compact
          testID="runner-restart"
          accessibilityHint={t('runner.hint.restart')}
          style={styles.rowItem}
        />
        <AppButton
          label={t('runner.next')}
          variant="secondary"
          onPress={onSkip}
          compact
          testID="runner-next"
          accessibilityHint={t('runner.hint.next')}
          style={styles.rowItem}
        />
      </View>
      <AppButton
        label={t('runner.end')}
        variant="danger"
        compact
        onPress={onEnd}
        testID="runner-end"
        accessibilityHint={t('runner.hint.end')}
        style={styles.end}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  rowItem: {
    flex: 1,
  },
  row: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: spacing.sm,
    alignItems: 'stretch',
  },
  end: {
    marginTop: spacing.sm,
    alignSelf: 'center',
    paddingHorizontal: spacing.xl,
  },
});
