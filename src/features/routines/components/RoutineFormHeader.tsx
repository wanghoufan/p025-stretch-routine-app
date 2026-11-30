import { Pressable, StyleSheet, Text, View } from 'react-native';
import { DURATION_MAX_SEC, DURATION_MIN_SEC, TRANSITION_MAX_SEC, TRANSITION_MIN_SEC } from '../../../domain/routine/constants';
import { StepperField, TextField } from '../../../shared/components/Fields';
import { Card } from '../../../shared/components/Layout';
import { colors, MIN_TOUCH_SIZE, radius, spacing } from '../../../shared/theme';

/**
 * Routine name + the two defaults that new steps inherit (T025, FR-002/005/006).
 *
 * The Home group is no longer chosen here: since TASK-021-F2 the Home sections
 * are the training types themselves (TASK-021-B3's selector, one screen down),
 * so a routine cannot end up in two different places on Home and in Statistics.
 */
export function RoutineFormHeader({
  name,
  defaultDurationSec,
  defaultTransitionSec,
  onChangeName,
  onChangeDefaultDuration,
  onChangeDefaultTransition,
}: {
  name: string;
  defaultDurationSec: number;
  defaultTransitionSec: number;
  onChangeName: (name: string) => void;
  onChangeDefaultDuration: (seconds: number) => void;
  onChangeDefaultTransition: (seconds: number) => void;
}) {
  return (
    <Card>
      <TextField
        label="流程名称"
        value={name}
        onChangeText={onChangeName}
        placeholder="例如：肩颈放松"
        testID="routine-name-input"
      />
      <View style={styles.defaults}>
        {/*
          B1: 这两个值是「以后新增动作时继承的默认值」，改动它们不会改写已经
          存在的步骤。早先标签写作「默认每个动作时长」，读起来像「每个动作的
          时长」，用户改完保存后发现每一步仍是旧值，就报「编辑不生效」。文案
          在此写明适用范围，改整条流程请用编辑页的「批量设置时长」。
        */}
        <Text style={styles.defaultsHint} maxFontSizeMultiplier={1.5}>
          下面两项只影响之后新增的动作；要一次改掉全部已有动作，请用「批量设置时长」。
        </Text>
        <StepperField
          label="新增动作的默认时长"
          value={defaultDurationSec}
          onChange={onChangeDefaultDuration}
          min={DURATION_MIN_SEC}
          max={DURATION_MAX_SEC}
          step={5}
          testID="routine-default-duration"
        />
        <StepperField
          label="默认过渡时长"
          value={defaultTransitionSec}
          onChange={onChangeDefaultTransition}
          min={TRANSITION_MIN_SEC}
          max={TRANSITION_MAX_SEC}
          step={5}
          testID="routine-default-transition"
        />
      </View>
    </Card>
  );
}

const styles = StyleSheet.create({
  defaults: {
    marginTop: spacing.sm,
  },
  defaultsHint: {
    fontSize: 15,
    lineHeight: 21,
    color: colors.textMuted,
    marginBottom: spacing.xs,
  },
});
