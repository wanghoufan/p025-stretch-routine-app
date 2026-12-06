import { useSyncExternalStore } from "react";
import { Pressable, StyleSheet, Switch, Text, View } from "react-native";
import { useLanguage } from "../../../app/providers/LanguageContext";
import { useMusic } from "../../../app/providers/MusicContext";
import { useSettings } from "../../../app/providers/SettingsContext";
import { colors, MIN_TOUCH_SIZE, radius, spacing } from "../../../shared/theme";
import { trackDisplayName } from "../../../services/music/musicTrack";
import {
  MUSIC_VOLUME_MAX,
  MUSIC_VOLUME_MIN,
  MUSIC_VOLUME_STEP,
} from "../../settings/settingsModel";

/**
 * In-runner music controls (2026-11-30, skip row 2026-12-06).
 *
 * Deliberately slim and card-less: the runner screen has to keep pause / skip /
 * end reachable on a phone. Two rows are used:
 * - row 1: title + current song on the left, on/off on the right;
 * - row 2: 上一首 / 2/6 / 下一首 on the left, volume −/+ on the right.
 *
 * The position comes from `useSyncExternalStore`, so an automatic advance
 * (native playlist looping) refreshes the song name and the 2/6 counter even
 * when nothing else re-renders the screen.
 */
export function RunnerMusicControls() {
  const { t } = useLanguage();
  const { settings, update } = useSettings();
  const { service } = useMusic();

  // Subscribe to the service so auto-advances and manual skips re-render.
  useSyncExternalStore(
    service.subscribe,
    service.getVersion,
    service.getVersion,
  );

  const current = service.getCurrentTrack();
  const trackCount = service.getTrackCount();
  const currentIndex = service.getCurrentIndex();
  const canSkip = settings.musicEnabled && trackCount > 1;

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
    ? t("runner.musicOff")
    : current
      ? trackDisplayName(current)
      : t("runner.musicNotPlaying");

  return (
    <View style={styles.container}>
      <View style={styles.row}>
        <View style={styles.titleArea}>
          <Text style={styles.title} maxFontSizeMultiplier={1.4}>
            {t("runner.music")}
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

        <Switch
          value={settings.musicEnabled}
          onValueChange={(value) => {
            void update({ musicEnabled: value });
          }}
          trackColor={{ false: colors.border, true: colors.primary }}
          thumbColor={colors.text}
          accessibilityLabel={t("runner.music")}
          testID="runner-music-enabled"
        />
      </View>

      <View style={styles.skipRow}>
        <Pressable
          testID="runner-music-previous"
          onPress={() => service.previous()}
          disabled={!canSkip}
          accessibilityRole="button"
          accessibilityLabel={t("runner.musicPrevious")}
          accessibilityState={{ disabled: !canSkip }}
          style={({ pressed }) => [
            styles.skipButton,
            pressed && canSkip ? styles.stepPressed : null,
            !canSkip ? styles.stepDisabled : null,
          ]}
        >
          <Text
            style={styles.skipText}
            maxFontSizeMultiplier={1.3}
            numberOfLines={1}
          >
            {t("runner.musicPrevious")}
          </Text>
        </Pressable>

        <Text
          style={styles.position}
          maxFontSizeMultiplier={1.3}
          testID="runner-music-position"
        >
          {trackCount > 0
            ? t("runner.musicPosition", {
                index: currentIndex + 1,
                count: trackCount,
              })
            : "—"}
        </Text>

        <Pressable
          testID="runner-music-next"
          onPress={() => service.next()}
          disabled={!canSkip}
          accessibilityRole="button"
          accessibilityLabel={t("runner.musicNext")}
          accessibilityState={{ disabled: !canSkip }}
          style={({ pressed }) => [
            styles.skipButton,
            pressed && canSkip ? styles.stepPressed : null,
            !canSkip ? styles.stepDisabled : null,
          ]}
        >
          <Text
            style={styles.skipText}
            maxFontSizeMultiplier={1.3}
            numberOfLines={1}
          >
            {t("runner.musicNext")}
          </Text>
        </Pressable>

        <View style={styles.volumeGroup}>
          <Pressable
            testID="runner-music-volume-minus"
            onPress={() => changeVolume(-1)}
            disabled={!canDecrease}
            accessibilityRole="button"
            accessibilityLabel={`${t("runner.musicVolume")} ${t("common.minus")}`}
            style={({ pressed }) => [
              styles.stepButton,
              pressed ? styles.stepPressed : null,
              !canDecrease ? styles.stepDisabled : null,
            ]}
          >
            <Text style={styles.stepText} maxFontSizeMultiplier={1.3}>
              {t("common.minus")}
            </Text>
          </Pressable>
          <Text
            style={styles.percent}
            maxFontSizeMultiplier={1.3}
            testID="runner-music-volume-value"
          >
            {`${percent}%`}
          </Text>
          <Pressable
            testID="runner-music-volume-plus"
            onPress={() => changeVolume(1)}
            disabled={!canIncrease}
            accessibilityRole="button"
            accessibilityLabel={`${t("runner.musicVolume")} ${t("common.plus")}`}
            style={({ pressed }) => [
              styles.stepButton,
              pressed ? styles.stepPressed : null,
              !canIncrease ? styles.stepDisabled : null,
            ]}
          >
            <Text style={styles.stepText} maxFontSizeMultiplier={1.3}>
              {t("common.plus")}
            </Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
    borderTopWidth: 1,
    borderTopColor: colors.border,
  },
  row: {
    flexDirection: "row",
    alignItems: "center",
    gap: spacing.sm,
  },
  titleArea: {
    flex: 1,
    minWidth: 0,
  },
  title: {
    fontSize: 15,
    fontWeight: "700",
    color: colors.text,
  },
  track: {
    marginTop: 2,
    fontSize: 12,
    color: colors.textMuted,
  },
  skipRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 6,
    marginTop: spacing.sm,
  },
  // 单行放下 6 件（2026-12-06）：靠「上首/下首」「7 / 46」短文案 + 小内边距
  // 把总宽压到约 430px，OPPO 的系统大字号也不再撞车。
  skipButton: {
    minHeight: MIN_TOUCH_SIZE,
    paddingHorizontal: 8,
    minWidth: 0,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  skipText: {
    fontSize: 13,
    fontWeight: "700",
    color: colors.primary,
  },
  position: {
    minWidth: 34,
    textAlign: "center",
    fontSize: 12,
    fontWeight: "600",
    color: colors.textMuted,
    fontVariant: ["tabular-nums"],
  },
  volumeGroup: {
    flex: 1,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "flex-end",
    gap: spacing.xs,
  },
  stepButton: {
    width: 38,
    height: MIN_TOUCH_SIZE,
    borderRadius: radius.sm,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    alignItems: "center",
    justifyContent: "center",
  },
  stepPressed: {
    backgroundColor: colors.accentSoft,
  },
  stepDisabled: {
    opacity: 0.4,
  },
  stepText: {
    fontSize: 14,
    fontWeight: "700",
    color: colors.primary,
  },
  percent: {
    minWidth: 34,
    textAlign: "center",
    fontSize: 13,
    fontWeight: "700",
    color: colors.text,
  },
});
