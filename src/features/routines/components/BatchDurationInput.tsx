import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../../../shared/components/AppButton';
import { TextField } from '../../../shared/components/Fields';
import { Card } from '../../../shared/components/Layout';
import { colors, spacing } from '../../../shared/theme';
import { DURATION_MAX_SEC, DURATION_MIN_SEC, clampDuration } from '../../../domain/routine/constants';

/**
 * 批量设置时长（B2）。
 *
 * 早先编辑器只有「新增动作默认时长」这一个时长控件，它只写
 * `routines.default_duration_sec`，对已经存在的步骤完全无效：用户把 30 改成
 * 60 后保存，每一步仍然是 30 秒，看起来就像「编辑没生效」。这里提供一次
 * 改完整条流程的能力，范围沿用 `clampDuration` 的约束（1–3600 秒）。
 */
export function BatchDurationInput({ onApply }: { onApply: (seconds: number) => number }) {
  const [value, setValue] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const handleApply = () => {
    const trimmed = value.trim();
    const parsed = Number(trimmed);
    if (trimmed.length === 0 || !/^\d+$/.test(trimmed) || !Number.isFinite(parsed)) {
      setFeedback(null);
      setError(`请输入 ${DURATION_MIN_SEC}-${DURATION_MAX_SEC} 之间的整数秒数，例如 60`);
      return;
    }

    const seconds = clampDuration(parsed);
    const applied = onApply(seconds);
    if (applied === 0) {
      setFeedback(null);
      setError('流程里还没有动作，先添加动作再设置时长');
      return;
    }
    setError(null);
    setFeedback(
      seconds === parsed
        ? `已把 ${applied} 个动作的时长全部设为 ${seconds} 秒，记得点保存`
        : `已按上限/下限调整为 ${seconds} 秒：${applied} 个动作的时长都已更新，记得点保存`,
    );
  };

  return (
    <Card>
      <Text style={styles.title} maxFontSizeMultiplier={1.5} accessibilityRole="header">
        批量设置时长
      </Text>
      <TextField
        label="把所有动作的时长统一设为（秒）"
        value={value}
        onChangeText={(text) => {
          setValue(text);
          if (error) {
            setError(null);
          }
          if (feedback) {
            setFeedback(null);
          }
        }}
        placeholder="例如 60"
        testID="batch-duration-input"
        hint={`${DURATION_MIN_SEC}-${DURATION_MAX_SEC} 秒；只改时长，过渡时长与名称不动。`}
      />
      <View style={styles.row}>
        <AppButton label="全部设为该时长" onPress={handleApply} testID="batch-duration-apply" />
      </View>
      {error ? (
        <Text style={styles.error} testID="batch-duration-error" maxFontSizeMultiplier={1.5}>
          {error}
        </Text>
      ) : null}
      {feedback ? (
        <Text style={styles.feedback} testID="batch-duration-feedback" maxFontSizeMultiplier={1.5}>
          {feedback}
        </Text>
      ) : null}
    </Card>
  );
}

const styles = StyleSheet.create({
  title: {
    fontSize: 17,
    fontWeight: '700',
    color: colors.text,
    marginBottom: spacing.sm,
  },
  row: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
  },
  error: {
    marginTop: spacing.sm,
    fontSize: 15,
    color: colors.danger,
  },
  feedback: {
    marginTop: spacing.sm,
    fontSize: 15,
    color: colors.textMuted,
  },
});
