@add-playlist
Feature: Add playlist onboarding
  telly ships no content: on first run the user must add an M3U playlist URL
  before anything else can happen. Reference: TiviMate screens 02-12.

  # Fixture URLs are written for the dev python server (10.0.2.2:8090). The
  # harness serves the same fixtures from inside the instrumentation process
  # and rewrites the host, so the scenarios stay dev-runnable verbatim.
  Background:
    Given a fresh install of telly
    And the fixture playlist is served at "http://127.0.0.1:8090/playlist.m3u"

  Scenario: Welcome screen offers the two entry actions
    Then I see "telly doesn't provide any sources of TV channels"
    And I see "To watch TV channels, please add a playlist provided by your IPTV service"
    And "Add playlist" has focus
    When I press dpad right
    Then "Settings" has focus

  Scenario: Adding a valid M3U URL processes it and lands on fullscreen playback
    When I select "Add playlist"
    And I select "M3U playlist"
    And I select "Enter URL"
    And I type "http://127.0.0.1:8090/playlist.m3u"
    And I select "Next"
    Then I see "Playlist is processed"
    And I see "Channels: 31"
    And I see "Playlist name"
    And I see "127.0.0.1"
    And I see "TV playlist"
    When I select "Next"
    # EPG step (capture 13): the url-tvg from the M3U header is pre-filled.
    Then I see "EPG URL"
    And I see "Enter EPG URL for the playlist. You can add or change it later in the settings. XMLTV format is only supported."
    And I see "http://127.0.0.1:8090/epg.xml"
    And I see "Paste playlist URL"
    And I see "Use default source"
    When I select "Done"
    Then playback starts fullscreen on channel 1 "News One"

  Scenario: A non-http URL is rejected on the URL step
    When I select "Add playlist"
    And I select "M3U playlist"
    And I select "Enter URL"
    And I type "not-a-url"
    And I select "Next"
    Then I see "Enter a valid http(s) URL"

  # The URL step names the real cause instead of "check the URL": the typed
  # `Playlist load failure` and every other kind live in @playlist-diagnostics.
  Scenario: A playlist the provider does not have reports its HTTP status
    When I select "Add playlist"
    And I select "M3U playlist"
    And I select "Enter URL"
    And I type "http://127.0.0.1:8090/does-not-exist.m3u"
    And I select "Next"
    Then I see "HTTP 404 from provider"

  # Reinstall-proof restore: the automatic backup in Documents/telly offers
  # itself on the welcome screen. The harness cannot drive a real
  # uninstall/reinstall (that leg is verified manually over adb); it seeds
  # the previous install's file through the backup-store seam and proves the
  # read -> import -> re-fetch round trip lands back on live channels.
  Scenario: A previous install's local backup restores from the welcome screen
    Given a local backup of a configured install exists
    When I relaunch telly
    Then I see "telly doesn't provide any sources of TV channels"
    And "Restore previous setup" has focus
    When I select "Restore previous setup"
    Then playback starts fullscreen on channel 1 "News One"

  Scenario: Back walks the wizard one step at a time
    When I select "Add playlist"
    And I select "M3U playlist"
    Then I see "Enter URL"
    When I press back
    Then I see "Playlist type"
    When I press back
    Then I see "telly doesn't provide any sources of TV channels"

  # Web-only launch link: `https://telly.jpc.io/?channel=<number | name | unique
  # name prefix>` tunes that channel straight into fullscreen playback — number
  # first, then the exact name (case-insensitive), then a unique prefix — and
  # is stripped from the address bar so a reload does not re-tune. The same
  # link works on the GitHub Pages base path and alongside `?e2e=1`.
  Scenario: A channel link tunes the named channel straight into fullscreen playback
    Given I added the playlist "http://127.0.0.1:8090/playlist.m3u"
    When I open telly with the link "?channel=Movie House"
    Then playback goes fullscreen on channel 13 "Movie House"
    And the address bar no longer carries the channel link

  Scenario: A channel link also takes a channel number or a unique name prefix
    Given I added the playlist "http://127.0.0.1:8090/playlist.m3u"
    When I open telly with the link "?channel=3"
    Then telly is tuned to channel 3 "News One +1"
    When I open telly with the link "?channel=movie house e"
    Then telly is tuned to channel 16 "Movie House Extra"

  Scenario: A channel link naming no channel lands on the normal start route with a notice
    Given I added the playlist "http://127.0.0.1:8090/playlist.m3u"
    When I open telly with the link "?channel=Nope"
    Then telly is tuned to channel 1 "News One"
    And I see "No channel named Nope"
