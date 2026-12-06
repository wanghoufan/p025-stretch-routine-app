import { StyleSheet, Text, View } from 'react-native';
import { useLanguage } from '../../../app/providers/LanguageContext';
import { AppButton } from '../../../shared/components/AppButton';
import { Card } from '../../../shared/components/Layout';
import { localizedBuiltinName } from '../../../shared/builtinNames';
import { colors, spacing } from '../../../shared/theme';

/**
 * One-line "last training" card on Home (2026-12-06).
 *
 * Shows only the routine name and a 「快速开始」 button, as requested: small,
 * one row, at the very top. Pressing it starts a fresh session of that routine.
 */
export function LastTrainingCard({
  routineName,
  busy = false,
  onStart,
}: {
  routineName: string;
  busy?: boolean;
  onStart: () => void;
}) {
  const { language, t } = useLanguage();

  return (
    <Card style={styles.card}>
      <View style={styles.row}>
        <Text
          style={styles.label}
          maxFontSizeMultiplier={1.4}
          numberOfLines={1}
          testID="home-last-training-name"
        >
          {t('home.lastTraining', { name: localizedBuiltinName(routineName, language) })}
        </Text>
        <AppButton
          label={t('home.quickStart')}
          compact
          onPress={onStart}
          disabled={busy}
          testID="home-quick-start"
          style={styles.button}
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  card: {
    paddingVertical: spacing.sm,
    paddingHorizontal: spacing.md,
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  label: {
    flex: 1,
    minWidth: 0,
    fontSize: 15,
    fontWeight: '700',
    color: colors.text,
  },
  button: {
    paddingHorizontal: spacing.md,
  },
});
