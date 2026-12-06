import { screen } from '@testing-library/react-native';
import { renderApp } from '../support/renderApp';
import { createTestContext } from '../support/testContext';
import { createTestSpeaker } from '../support/fixtures';
import { press } from '../support/interaction';
import { BUILTIN_MUSIC_TRACKS } from '../../services/music/builtinTracks';
import { trackDisplayName } from '../../services/music/musicTrack';

/**
 * 2026-12-06: in-runner music row.
 *
 * Verifies the visible song / position and that the new 上一首 / 下一首 buttons
 * drive the playlist immediately (the service is the source of truth, not a
 * local counter). The built-in library grows as songs are bundled, so the
 * expectations derive from BUILTIN_MUSIC_TRACKS instead of a fixed count.
 */
describe('运行页切歌', () => {
  const tracks = BUILTIN_MUSIC_TRACKS;
  const count = tracks.length;
  const first = tracks[0];
  const second = tracks[1];
  const last = tracks[count - 1];

  async function startRoutine() {
    const context = await createTestContext();
    const seeded = await context.services.routines.create({
      name: '切歌测试',
      defaultDurationSec: 10,
      defaultTransitionSec: 0,
      steps: [{ displayName: 'A', durationSec: 10, transitionSec: 0 }],
    });

    renderApp({ services: context.services, speaker: createTestSpeaker() });
    await screen.findByText('共 1 个流程');
    await press(`routine-start-${seeded.routine.id}`);
    await screen.findByTestId('runner-current-step');

    return context;
  }

  it('shows the first song, skips forward, and wraps back with 上首', async () => {
    const context = await startRoutine();

    expect(screen.getByTestId('runner-music-track')).toHaveTextContent(
      trackDisplayName(first),
    );
    expect(screen.getByTestId('runner-music-position')).toHaveTextContent(`1 / ${count}`);

    await press('runner-music-next');
    expect(screen.getByTestId('runner-music-track')).toHaveTextContent(
      trackDisplayName(second),
    );
    expect(screen.getByTestId('runner-music-position')).toHaveTextContent(`2 / ${count}`);

    await press('runner-music-previous');
    expect(screen.getByTestId('runner-music-track')).toHaveTextContent(
      trackDisplayName(first),
    );
    expect(screen.getByTestId('runner-music-position')).toHaveTextContent(`1 / ${count}`);

    // The chosen song is remembered globally for the next training.
    expect((await context.services.settings.load()).musicLastTrackId).toBe(first.id);

    context.dispose();
  });

  it('wraps from the first song to the last one with 上首', async () => {
    const context = await startRoutine();

    await press('runner-music-previous');
    expect(screen.getByTestId('runner-music-position')).toHaveTextContent(
      `${count} / ${count}`,
    );
    expect(screen.getByTestId('runner-music-track')).toHaveTextContent(
      trackDisplayName(last),
    );

    context.dispose();
  });
});
