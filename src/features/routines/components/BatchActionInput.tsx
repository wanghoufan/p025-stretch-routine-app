import { useState } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import { AppButton } from '../../../shared/components/AppButton';
import { TextField } from '../../../shared/components/Fields';
import { Card } from '../../../shared/components/Layout';
import { colors, spacing } from '../../../shared/theme';
import type { AddSideMode } from '../services/parseBatchActions';

/**
 * 快速输入 (T026, FR-004; 分侧添加 2026-11-30).
 *
 * 输入动作名后直接点两个添加按钮之一：
 * - 全身：名字原样变成一步；
 * - 单侧：自动展开成（左）（右）两步，各用当前默认时长，
 *   并共用配对 id，编辑时可只改一侧或两侧一起改。
 *
 * 仍支持一次粘贴多行，所有行按同一个方式展开。
 */
export function BatchActionInput({
  onAdd,
}: {
  onAdd: (input: string, sideMode?: AddSideMode) => number;
}) {
  const [value, setValue] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);

  const handleAdd = (sideMode: AddSideMode) => {
    const added = onAdd(value, sideMode);
    if (added === 0) {
      setFeedback('没有可添加的内容，请每行输入一个动作');
      return;
    }
    setValue('');
    setFeedback(
      sideMode === 'side'
        ? `已添加 ${added} 个动作（左 + 右）`
        : `已添加 ${added} 个动作`,
    );
  };

  return (
    <Card>
      <Text style={styles.title} maxFontSizeMultiplier={1.5} accessibilityRole="header">
        快速输入
      </Text>
      <TextField
        label="每行一个动作"
        value={value}
        onChangeText={(text) => {
          setValue(text);
          if (feedback) {
            setFeedback(null);
          }
        }}
        placeholder={'肩部拉伸\n颈部拉伸\n胸部打开'}
        multiline
        numberOfLines={5}
        testID="batch-input"
        hint="空行会被忽略；顺序与输入顺序一致。分侧的动作不用自己写左边/右边。"
      />
      <View style={styles.row}>
        <View style={styles.buttonSlot}>
          <AppButton label="全身" onPress={() => handleAdd('whole')} testID="batch-add" />
        </View>
        <View style={styles.buttonSlot}>
          <AppButton
            label="单侧（左 + 右）"
            variant="secondary"
            onPress={() => handleAdd('side')}
            testID="batch-add-sided"
          />
        </View>
      </View>
      <Text style={styles.hint} maxFontSizeMultiplier={1.5}>
        单侧会自动生成（左）和（右）两步，时长各取当前默认值，并保持左右配对。
      </Text>
      {feedback ? (
        <Text style={styles.feedback} testID="batch-feedback" maxFontSizeMultiplier={1.5}>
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
    gap: spacing.sm,
  },
  buttonSlot: {
    flex: 1,
  },
  hint: {
    marginTop: spacing.sm,
    fontSize: 13,
    color: colors.textMuted,
    lineHeight: 19,
  },
  feedback: {
    marginTop: spacing.sm,
    fontSize: 14,
    color: colors.textMuted,
  },
});
