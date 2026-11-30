import type { ReactNode } from 'react';
import type { AppServices } from './createAppServices';
import { ServicesProvider } from './ServicesContext';
import { SettingsProvider } from './SettingsContext';
import { SpeechProvider } from './SpeechContext';
import { AmbientProvider } from './AmbientContext';
import { MusicProvider } from './MusicContext';
import { LanguageProvider } from './LanguageContext';
import type { TtsSpeaker } from '../../services/tts/ttsService';
import type { AmbientPlayer } from '../../services/audio/ambientAudioService';
import type { MusicPlayerPort } from '../../services/music/musicPlayer';
import type { MusicLibraryRepository } from '../../services/music/musicLibraryRepository';

/**
 * App-wide providers, in dependency order:
 * services -> settings -> language -> speech -> ambient -> music.
 *
 * Language sits above speech so the cue speaker can read the live interface
 * language (voice + fallback TTS) without a second source of truth.
 *
 * Music sits below speech so it can observe speaking→silent transitions and
 * duck while a cue is announced.
 *
 * Navigation is deliberately not included: screens and tests can supply their
 * own navigation value.
 */
export function AppProviders({
  services,
  speaker,
  ambientPlayer,
  musicPlayer,
  musicRepository,
  children,
}: {
  services: AppServices;
  speaker?: TtsSpeaker;
  ambientPlayer?: AmbientPlayer;
  musicPlayer?: MusicPlayerPort;
  musicRepository?: MusicLibraryRepository;
  children: ReactNode;
}) {
  return (
    <ServicesProvider services={services}>
      <SettingsProvider>
        <LanguageProvider>
          <SpeechProvider speaker={speaker}>
            <AmbientProvider player={ambientPlayer}>
              <MusicProvider player={musicPlayer} repository={musicRepository}>
                {children}
              </MusicProvider>
            </AmbientProvider>
          </SpeechProvider>
        </LanguageProvider>
      </SettingsProvider>
    </ServicesProvider>
  );
}
