// Playlist + playback diagnostics steps. Every ACTION is a key press; the
// only non-key moves are the provider misbehaving (a request to the fixture
// server's `/control/break`, which is the provider changing its mind, not a
// user action) and granting the clipboard permission a browser would ask the
// user for.
import type { Locator, Page } from '@playwright/test';
import { expect, FIXTURE_HOST, Given, Then, When } from './world';

const SHEET = '[data-testid="settings-sheet"]';
const STREAM_INFO = '[data-testid="stream-info"]';

/** The wizard from the welcome screen to the end of the URL step, keys only. */
When('I enter the playlist URL {string} in the wizard', async ({ world }, url: string) => {
  await world.select('Add playlist');
  await world.select('M3U playlist');
  await world.select('Enter URL');
  await world.type(url);
  await world.select('Next');
});

/** The provider starts refusing: the fixture server flips the flaky playlist to 403. */
When('the provider starts refusing the playlist', async ({ world }) => {
  const response = await world.page.request.get(`${FIXTURE_HOST}/control/break`);
  expect(response.status()).toBe(200);
});

Given('the clipboard is readable', async ({ world }) => {
  await world.page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
});

function reportLines(page: Page): Locator {
  return page.locator(`${SHEET} [data-row-id^="diagnostics_line:"]`);
}

Then('the clipboard holds the diagnostics report', async ({ world }) => {
  const text = await world.page.evaluate(() => navigator.clipboard.readText());
  expect(text).toContain('telly-web diagnostics report');
  expect(text).toContain('-- playlist --');
  expect(text).toContain('-- playback --');
});

Then('nothing on screen or in the clipboard contains {string}', async ({ world }, secret: string) => {
  const clipboard = await world.page.evaluate(() => navigator.clipboard.readText());
  expect(clipboard).not.toContain(secret);
  expect(await world.page.locator(SHEET).innerText()).not.toContain(secret);
});

/** The focused row is inside the sheet's scroll viewport (the remote scrolled it there). */
Then('the focused report line is on screen', async ({ world }) => {
  const focused = world.page.locator(`${SHEET} [data-row-id^="diagnostics_line:"]:focus`);
  await expect(focused).toBeVisible();
  await expect(focused).toBeInViewport();
});

/** DOWN from the first report line reaches the last one; nothing is unreachable. */
Then('I can walk the report from its first line to its last with dpad down', async ({ world }) => {
  const lines = reportLines(world.page);
  // The report is built after the pane opens (it tests the playlist first):
  // wait for the lines themselves, never for a duration.
  await expect(lines.first()).toBeVisible();
  const count = await lines.count();
  expect(count).toBeGreaterThan(10);
  await world.focus('Copy to clipboard');
  for (let step = 0; step < count; step += 1) await world.press('ArrowDown');
  await expect(lines.last()).toBeFocused();
  await expect(lines.last()).toBeInViewport();
});

function infoRow(page: Page, label: string): Locator {
  return page.locator(`${STREAM_INFO} [data-stream-info-label="${label}"]`);
}

Then('the stream info row {string} reads {string}', async ({ world }, label: string, value: string) => {
  await expect(infoRow(world.page, label)).toContainText(value);
});

Then('the stream info row {string} eventually reads a duration in ms', async ({ world }, label: string) => {
  await expect(infoRow(world.page, label)).toContainText(/\d+ ms/, { timeout: 30_000 });
});

/** Every remaining labelled row is on screen (one comma-separated list, like the other row steps). */
Then(/^the stream info rows list (.+)$/, async ({ world }, rawList: string) => {
  const labels = rawList.split(/,| and /).map((label) => label.trim().replace(/^"|"$/g, ''));
  for (const label of labels.filter((label) => label !== '')) {
    await expect(infoRow(world.page, label)).toBeVisible();
  }
});
