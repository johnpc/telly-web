@stream-resilience
Feature: Stream resilience against a misbehaving provider
  The cross-client contract (telly-iffy docs/stream-resilience.md, rows
  C1-C14) run against the same fault catalog the reference provider
  implements, served natively by the fixture server under
  /iffy/<profile>/… (conformance.py 17/17). Every budget below is measured
  from a real observation — the tune, the first frame, the picture stopping,
  the pill appearing — never from a sleep; absence checks use a fixed window.

  Web platform honesties, listed not hidden:
  - C1/C2/C4/C5/C7/C12 "playing within 4-6 s": the web waits for the buffer
    gate's runway by design (decisions log 2026-11-23: Small = 6 s, built
    before the first frame and again after every reconnect, because a 1x pipe
    cannot build runway while playing). On a 1x pipe the first frame costs
    the runway plus mpegts.js's demux stash (~2 s on the 29 KB/s fixture), so
    the budgets here are runway + 4-6 s.
  - C3 "spinner within 1 s": a 5 s pause on the same connection is absorbed
    by the 6 s runway, so the fault never reaches the viewer and the right
    behaviour is no spinner at all — the scenario proves no reconnect and
    uninterrupted play. The spinner stand-in (the runway bar over the kept
    frame) is proven on the C4 stall, where the buffer does run dry.
  - C5 `drop`: a clean EOF arrives with ~6 s still buffered; the web lets
    that play out and reconnects when the picture stops (≤ 2 s after it),
    rather than throwing away six seconds of good video at the socket close.
    `reset` (RST) is a fetch error and reconnects at once. A browser cannot
    tell an RST from a torn chunked body — both are the same TypeError — so
    the two rows are proven by outcome, not by cause.
  - C7 "silent": the request-level probe (`probeUrl`, one ranged GET before
    mpegts.js's own) consumes the first refusal, so `fail-first;n=2` puts
    one 503 in front of the player; the retry is silent as "no error card"
    — the 1 s "Reconnecting 1/4" pill is deliberately visible.
  - C9 `redirect;scheme=https`: no TLS listener in the harness; and an https
    page can never follow an http redirect anyway (mixed content) — that is
    what the Stream & CORS proxy relay exists for. Same-scheme redirect,
    wrong-type and unaligned are proven.
  - C13 budget: 4 attempts at 1/2/4/8 s (shared with the Android slice), so
    a dead connection — ~8 s of silence per attempt — reaches the Retry card
    inside C6's 60 s and a provider stuck on 503 inside C8's 30 s.

  Background:
    Given the fixture playlist and EPG are served from "http://127.0.0.1:8090"
    And I completed the add-playlist wizard

  # C1: 6 s runway at 1x + ~2 s stash ⇒ the first frame lands around 8-9 s.
  Scenario: A real-time pipe plays once the runway is built
    Given the channel "News One" streams through the "realtime" fault profile
    When I tune to "News One"
    Then playback starts within 11 seconds
    And the picture keeps playing for 8 seconds without a reconnect

  # C2: the first second at a tenth of real time costs about one more second.
  Scenario: A slow ramp plays like a clean tune
    Given the channel "News One" streams through the "slow-ramp" fault profile
    When I tune to "News One"
    Then playback starts within 12 seconds

  # C9: the Shield provider exactly — a 302 to the edge, MPEG-TS labelled video/mp4, a body
  # that starts four bytes into a packet.
  Scenario: A redirecting, mislabelled, unaligned provider plays exactly like a clean one
    Given the channel "News One" streams through the "redirect+wrong-type+unaligned+realtime" fault profile
    When I tune to "News One"
    Then playback starts within 11 seconds
    And the picture keeps playing for 8 seconds without a reconnect

  # C3: the contract's 5 s pause on the same connection is absorbed by the runway — no spinner,
  # no reconnect. Large (12 s) so the stall meets a buffer with margin over mpegts.js's ~2 s stash.
  Scenario: A short stall on the same connection is absorbed by the runway
    Given the buffer size is "Large"
    And the channel "News One" streams through the "stall;at=14;for=5" fault profile
    When I tune to "News One"
    Then playback starts within 18 seconds
    And the picture keeps playing for 16 seconds without a reconnect

  # C4 + C13: the buffer runs dry ~6 s into the stall; the bar appears at once, the
  # reconnect within 10 s of the picture stopping, and the retry builds a fresh runway.
  @timeout:90000
  Scenario: A long stall shows the wait, then a visible reconnect that recovers
    Given the channel "News One" streams through the "stall;at=8;for=25" fault profile
    When I tune to "News One"
    Then playback starts within 11 seconds
    And the picture stops within 20 seconds
    And the runway bar appears within 1 second of the picture stopping
    And the player shows "Reconnecting 1/4" within 10 seconds of the picture stopping
    And playback resumes within 12 seconds of the reconnect
    And the health log recorded every reconnect attempt

  # C5 drop: the server closes cleanly at 12 s; the buffered six seconds play out, then the
  # reconnect starts within 2 s of the picture stopping.
  @timeout:90000
  Scenario: A dropped stream reconnects when the picture stops
    Given the channel "News One" streams through the "drop;at=12" fault profile
    When I tune to "News One"
    Then playback starts within 11 seconds
    And the picture stops within 20 seconds
    And the player shows "Reconnecting 1/4" within 2 seconds of the picture stopping
    And playback resumes within 12 seconds of the reconnect

  # C5 reset: an RST is a fetch error — the reconnect is immediate.
  @timeout:90000
  Scenario: A reset socket reconnects at once
    Given the channel "News One" streams through the "reset;at=12" fault profile
    When I tune to "News One"
    Then playback starts within 11 seconds
    And the picture stops within 20 seconds
    And the player shows "Reconnecting 1/4" within 2 seconds of the picture stopping
    And playback resumes within 12 seconds of the reconnect

  # C5 eof + C6 shape: an empty 200 is a drop before any media; every retry gets the same, so the
  # budget (1+2+4+8 s) ends in the Retry card naming the cause.
  Scenario: An empty body reconnects immediately and ends in a Retry card
    Given the channel "News One" streams through the "eof" fault profile
    When I tune to "News One"
    Then the player shows "Reconnecting 1/4" within 4 seconds
    And the player offers Retry within 30 seconds
    And the failure reads "The provider sent an empty stream"

  # C6: headers and then silence — the first retry inside 10 s, the card inside 60 s.
  @timeout:90000
  Scenario: A dead connection is never an endless spinner
    Given the channel "News One" streams through the "dead" fault profile
    When I tune to "News One"
    Then the player shows "Reconnecting 1/4" within 10 seconds
    And the player shows "Reconnecting 2/4" within 25 seconds
    And the player offers Retry within 60 seconds
    And the failure reads "The provider stopped sending data"
    And the health log recorded every reconnect attempt

  # C7: one 503 in front of the player (the probe eats the first), then it plays; no error.
  Scenario: A single 503 is retried without an error
    Given the channel "News One" streams through the "fail-first;n=2;status=503" fault profile
    When I tune to "News One"
    Then playback starts within 14 seconds
    And the player never offered Retry

  # C8: a provider stuck on 503 spends the budget inside 30 s; Retry is focused, names the status,
  # and works once the provider recovers. Every attempt is two requests (the probe's ranged GET and
  # the player's), five attempts spend the budget, so the eleventh refusal is the last: the Retry's
  # own request is the first the provider serves.
  @timeout:90000
  Scenario: A provider stuck on 503 ends in a focused Retry that names the status
    Given the channel "News One" streams through the "fail-first;n=11;status=503" fault profile
    When I tune to "News One"
    Then the player offers Retry within 30 seconds
    And the failure reads "HTTP 503 from provider"
    And "Retry" has focus
    When I press ok
    Then playback starts within 14 seconds of the retry

  # C14: a reconnect never blocks the remote — the info overlay opens and a zap lands.
  Scenario: Input is never blocked while reconnecting
    Given the channel "News One" streams through the "dead" fault profile
    When I tune to "News One"
    Then the player shows "Reconnecting 1/4" within 10 seconds
    When I press ok
    Then I see the bottom info overlay
    Given I zapped to channel 7 "Sports Arena"
    Then playback goes fullscreen on channel 7 "Sports Arena"
    And the player no longer shows Reconnecting

  # C10: a 0.7x source rebuffers every ~20 s but is never a fatal error, and Stream info names it.
  @timeout:90000
  Scenario: A starved source rebuffers, never fails, and the diagnostics name the cause
    Given the channel "News One" streams through the "starve" fault profile
    When I tune to "News One"
    Then playback starts within 14 seconds
    And playback rebuffers at least once within 40 seconds without a reconnect
    When I open the channel panel
    And I long-press ok on the row "News One"
    And I select "Stream info"
    Then the stream info row "Source rate" reads "slower than real time"

  # C11: hls.js retries the missing segment itself (1 s), the gap is at most one segment.
  Scenario: A single 404 segment is skipped and playback keeps going
    Given the channel "HLS Live" streams through the "hls-404;seq=1" fault profile
    When I tune to "HLS Live"
    Then playback starts within 12 seconds
    And the picture keeps playing for 10 seconds without a reconnect

  # C12: a playlist that stops advancing starves the buffer; the reconnect reloads it.
  @timeout:90000
  Scenario: A stale HLS playlist reconnects like a stall
    Given the channel "HLS Live" streams through the "hls-stale;at=6;for=14" fault profile
    When I tune to "HLS Live"
    Then playback starts within 12 seconds
    And the picture stops within 20 seconds
    And the player shows "Reconnecting 1/4" within 10 seconds of the picture stopping
    And playback resumes within 15 seconds of the reconnect
