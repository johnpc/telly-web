@watch-and-zap
Feature: Watch live TV and zap between channels
  After setup, telly is a TV: it cold-starts straight into fullscreen
  playback of the last-watched channel and the remote drives everything.
  Reference: TiviMate captures 33-46 and the catalogue's key map (§3), as
  corrected by the round3/round4 on-device verification: OK/DOWN/UP all open
  the info overlay, long-OK/MENU open the quick-bar, and BACK returns to the
  TV guide (the channel panel lives behind the quick-bar's Channels list).

  Background:
    Given the fixture playlist and EPG are served from "http://127.0.0.1:8090"
    And I completed the add-playlist wizard

  Scenario: Setup lands on fullscreen playback of the first channel
    Then playback starts fullscreen on channel 1 "News One"
    And no chrome is visible over the video

  Scenario: The last-watched channel is restored on relaunch
    Given I zapped to channel 2 "News One HD"
    When I relaunch telly
    Then playback starts fullscreen on channel 2 "News One HD"

  Scenario: OK opens the info overlay with programme data
    When I press ok
    Then I see the bottom info overlay
    And I see the channel logo, number 1 and name "News One"
    And I see the current programme title with its time range and progress
    And I see the next programme line
    And I see stream badges like "HD", "25 FPS" and "MONO"
    And I see the "TV guide" and "History" cards
    And I see "Multiview"

  Scenario: Down from the info overlay opens the channel list panel
    When I press ok
    Then I see the bottom info overlay
    When I press dpad down
    Then the channel list panel opens over the dimmed video
    And the focused channel row is number 1 "News One"

  Scenario: The info overlay auto-hides after its five-second timeout
    When I press ok
    And I wait 7 seconds
    Then no chrome is visible over the video

  Scenario: Channel up and down zap with wrap-around
    When I press channel up
    Then playback switches to channel 2 "News One HD"
    When I press channel down
    And I press channel down
    Then playback switches to channel 31 "HLS Live"

  Scenario: The quick-bar's Channels list opens the panel focused on the playing channel
    When I long-press ok
    And I select "Channels list"
    Then the channel list panel opens over the dimmed video
    And the focused channel row is number 1 "News One"

  Scenario: Long-press OK opens the quick-bar with live stream slots
    When I long-press ok
    Then I see the quick-bar slots "Search", "Channels list", "Recordings", "Multiview" and "Picture-in-picture"
    And I see the live stream slots "1280 × 720", "Mono", "0 ms" and "Off"

  # ---- web-specific: the zap wait (no Android counterpart) ----
  # A browser cannot start a live pipe on its first bytes: the buffer gate
  # waits for Settings → Playback → Buffer size of runway before the first
  # frame (CLAUDE.md 2026-11-23 "Rock-solid live playback"). The wait is
  # shown as progress over the previous channel's last frame — never black —
  # or, on a first tune, over a card with the channel logo and name. The
  # fixture pipe is slowed to real-time so the hold is observable.

  # Channel 2 shares channel 1's stream URL (a same-stream zap is the engine's
  # no-op hand-over), so the zap goes to a channel with a stream of its own.
  Scenario: A channel change keeps the previous picture up and shows the runway building
    Given playback goes fullscreen on channel 1 "News One"
    And the stream pipe delivers at real-time rate
    And the buffer size is "Large"
    When I zapped to channel 7 "Sports Arena"
    Then the previous picture stays up while the runway builds
    And I see the runway progress towards 12 s
    And playback goes fullscreen on channel 7 "Sports Arena"
    And the zap wait is gone

  Scenario: A first tune shows the channel card while the runway builds
    Given the stream pipe delivers at real-time rate
    And the buffer size is "Large"
    When I relaunch telly
    Then the channel card for "News One" stands in for the picture
    And I see the runway progress towards 12 s
    And playback goes fullscreen on channel 1 "News One"
    And the zap wait is gone

  # Every quick-bar slot is live: Recordings opens the DVR library
  # (recording.feature), the four stream slots open the pickers below.

  # Quick-bar track pickers (ux-spec §3.14): the four stream slots open
  # compact option dialogs over playback — Auto + each rendition for video,
  # the stream's audio tracks, an audio-sync stepper (±25/50 ms within
  # ±1000 ms, per-session), and Off + text tracks for CC. The fixture
  # streams carry one video and one mono audio track and no text track.

  Scenario: The video slot opens its track picker and Auto returns to playback
    When I long-press ok
    And I select "Video track"
    Then I see "Auto"
    And I see "1280×720"
    When I select "Auto"
    Then no chrome is visible over the video

  Scenario: The audio slot lists the stream's audio track as current
    When I long-press ok
    And I select "Audio track"
    Then I see "Audio track"
    And I see "Mono"

  Scenario: The CC slot shows Off for a stream without text tracks
    When I long-press ok
    And I select "Subtitles"
    Then I see "Closed captions"
    When I select "Off"
    Then no chrome is visible over the video

  Scenario: The audio sync stepper changes the latency slot label
    When I long-press ok
    And I select "Latency"
    Then I see "Audio sync"
    When I select "+50 ms"
    And I select "+25 ms"
    And I press back
    And I long-press ok
    Then I see the live stream slots "1280 × 720", "Mono", "+75 ms" and "Off"

  Scenario: Back walks the overlay chain then leaves for the TV guide
    When I press ok
    And I press back
    Then no chrome is visible over the video
    When I press back
    Then the TV guide opens with the programme grid

  # The corrected History model (history-round2; supersedes the capture-48
  # guide-with-History-group reading): the info overlay's shortcut row is
  # TV guide · History · Multiview · recent-channel cards · Clear (the
  # Multiview card is telly's addition — Shield remotes have no MENU button
  # and long-OK is undiscoverable). A recent card shows
  # the channel LOGO + its CURRENT programme title; focusing it adds an
  # air-time + title line. OK on the History card opens a DISTINCT
  # full-screen "History" list (title + clear-all trash top-right,
  # "No history" empty state); BACK returns to the fullscreen player.
  # Deliberate deviation: the free reference opens Unlock Premium on a
  # recent card; telly tunes to that channel.

  Scenario: The info overlay shows recent-channel cards and the Clear card
    Given I zapped to channel 2 "News One HD"
    And I zapped to channel 3 "News One +1"
    When I press ok
    Then I see 2 recent-channel cards with the current programmes of "News One HD" and "News One"
    And I see the "Clear" card
    When I focus the first recent-channel card
    Then the focused recent card shows the air time of "News One HD"

  Scenario: OK on a recent-channel card tunes to it
    Given I zapped to channel 2 "News One HD"
    When I press ok
    And I select the first recent-channel card
    Then playback switches to channel 1 "News One"

  Scenario: The Clear card empties the watch history
    Given I zapped to channel 2 "News One HD"
    When I press ok
    And I select the "Clear" card
    Then no recent-channel cards are visible
    When I select the "History" card
    Then the History screen opens
    And I see "No history"

  Scenario: The History card opens the full-screen History list and back returns to the player
    Given I zapped to channel 2 "News One HD"
    And I zapped to channel 3 "News One +1"
    When I press ok
    And I select the "History" card
    Then the History screen opens
    And the History screen lists exactly "News One +1", "News One HD", "News One"
    When I press back
    Then no chrome is visible over the video

  Scenario: History is newest-first and lists each channel once
    Given I zapped to channel 2 "News One HD"
    And I zapped to channel 3 "News One +1"
    And I zapped to channel 2 "News One HD"
    When I press ok
    And I select the "History" card
    Then the History screen lists exactly "News One HD", "News One +1", "News One"

  Scenario: History survives a relaunch
    Given I zapped to channel 7 "Sports Arena"
    When I relaunch telly
    And I press ok
    And I select the "History" card
    Then the History screen lists exactly "Sports Arena", "News One"

  Scenario: OK on a History row tunes that channel
    Given I zapped to channel 2 "News One HD"
    When I press ok
    And I select the "History" card
    And I select the History row "News One"
    Then playback starts fullscreen on channel 1 "News One"

  Scenario: The History screen's clear-all empties the history immediately
    Given I zapped to channel 2 "News One HD"
    When I press ok
    And I select the "History" card
    And I select the History clear-all icon
    Then I see "No history"

  # Multiview (multiview-round captures + multiview-spec.md). The free
  # reference is a single-pane teaser whose every add/change selection
  # opens Unlock Premium; telly ships the multi-pane grid working (charter
  # precedent: no premium tier). Audio ownership is asserted via the pane
  # semantics ("audio"/"muted"), never actual sound.

  Scenario: The quick-bar's Multiview slot opens the single-pane teaser
    When I long-press ok
    And I select "Multiview"
    Then I see 1 multiview pane
    And the multiview pane "News One" is focused with audio
    And I see "Press OK to show menu"
    And I see "Your IPTV provider may limit the number of concurrent connections"

  Scenario: The info overlay's Multiview card also opens multiview
    When I press ok
    And I select the "Multiview" card
    Then I see 1 multiview pane
    And the multiview pane "News One" is focused with audio

  Scenario: OK on the pane opens its menu over the pane view
    Given I opened multiview
    When I press ok
    Then I see the multiview menu rows "Add screen", "Search and add" and "Change channel"
    When I select "Add screen"
    Then the multiview channel picker shows the list, schedule and detail panes

  Scenario: Adding a second screen builds the side-by-side grid; the new pane owns audio
    Given I opened multiview
    When I press ok
    And I select "Add screen"
    And I pick the channel "News One HD" in the multiview picker
    Then I see 2 multiview panes
    And the multiview pane "News One HD" is focused with audio
    And the multiview pane "News One" is muted

  Scenario: D-pad focus moves between panes and audio follows the focused pane
    Given I opened multiview with a second screen "News One HD"
    When I press dpad left
    Then the multiview pane "News One" is focused with audio
    And the multiview pane "News One HD" is muted

  Scenario: Change channel swaps the focused pane through the picker
    Given I opened multiview
    When I press ok
    And I select "Change channel"
    And I pick the channel "Sports Arena" in the multiview picker
    Then I see 1 multiview pane
    And the multiview pane "Sports Arena" is focused with audio

  Scenario: Remove screen collapses the grid back to a single pane
    Given I opened multiview with a second screen "News One HD"
    When I press ok
    And I select "Remove screen"
    Then I see 1 multiview pane
    And the multiview pane "News One" is focused with audio

  Scenario: Back walks picker to panes to fullscreen playback
    Given I opened multiview
    When I press ok
    And I select "Change channel"
    And I press back
    Then I see "Press OK to show menu"
    When I press back
    Then no chrome is visible over the video
    And playback starts fullscreen on channel 1 "News One"

  # Web honesty (Safari): the browser lets play() start sound only inside a user gesture, and a
  # tune plays seconds after the key that chose it (the buffer runway). A gesture-less start
  # (cold start, launch link) therefore says so instead of counting a runway that is already
  # full, and the first key unlocks the video element for every later tune. The harness
  # simulates WebKit's policy in Chromium. Measured 2026-12-01 on telly.jpc.io.
  Scenario: A browser that refuses to autoplay waits for one key, then plays
    Given the browser refuses to autoplay outside a key press
    When I relaunch telly
    Then the zap wait says "Press OK to play"
    When I press ok
    Then the picture is playing
