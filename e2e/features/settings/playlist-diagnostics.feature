@playlist-diagnostics
Feature: Playlist and playback diagnostics
  A user reported "error with the M3U" for a playlist that works in other
  apps. Every cause used to collapse into "Could not load the playlist.
  Check the URL and try again.", which hid the two failures only a browser
  suffers: a provider that sends no CORS headers, and an http feed on an
  https page. Now every failure is typed and says what to do about it, a
  playlist can be tested from its settings pane, the whole diagnosis can be
  copied (or read on screen, since a TV browser may have no clipboard), and
  the player can show what it is actually doing with the current stream.

  Web-only slice: Android reaches a provider directly and never meets CORS.
  Two kinds are unit-tested only, because the harness cannot produce them:
  MIXED_CONTENT needs an https page (the harness serves http) and TIMED_OUT
  needs a minute of silence from the provider.

  Background:
    Given the fixture playlist is served at "http://127.0.0.1:8090/playlist.m3u"

  Scenario: A provider that refuses the request says which status it sent
    When I enter the playlist URL "http://127.0.0.1:8090/broken/403.m3u" in the wizard
    Then I see "HTTP 403 from provider"

  # The one cause the generic message hid for every web user: the provider
  # answers fine, the browser refuses to hand the body to the page.
  Scenario: A provider with no CORS headers names the setting that fixes it
    When I enter the playlist URL "http://127.0.0.1:8090/nocors/playlist.m3u" in the wizard
    Then I see "Couldn't load: the provider blocks browser requests (CORS). Set a CORS proxy in Settings → General."

  Scenario: A login page is reported as not being a playlist
    When I enter the playlist URL "http://127.0.0.1:8090/broken/login.m3u" in the wizard
    Then I see "Couldn't load: that URL answered text/html, not an M3U playlist."

  Scenario: An empty body is not the same as a playlist with no channels
    When I enter the playlist URL "http://127.0.0.1:8090/broken/empty.m3u" in the wizard
    Then I see "Couldn't load: the provider returned an empty playlist."

  Scenario: A playlist whose entries produce no channels says so
    When I enter the playlist URL "http://127.0.0.1:8090/broken/no-channels.m3u" in the wizard
    Then I see "Couldn't load: the playlist has no channels."

  Scenario: Test playlist reports what the load measured
    Given I added the playlist "http://127.0.0.1:8090/playlist.m3u"
    And I open Settings
    When I open the "Playlists" section
    And I activate the playlist "127.0.0.1"
    And I activate "Test playlist"
    Then I see "Loaded 33 channels in 7 groups"
    And I see "Direct request"
    And I see "HTTP 200 · audio/x-mpegurl"
    And I see "#EXTM3U yes · EXTINF 33 · url-tvg yes"
    When I activate "Run test"
    Then I see "Loaded 33 channels in 7 groups"

  # The failure is stamped on the playlist row, so the pane still explains a
  # stale playlist after a relaunch — the provider broke hours ago.
  Scenario: A playlist that stops working reports it and remembers it
    Given I added the playlist "http://127.0.0.1:8090/flaky/playlist.m3u"
    And I open Settings
    When I open the "Playlists" section
    And I activate the playlist "127.0.0.1"
    And I activate "Update playlist"
    Then I see "Playlist updated"
    When the provider starts refusing the playlist
    And I activate "Update playlist"
    Then I see "HTTP 403 from provider"
    When I relaunch telly
    And I open Settings
    And I open the "Playlists" section
    And I activate the playlist "127.0.0.1"
    Then I see "Last load failed"
    And I see "HTTP 403 from provider"

  # The report is pasteable: it must carry the shape of the URL and never the
  # credentials, which in an IPTV URL are path segments and query values.
  Scenario: The diagnostics report is copied, readable on screen, and carries no credentials
    Given the clipboard is readable
    And I added the playlist "http://127.0.0.1:8090/live/johnny/s3cret/1.m3u"
    And I open Settings
    When I open the "Playlists" section
    And I activate the playlist "127.0.0.1"
    And I activate "Copy diagnostics report"
    Then I see "telly-web diagnostics report"
    And I see "source URL: http://127.0.0.1:8090/live/***/***/1.m3u"
    And I see "Copied to the clipboard."
    And the clipboard holds the diagnostics report
    And nothing on screen or in the clipboard contains "s3cret"
    When I press dpad down 8 times
    Then the focused report line is on screen

  Scenario: Every report line is reachable with the D-pad alone
    Given I added the playlist "http://127.0.0.1:8090/playlist.m3u"
    And I open Settings
    When I open the "Playlists" section
    And I activate the playlist "127.0.0.1"
    And I activate "Copy diagnostics report"
    Then I can walk the report from its first line to its last with dpad down

  Scenario: Stream info shows what the player is doing with the current channel
    Given I completed the add-playlist wizard
    And I open the channel panel
    When I long-press ok on the row "News One"
    And I select "Stream info"
    Then the stream info row "Channel" reads "1 News One"
    And the stream info row "Route" reads "Direct"
    And the stream info row "Stream" reads "http://127.0.0.1:8090/streams/news-one.ts"
    And the stream info row "First frame" eventually reads a duration in ms
    And the stream info rows list "Picture", "Bitrate", "Stalls", "Dropped frames" and "Last error"
    When I press back
    Then I see the menu rows "Search" and "Settings"
