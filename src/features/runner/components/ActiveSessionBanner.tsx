import { StyleSheet, Text, View } from 'react-native';
import type { ActiveSessionSummary } from '../../routines/hooks/useRoutines';
import { AppButton } from '../../../shared/components/AppButton';
import { Card } from '../../../shared/components/Layout';
import { colors, fontSizes, spacing } from '../../../shared/theme';
import { localizedBuiltinName } from '../../../shared/builtinNames';
import { useLanguage } from '../../../app/providers/LanguageContext';

export function ActiveSessionBanner({
  session,
  onContinue,
  busy = false,
}: {
  session: ActiveSessionSummary;
  onContinue: () => void;
  busy?: boolean;
}) {
  const { language, t } = useLanguage();

  return (
    <View testID="home-active-session-banner">
      <Card style={styles.card}>
        <View style={styles.row}>
          <View style={styles.info}>
            <Text style={styles.label} maxFontSizeMultiplier={1.5} numberOfLines={1}>
              {t('home.sessionActive')}
            </Text>
            <Text
              style={styles.name}
              maxFontSizeMultiplier={1.5}
              numberOfLines={1}
              accessibilityRole="header"
              testID="home-active-session-name"
            >
              {localizedBuiltinName(session.routineName, language)}
            </Text>
            <Text style={styles.meta} maxFontSizeMultiplier={1.5} numberOfLines={1}>
              {t('session.stepCount', { count: session.stepCount })}
            </Text>
          </View>
          <AppButton
            label={t('session.continue')}
            compact
            onPress={onContinue}
            disabled={busy}
            testID="home-continue-session"
            accessibilityHint={t('session.continue')}
          />
        </View>
      </Card>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    borderColor: colors.primary,
    paddingVertical: spacing.sm,
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: spacing.sm,
  },
  info: {
    flex: 1,
    minWidth: 0,
  },
  label: {
    fontSize: fontSizes.meta,
    fontWeight: '700',
    color: colors.primary,
  },
  name: {
    marginTop: 2,
    fontSize: 16,
    fontWeight: '700',
    color: colors.text,
  },
  meta: {
    marginTop: spacing.xs,
    fontSize: fontSizes.meta,
    color: colors.textMuted,
  },

});
