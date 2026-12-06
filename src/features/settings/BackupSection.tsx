import { useCallback, useEffect, useState } from 'react';
import { Alert, StyleSheet, Text, View, type AlertButton } from 'react-native';
import { useServices } from '../../app/providers/ServicesContext';
import { useSettings } from '../../app/providers/SettingsContext';
import { useLanguage } from '../../app/providers/LanguageContext';
import {
  applySnapshot,
  collectSnapshot,
  parseSnapshot,
  type BackupSnapshot,
} from '../../services/backup/backupSnapshot';
import {
  backupFileName,
  listLocalBackups,
  readBackupFile,
  shareBackupFile,
  writeBackupFile,
  type LocalBackupFile,
} from '../../services/backup/backupFiles';
import { AppButton } from '../../shared/components/AppButton';
import { Card, SectionTitle } from '../../shared/components/Layout';
import { NoticeBanner } from '../../shared/components/NoticeBanner';
import { colors, spacing } from '../../shared/theme';

type Busy = 'export' | 'import' | null;

/**
 * 数据备份与迁移 (2026-12-03).
 *
 * One tap exports every routine, action, training type and setting into a JSON
 * file; the same file restores onto another install by additive merge (nothing
 * is ever deleted or overwritten). This is the offline path the user asked for
 * before any cloud database exists.
 */
export function BackupSection() {
  const services = useServices();
  const { update } = useSettings();
  const { t } = useLanguage();
  const [busy, setBusy] = useState<Busy>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [localBackups, setLocalBackups] = useState<LocalBackupFile[]>([]);
  const [exportedUri, setExportedUri] = useState<string | null>(null);

  const refreshLocal = useCallback(async () => {
    try {
      setLocalBackups(await listLocalBackups());
    } catch {
      setLocalBackups([]);
    }
  }, []);

  useEffect(() => {
    void refreshLocal();
  }, [refreshLocal]);

  const runImportText = useCallback(
    async (raw: string) => {
      setBusy('import');
      setNotice(null);
      setError(null);
      try {
        const snapshot: BackupSnapshot = parseSnapshot(raw);
        const result = await applySnapshot(services, snapshot);
        if (snapshot.settings) {
          // Keep the in-memory settings in sync with what was just restored.
          await update(snapshot.settings);
        }
        setNotice(
          t('settings.backupImportDone', {
            routines: result.routinesAdded,
            actions: result.actionsAdded,
            skipped: Math.max(0, snapshot.routines.length - result.routinesAdded),
          }),
        );
        await refreshLocal();
      } catch (failure) {
        setError(failure instanceof Error ? failure.message : t('settings.backupImportFailed'));
      } finally {
        setBusy(null);
      }
    },
    [refreshLocal, services, t, update],
  );

  const confirmImport = useCallback(
    (backup: LocalBackupFile) => {
      const buttons: AlertButton[] = [
        { text: t('common.cancel'), style: 'cancel' },
        {
          text: t('common.confirm'),
          onPress: () => {
            void readBackupFile(backup.uri)
              .then(runImportText)
              .catch((failure: unknown) => {
                setError(failure instanceof Error ? failure.message : t('settings.backupImportFailed'));
              });
          },
        },
      ];
      Alert.alert(t('settings.backupImportConfirm'), t('settings.backupImportConfirmMsg'), buttons, {
        cancelable: true,
      });
    },
    [runImportText, t],
  );

  const pickFromSystem = useCallback(async () => {
    try {
      const DocumentPicker = require('expo-document-picker') as typeof import('expo-document-picker');
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/json', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
      });
      if (picked.canceled || picked.assets.length === 0) {
        return;
      }
      await runImportText(await readBackupFile(picked.assets[0].uri));
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('settings.backupImportFailed'));
      setBusy(null);
    }
  }, [runImportText, t]);

  const runImport = useCallback(async () => {
    setNotice(null);
    setError(null);
    let local: LocalBackupFile[] = [];
    try {
      local = await listLocalBackups();
    } catch {
      local = [];
    }
    if (local.length === 0) {
      await pickFromSystem();
      return;
    }

    // Android alerts carry at most three buttons, so the newest backup is the
    // one-tap option and any other file goes through the system picker.
    const latest = local[0];
    Alert.alert(
      t('settings.backupPickTitle'),
      `${t('settings.backupPickLocal', { count: local.length })}\n${latest.name}`,
      [
        { text: t('common.cancel'), style: 'cancel' },
        { text: t('settings.backupPickOther'), onPress: () => void pickFromSystem() },
        { text: t('settings.backupImport'), onPress: () => confirmImport(latest) },
      ],
      { cancelable: true },
    );
  }, [confirmImport, pickFromSystem, t]);

  const runExport = useCallback(async () => {
    setBusy('export');
    setNotice(null);
    setError(null);
    try {
      const snapshot = await collectSnapshot(services);
      const written = await writeBackupFile(JSON.stringify(snapshot, null, 2), backupFileName());
      setExportedUri(written.internalUri);
      setNotice(
        t('settings.backupExportDone', {
          routines: snapshot.routines.length,
          actions: snapshot.actions.length,
        }),
      );
      await refreshLocal();
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('settings.backupExportFailed'));
    } finally {
      setBusy(null);
    }
  }, [refreshLocal, services, t]);

  const runShare = useCallback(async () => {
    if (!exportedUri) {
      return;
    }
    try {
      const available = await shareBackupFile(exportedUri, t('settings.backupShare'));
      if (!available) {
        setError(t('settings.backupShareUnavailable'));
      }
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : t('settings.backupExportFailed'));
    }
  }, [exportedUri, t]);

  return (
    <>
      <SectionTitle>{t('settings.backup')}</SectionTitle>
      <Card>
        <Text style={styles.hint} maxFontSizeMultiplier={1.5}>
          {t('settings.backupDesc')}
        </Text>
        <View style={styles.buttonGroup}>
          <AppButton
            label={t('settings.backupExport')}
            variant="primary"
            onPress={() => {
              void runExport();
            }}
            disabled={busy !== null}
            accessibilityHint={t('settings.backupDesc')}
            testID="settings-backup-export"
          />
          {exportedUri ? (
            <AppButton
              label={t('settings.backupShare')}
              variant="secondary"
              onPress={() => {
                void runShare();
              }}
              testID="settings-backup-share"
            />
          ) : null}
          <AppButton
            label={t('settings.backupImport')}
            variant="secondary"
            onPress={() => {
              void runImport();
            }}
            disabled={busy !== null}
            testID="settings-backup-import"
          />
        </View>
        {notice ? <NoticeBanner title={notice} /> : null}
        {error ? <NoticeBanner tone="error" title={t('settings.backupError')} message={error} /> : null}
      </Card>
    </>
  );
}

const styles = StyleSheet.create({
  hint: {
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 19,
  },
  buttonGroup: {
    marginTop: spacing.md,
    gap: spacing.sm,
  },
});
