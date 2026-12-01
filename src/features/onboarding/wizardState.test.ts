import { describe, expect, it } from 'vitest';
import { CORS_BLOCKED, INVALID_URL } from '@/features/playlist/playlistLoadFailure';
import { SAVE_FAILED, wizardErrorText } from './wizardFailure';
import { INITIAL_WIZARD_STATE, channelCount } from './wizardState';

describe('wizardState', () => {
  it('starts on the type chooser with empty drafts', () => {
    expect(INITIAL_WIZARD_STATE.step).toBe('TYPE_CHOOSER');
    expect(INITIAL_WIZARD_STATE.url).toBe('');
    expect(INITIAL_WIZARD_STATE.kind).toBe('TV');
    expect(channelCount(INITIAL_WIZARD_STATE)).toBe(0);
  });
  it('counts live + movies and speaks each failure in one line', () => {
    expect(channelCount({ liveCount: 31, movieCount: 2 })).toBe(33);
    expect(wizardErrorText(INVALID_URL)).toBe('Enter a valid http(s) URL');
    expect(wizardErrorText(CORS_BLOCKED)).toContain('blocks browser requests (CORS)');
    expect(wizardErrorText(CORS_BLOCKED)).toContain('Settings → General');
    expect(wizardErrorText(SAVE_FAILED)).toBe('Could not save the playlist. Try again.');
  });
});
