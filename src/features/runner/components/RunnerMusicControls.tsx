import { Pressable, StyleSheet, Switch, Text, View } from 'react-native';
import { useLanguage } from '../../../app/providers/LanguageContext';
import { useMusic } from '../../../app/providers/MusicContext';
import { useSettings } from '../../../app/providers/SettingsContext';
import { colors, MIN_TOUCH_SIZE, radius, spacing } from '../../../shared/theme';
import { trackDisplayName } from '../../../services/music/musicTrack';
import {
  MUSIC_VOLUME_MAX,
  MUSIC_VOLUME_MIN,
  MUSIC_VOLUME_STEP,
} from '../../settings/settingsModel';

/**
 * In-runner music controls (2026-11-30).
 *
 * Deliberately ONE slim row without its own card: the runner screen has to keep
 * pause / skip / end reachable on a phone, so this only adds the height of one
 * control row. Title + current song on the left, volume and on/off on the right.
 */
export function RunnerMusicControls() {
  const { t } = useLanguage();
  const { settings, update } = useSettings();
  const { service } = useMusic();

  const current = service.getCurrentTrack();
  const percent = Math.round(settings.musicVolume * 100);
  const canDecrease = settings.musicVolume > MUSIC_VOLUME_MIN;
  const canIncrease = settings.musicVolume < MUSIC_VOLUME_MAX;

  const changeVolume = (direction: -1 | 1) => {
    const raw = settings.musicVolume + direction * MUSIC_VOLUME_STEP;
    const next = Math.min(
      MUSIC_VOLUME_MAX,
      Math.max(MUSIC_VOLUME_MIN, Math.round(raw * 10) / 10),
    );
    if (next !== settings.musicVolume) {
      void update({ musicVolume: next });
    }
  };

  const trackLabel = !settings.musicEnabled
    ? t('runner.musicOff')
    : current
      ? trackDisplayName(current)
      : t('runner.musicNotPlaying');

  return (
    <View style={styles.row}>
      <View style={styles.titleArea}>
        <Text style={styles.title} maxFontSizeMultiplier={1.4}>
          {t('runner.music')}
        </Text>
        <Text
          style={styles.track}
          maxFontSizeMultiplier={1.3}
          numberOfLines={1}
          testID="runner-music-track"
        >
          {trackLabel}
        </Text>
      </View>

      <Pressable
        testID="runner-music-volume-minus"
        onPress={() => changeVolume(-1)}
        disabled={!canDecrease}
        accessibilityRole="button"
        accessibilityLabel={`${t('runner.musicVolume')} ${t('common.minus')}`}
        style={({ pressed }) => [
          styles.stepButton,
          pressed ? styles.stepPressed : null,
          !canDecrease ? styles.stepDisabled : null,
        ]}
      >
        <Text style={styles.stepText} maxFontSizeMultiplier={1.3}>
          {t('common.minus')}
        </Text>
      </Pressable>
      <Text style={styles.percent} maxFontSizeMultiplier={1.4} testID="runner-music-volume-value">
        {`${percent}%`}
      </Text>
      <Pressable
        testID="runner-music-volume-plus"
        onPress={() => changeVolume(1)}
        disabled={!canIncrease}
        accessibilityRole="button"
        accessibilityLabel={`${t('runner.musicVolume')} ${t('common.plus')}`}
        style={({ pressed }) => [
          styles.stepButton,
          pressed ? styles.stepPressed : null,
          !canIncrease ? styles.stepDisabled : null,
        ]}
      >
        <Text style={styles.stepText} maxFontSizeMultiplier={1.3}>
          {t('common.plus')}
        </Text>
      </Pressable>

      <Switch
        value={settings.musicEnabled}
        onValueChange={(value) => {
          void update({ musicEnabled: value });
        }}
        trackColor={{ false: colors.border, true: colors.primary }}
        thumbColor={colors.text}
        accessibilityLabel={t('runner.music')}
        testID="runner-music-enabled"
      />
    </View>
  );
}

const styles = StyleSheet.create({
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  titleArea: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  track: {
    marginTop: 2,
    fontSize: 12,
    color: colors.textMuted,
  },
  stepButton: {
    width: MIN_TOUCH_SIZE,
    height: MIN_TOUCH_SIZE,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  stepPressed: {
    backgroundColor: colors.accentSoft,
  },
  stepDisabled: {
    opacity: 0.4,
  },
  stepText: {
    fontSize: 14,
    fontWeight: '700',
    color: colors.primary,
  },
  percent: {
    minWidth: 48,
    textAlign: 'center',
    fontSize: 14,
    fontWeight: '700',
    color: colors.text,
  },
});

