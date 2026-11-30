export type { AmbientPlayer, AmbientAudioServiceOptions } from './ambientAudioService';
export { AmbientAudioService } from './ambientAudioService';
export { createExpoAudioAmbientPlayer } from './expoAudioAmbientPlayer';

export type { ClipPlayer, ClipPlaybackOptions } from './clipPlayer';
export { createExpoAudioClipPlayer } from './expoAudioClipPlayer';

export type { AudioCueContext, AudioCueSpeaker, AudioCueSpeakerOptions } from './audioCueSpeaker';
export { createAudioCueSpeaker } from './audioCueSpeaker';

export type { AudioLanguage, VoiceId, VoiceOption } from './voices';
export {
  DEFAULT_VOICE_BY_LANGUAGE,
  VOICE_OPTIONS,
  isVoiceIdForLanguage,
  normalizeVoice,
  voiceDescription,
  voiceLabel,
  voiceTestId,
} from './voices';

export {
  actionClipKeyForStep,
  baseActionName,
  fixedClipCandidatesForCue,
  stepClipCandidates,
  stepStartClipCandidates,
  transitionClipCandidates,
} from './stepClipResolver';

export { ACTION_CLIP_KEY_BY_NAME, CLIP_ASSETS, CLIP_KEYS, CLIP_VOICES, CORE_ROUTINE_ID_BY_NAME } from './clipRegistry';
