import type { ReactElement } from 'react';
import { render, type RenderResult } from '@testing-library/react-native';
import { AppProviders } from '../../app/providers/AppProviders';
import { NavigationProvider } from '../../app/navigation/NavigationContext';
import { AppNavigator } from '../../app/navigation/AppNavigator';
import { HOME_ROUTE, type Route } from '../../app/navigation/routes';
import type { AppServices } from '../../app/providers/createAppServices';
import type { TtsSpeaker } from '../../services/tts/ttsService';
import type { AmbientPlayer } from '../../services/audio/ambientAudioService';
import type { MusicPlayerPort } from '../../services/music/musicPlayer';
import type { MusicLibraryRepository } from '../../services/music/musicLibraryRepository';
import { createTestAmbientPlayer, createTestMusicPlayer, createTestMusicRepository } from './fixtures';

/**
 * Render the real navigator with the app's providers, starting at a chosen
 * route. Integration tests drive whole flows through the UI this way.
 */
export function renderApp(options: {
  services: AppServices;
  speaker: TtsSpeaker;
  ambientPlayer?: AmbientPlayer;
  musicPlayer?: MusicPlayerPort;
  musicRepository?: MusicLibraryRepository;
  initialRoute?: Route;
}): RenderResult {
  const {
    services,
    speaker,
    ambientPlayer,
    musicPlayer,
    musicRepository,
    initialRoute = HOME_ROUTE,
  } = options;
  return render(
    <AppProviders
      services={services}
      speaker={speaker}
      ambientPlayer={ambientPlayer ?? createTestAmbientPlayer()}
      musicPlayer={musicPlayer ?? createTestMusicPlayer()}
      musicRepository={musicRepository ?? createTestMusicRepository()}
    >
      <NavigationProvider initialRoute={initialRoute}>
        <AppNavigator />
      </NavigationProvider>
    </AppProviders>,
  );
}

/** Render a single screen (or any element) inside the app providers. */
export function renderInApp(options: {
  services: AppServices;
  speaker: TtsSpeaker;
  ambientPlayer?: AmbientPlayer;
  musicPlayer?: MusicPlayerPort;
  musicRepository?: MusicLibraryRepository;
  ui: ReactElement;
  initialRoute?: Route;
}): RenderResult {
  const {
    services,
    speaker,
    ambientPlayer,
    musicPlayer,
    musicRepository,
    ui,
    initialRoute = HOME_ROUTE,
  } = options;
  return render(
    <AppProviders
      services={services}
      speaker={speaker}
      ambientPlayer={ambientPlayer ?? createTestAmbientPlayer()}
      musicPlayer={musicPlayer ?? createTestMusicPlayer()}
      musicRepository={musicRepository ?? createTestMusicRepository()}
    >
      <NavigationProvider initialRoute={initialRoute}>{ui}</NavigationProvider>
    </AppProviders>,
  );
}
