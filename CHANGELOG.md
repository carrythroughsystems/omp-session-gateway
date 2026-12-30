# Changelog

All notable project changes will be documented here.

The format is based on Keep a Changelog and Semantic Versioning.

## [Unreleased]

## [v0.16.0] — 2026-12-30

This release uses stock OMP v19.9.0 as its engineering baseline. The 3 changelog entries below record the changes since v0.15.0. Historical receipts do not qualify these bytes.

### Changed

- Refresh the host baseline and embedded browser client to OMP 19.9.0. The browser draws
  `generate_image` and `generate_media` calls from saved sessions; new media generation arrives as
  `eval` calls. Browser guests see a warning when a retry switches models. The minimum host
  stays at OMP 18.1.20.

### Fixed

- After you answer the last open request, the session no longer says **all clear** while requests
  you put on hold are still waiting; it shows how many are on hold.
- Sessions created from **New session** stay in the list when idle: the gateway exempts the Tern
  tabs it creates from **Hibernate idle panes**, which Tern 1.0.6 turned on by default. Sessions
  you start in Tern yourself still leave the list after an idle hour unless you turn it off.

## [v0.15.0] — 2026-12-18

This release uses stock OMP v19.8.2 as its engineering baseline. The 5 changelog entries below record the changes since v0.14.0. Historical receipts do not qualify these bytes.

### Added

- Session cards and trays show **Approval**, **Question**, or **Other dialog** when OMP
  reports the request kind.

### Changed

- Background alerts and app badges cover approvals (including plan reviews) and questions.
  Other dialogs stay in **Needs you** without a push. Older hosts and requests of unknown
  kind keep the previous alert behavior.
- Refresh the stock OMP baseline and embedded browser client to 19.8.2. Long prompts scroll,
  and the browser marks preselected choices while keeping Send explicit.

### Fixed

- Name a failed required check on a release-driver pull request in the driver's idle detail and post
  it once to the tracking issue, instead of waiting silently for a rerun nobody was told to start.
- Prove an upstream canary rewind from the ancestry of the next prompt instead of the terminal
  status line that OMP 19.7.0 removed, which had failed the Linux canary on every newer release.

## [v0.14.0] — 2026-12-06

This release uses stock OMP v19.4.6 as its engineering baseline. The 4 changelog entries below record the changes since v0.13.0. Historical receipts do not qualify these bytes.

### Changed

- Refresh the host baseline and embedded client to OMP 19.4.6. View and Control show GitLab results
  and cross-worktree edit notices while retaining support for stock OMP 18.1.20 and newer.

### Removed

- Send Web Push alerts only when a session needs input, not when it goes idle.

### Fixed

- Check that rewinding revokes the old collaboration links on OMP 19.2.0 and newer, while keeping
  the in-place rewind check for older hosts in the upstream canary.
- Match Windows canary and qualification discovery to the OMP launcher or the direct child
  that can publish the named pipe on OMP 19.4.2 and newer.

## [v0.13.0] — 2026-11-25

This release uses stock OMP v19.1.1 as its engineering baseline. The 14 changelog entries below record the changes since v0.12.0. Historical receipts do not qualify these bytes.

### Added

- When a new Tern session's command ends before OMP can be opened, OMP Sessions points to the
  kept-open tab instead of waiting for the adoption timeout.

### Changed

- Move the toolchain and the release runtime floor to Bun 1.4.5, a Bun security release:
  installing this release needs Bun 1.4.5 or newer. Earlier releases keep their qualification.
- Adopt new Tern sessions sooner by overlapping preflight checks and refreshing OMP discovery
  with bounded backoff after Tern reports the session-file basename.
- Run independent `omp-gateway doctor` probes concurrently to shorten diagnostics.
- Request the first session list alongside fleet configuration to show the directory sooner.
- Advance the independent host engineering baseline to stock OMP 19.1.1 with measured source and
  native pins; retain the minimum host and published qualification.
- Refresh the embedded client and wire dependency to exact OMP 19.1.1 source: rejoin instead of
  going live when a later welcome fails to apply, keep finished streaming Markdown blocks' DOM,
  nest bash tool-command cards, show brief intent labels and answerless web-search excerpts; keep
  View guards on the new resume and deliver-queue senders and older hosts' xd:// and artifact://
  rendering.
- Send navigations and same-origin `/api/` requests directly to the network in browsers with
  service-worker static routing, so those requests do not wait for the worker to start.
- Serve static text assets with Brotli or gzip, compressed in memory at startup, and revalidate
  unhashed shell files with `ETag`. API and bootstrap responses and the release archive are
  unchanged. Text assets and shell files no longer answer byte-range requests.

### Fixed

- Leave the session rows in place when a directory refresh changes nothing. A tap that spanned
  such a refresh was dropped and keyboard focus could move. A refresh that changes a row still
  replaces the list. Row actions now use the current session generation and request.
- Run the advisory Percy upload with the CLI's release check disabled, so a newer `@percy/cli`
  release no longer prints the update warning that failed every finalized upload.
- Keep Tern session creation available when a pane in the window has a long title or argument,
  or a tab is deeply split; such unread metadata no longer invalidates the whole inspection.
- Add a `credentials_only` mode to the droplet qualification workflow. It stops after the secret
  and Tailscale key preflights, so expired hosted credentials are found before a campaign starts.
- Keep the Android Push coordinator-restart phase from thawing every frozen app: Play Services
  state is read only after a restart clear has failed, and a restarted worker fails typed.

## [v0.12.0] — 2026-11-13

This release uses stock OMP v18.20.0 as its engineering baseline. The 5 changelog entries below record the changes since v0.11.0. Historical receipts do not qualify these bytes.

### Changed

- Rewrite the README and documentation for their readers: the usage guide follows the app's
  current screens, the operations guide puts the one-host path before optional features, and
  dated records move to labeled tails in each document.
- Advance the independent host engineering baseline to stock OMP 18.20.0 with
  measured source and native pins; retain the minimum host and published
  qualification.
- Refresh the embedded client and wire dependency to exact OMP 18.20.0 source:
  bounded guest resync, HTML-form Ask and named task/step results, with local
  safety patches and older-host rendering retained; show the host's result text
  for a form Ask without answers, and open a subagent transcript only by the
  agent id the host reports; recognize its positive counted rewind status in the
  canary without accepting failed or zero-turn text.

### Fixed

- Correct documented names and paths: the push state file is `push-state.json`, the Windows
  scheduled task is `OMP Session Gateway`, a custom OMP discovery directory is
  `~/<PI_CONFIG_DIR>/run/collab-hosts`, and `doctor` runs up to three conditional checks.
- Run the Windows qualification lane's RDP client without a console display and fail immediately
  on client exit, with bounded controller-local startup probes and typed cleanup-settled failures.

## [v0.11.0] — 2026-11-10

This release uses stock OMP v18.18.0 as its engineering baseline. The 6 changelog entries below record the changes since v0.10.1. Historical receipts do not qualify these bytes.

### Changed

- Show offline, tailnet, desktop, gateway, and reconnecting states without the amber warning
  color, which now means only that a session is waiting for you; access denial stays red.
- Replace the mark with "Portal" across the app icons, public site, and artwork, and give Android
  notifications a monochrome status-bar badge instead of the full-color app icon.
- Redesign **OMP Sessions** as the monochrome "Signal" system (ADR-049): color now marks only
  state (green live, amber your turn, red denied), the theme follows the system's light or dark
  scheme, text is self-hosted Geist, and the directory is one toolbar row, one elevated request
  card, plain rows, and floating trays with drawn icons.
- Make the public site follow the system color scheme and serve the same self-hosted Geist
  files as the app; rendering the banner and social card no longer contacts Google Fonts.

### Fixed

- Hide the in-session Hold action when the client acknowledges the last Ask section, even while
  directory metadata is delayed, and reject stale Hold actions for answered requests.
- Restore the inset of the embedded request card on phones, where the client's compact composer
  padding had left the card's label against its top edge.

## [v0.10.1] — 2026-11-09

This release uses stock OMP v18.18.0 as its engineering baseline. The 37 changelog entries below record the changes since v0.10.0. Historical receipts do not qualify these bytes.

### Added

- Record bounded, closed fleet attention diagnostics in the physical Android Push lane (worker
  shown state, per-arm push-entry and showNotification counts, process freezer state,
  notification rate-limit refusals) without delaying delivery verdicts, and add a
  `legacy-head-identity` development step that reaches fleet identity in full-lane order.
- Add isolated Android fleet Push development steps with campaign/Pixel lease refusal and the
  existing restoration proof. Read notification identity from Android first and reuse unchanged
  worker metadata instead of evaluating frozen processes; partial runs remain Tested, not Qualified.
- Extend physical Android Push qualification with fleet enrollment, notification detail levels,
  races, taps, stale taps, outage, coordinator restart, revocation, sink sweep, and restoration.
  Fleet phases use an attached DevTools observer and do not claim process-cold wake qualification.
- Record closed restart-clear transmission, device receipt and observer scalars in the physical
  Android Push lane without changing its assertions, timeouts or published product bytes.

### Changed

- Document the once-only replacement alert for a pending local ask after a home-gateway restart,
  preserving exact clears and stable remote requests.
- Cap listener request bodies at 64 KiB before dispatching them to HTTP handlers.

### Removed

- Remove retired fork-era IPC events from the closed qualification-log vocabulary.

### Fixed

- Cap user-specified math dimensions at 100 em to prevent oversized transcript spacers.
- Show normal empty-directory guidance while alert coverage is still being checked, reserving
  the incomplete-host warning for known gaps and keeping All clear blocked until coverage is known.
- Skip unchanged remote directory renders, preserve row focus and busy states, and keep live-region
  retry controls stable during routine updates.
- Rate-limit repeated unreadable OMP discovery diagnostics, retaining suppressed-event counts.
- Bound doctor version probes to five seconds and cap version and session-response bytes.
- Reuse only remote observations requested after the receipt capture for periodic fleet alert
  reconciliation, without duplicate remote polls or overruling newer push receipts.
- Count an unreachable host's asks from what the phone learned: an ask cleared by push is no
  longer counted again during the outage, and opening the app while a host is unreachable counts
  that host's asks instead of showing the plain marker (#598).
- Strip tabs and line breaks from session, fleet, and notification labels.
- Reject display labels over 2,048 UTF-16 units before normalization to bound parser work.
- Bound local and remote launches to 10 seconds and background alert setup requests to 5 seconds.
- Enforce the documented 100-record local triage limit, keeping the newest records of a larger set,
  and retire transition names for removed sessions.
- Sanitize Markdown image sources in settled and streaming messages without letting malformed
  URLs disable surrounding Markdown formatting.
- Send Web Push messages to each browser subscription one at a time, in order and at least one
  second apart, after a Pixel received only one of two pushes accepted milliseconds apart; each
  device is paced separately.
- Require the exact pinned Bun runtime in the release builder and signed-release workflow.
- Qualification: Android acceptance and Push lane radio restoration now prove that the Pixel
  resolves public names, reconnecting its Tailscale VPN at most once, so a radio cycle can no
  longer leave later Push registration or relay access failing while the tailnet still works.
- Align published schemas with additive OMP metadata, Control request identities, and fleet origins.
- Accept typed fleet failure events in qualification logs without stopping the daemon
  on push errors.
- Stop discovery polling, opened services, a half-opened fleet coordinator, and the qualification
  log claim when any serve startup step fails.
- Preserve literal percent and dollar characters in systemd units: specifiers are doubled in every
  path token and variable references only on the command line, and the staged-program readers
  recognize both spellings.
- Skip unchanged fleet state writes and redundant reconciliation of identical source updates.
- Recover background notification delivery from malformed stored worker state while preserving valid
  legacy notification ordering records.
- Retry transient release-download failures when qualification lanes fetch pinned tools: doctl,
  cosign, gh and Bun for the Debian droplet, and the Windows guest's Bun, Tailscale and OMP
  native archives.
- Arm the physical Push lane's post-push fleet badge checks before the push that thaws Chrome, so
  a browser Android refreezes within seconds of delivery can no longer strand the worker read.
- Retry transient release-download failures when qualification lanes fetch pinned tools: doctl,
  cosign, gh and Bun for the Debian droplet, and the Windows guest's Bun, Tailscale and OMP
  native archives.

### Security

- Reject shared-parser JSON nested beyond 64 levels with a protocol validation error.
- Omit droplet network addresses from retained provider-response evidence.
- Restrict tool-result thumbnails and opened blobs to JPEG, PNG, WebP, and GIF images,
  rejecting HTML and SVG content.
- Refuse Serve identity and fleet feeds when the request host differs from the public origin host.
- Scan published site HTML, stylesheets, XML, and text for capabilities and private identifiers.
- Pass the qualification teardown's Tailscale API credential to curl through stdin, not argv.

## [v0.10.0] — 2026-11-07

This release uses stock OMP v18.18.0 as its engineering baseline. The 17 changelog entries below record the changes since v0.9.1. Historical receipts do not qualify these bytes.

### Added

- Detect embedded collaboration-client source and helper drift in the daily upstream canary,
  reporting exact blob changes and local-patch overlap in distinct implementation issues without
  requesting a release or changing pinned sources, candidates, or release state.
- Add opt-in home-gateway fleet notifications with owner/device-bound source grants, bounded SSE
  pullers, private restart reconciliation, coverage-aware Push v3 badges, and unchanged legacy
  Push v2.
- Enable selected hosts' background alerts from the home PWA, with per-host coverage, direct grants,
  safe remote taps, and durable worker ordering. Cross-host asks follow first observation on this
  page; configured host order breaks ties, and that in-memory order resets after a cold load.
  Badge reconciliation keeps fresh hosts usable while a notification's launch is in flight.
  Unsupported or unselected fleets do not poll in the directory; Hold and Requeue stay device-local.
  Enrollment owns worker mode until it finishes, then follows actual device selection even on
  failure; unacknowledged mode changes retry on the next foreground trigger. Legacy resets replace
  the fleet badge with local asks. Unknown worker support and coverage never claim All clear;
  recovered or superseded observations reconcile again. Badge counts exclude withdrawn hosts;
  Reconnect replaces rejected grants. Alert taps wait for focus and its refresh, keep their source
  stable through launch, and preserve the selected directory scope.
- Add opt-in fleet notification source grants and identifier-only machine feeds with private
  verifier storage, discovery-warm snapshots, strict coordinator trust, and rollback projection.
- Allow an administrator-configured Tern window slot for opt-in session creation and all
  inspections, failing closed without fallback while preserving the unconfigured CLI behavior.

### Changed

- Refresh the embedded OMP client and exact wire dependency to v18.18.0, adopting shared wire
  helpers, job-intent labels and exact-width Markdown code spans while retaining older-host wait
  results and gateway phone controls. Record active/retired patches and exclude offline viewers.
- Settle a failed campaign's unknown or confirmed outside effects only from its owner's residue
  proof: zero Windows qualification tailnet nodes, zero active device-cloud vendor sessions, a
  verified Pixel baseline, or restored readiness. The release driver then clears that campaign's
  lease itself; unproven residue keeps the maintainer stop.
- Move the OMP host engineering baseline to published v18.18.0 with independently verified
  source, package, and native pins. Registry v1, discovery/query, relay framing, the minimum
  host, and Bun 1.4.4 are unchanged. Exact-version canary run 42337262675 passed all eleven
  Linux and eight supported Windows stages as Tested evidence, not release qualification.
  The embedded client stays at v18.12.6; bash shell-trace byte arrays retain its text fallback.

### Fixed

- Record outstanding fleet asks only after push acceptance for exact restart reconciliation; release
  cancelled sends immediately, retry transport failures after each delivery's own 30-second cooldown
  without changing clear sequences, and exclude grant-less sources from badges and stale retention.
- Return deselected fleet devices to unchanged local Push v2 delivery while remote clears drain.
- Keep fleet grant credentials available during renewal writes and concurrent authentication or feed
  opening, then reconnect with the durably renewed expiry.
- Clear outstanding remote alerts when a notification source answers 404 instead of retaining them
  as stale alerts.
- Record device-cloud journey and record-audit failures and Windows physical-client navigation
  failures as typed outcomes at their lane phase, and other errors at the phase their lane last
  checkpointed, instead of `unknown` at the lane's first step. WinRM helper diagnostics keep the
  exception class when redaction alters a frame name.
- Qualification journeys now name the closed connection state (chip state, relay or gateway
  unavailable, online) when a View or Control collaboration shell does not connect, instead of an
  unclassified timeout.
- The Windows lane's physical Pixel check now starts Chrome fresh, so a browser process that lived
  through the Push lane's Wi-Fi/cellular/Airplane sequence can no longer fail its View as
  "Relay unavailable" while tailnet traffic still works.
- Before its View, the Windows lane's Pixel check proves the phone's browser reaches the
  collaboration relay, allowing one Tailscale reconnect, and otherwise fails with that cause instead
  of a View timeout.
- Qualification: an Android Chrome evaluation that CDP rejects because a navigation replaced the
  page's default execution context now waits up to 15 seconds for a new one, without re-running,
  re-attaching or navigating; destruction, timeouts and page exceptions still fail at once.

## [v0.9.1] — 2026-11-06

This release uses stock OMP v18.17.0 as its engineering baseline. The 26 changelog entries below record the changes since v0.9.0. Historical receipts do not qualify these bytes.

### Changed

- Move the toolchain and next release's Bun runtime floor to 1.4.4 for current OMP compatibility
  and the brotli, HTTP/3 QPACK and compromised emSign trust-store fixes; preserve published
  qualification.
  `media:check` stays red until the README media is recaptured under 1.4.4 in a follow-up PR;
  provenance is never hand-edited.
- Refresh the README media with seeded Working and Idle activity on every directory row and
  plain-language board copy, and re-render the social preview and banner from committed sources
  (`bun run media:brand`) with the current repository and promise.
- Redesign the public site around the product's real screens: a true-size phone capture in the
  hero, the three-step flow as cropped details of the raw PWA captures, a what-runs-where
  pipeline, the security invariants as a grid, on-page one-time setup with copy buttons, and a
  version-free supported/qualified summary. Self-host Space Grotesk and JetBrains Mono latin
  subsets as first-party site assets, stage the three directory captures at deploy time instead of
  the composite board, and render the status page's lane table as cards on phones.
- Run all seven required checks for merge groups and preserve pinned direct release-bot merges.
- Move the OMP engineering baseline from v18.12.5 through v18.16.0 (#557) to published v18.17.0
  (#559), with pins derived by `scripts/upstream-pins.ts`. Registry v1, the discovery file format
  and socket paths, the relay protocol, and `collab.autoStart` are unchanged from v18.12.5, and the
  embedded client stays at v18.12.6. Exact-version canary run 42239663270 passed all eleven Linux
  stages and the eight supported Windows stages (`new-generation`, `fork`, and `branch-rewind`
  skipped by design on Windows) as Tested evidence. No qualification is claimed; published v0.9.0
  stays qualified on OMP v18.12.5.

### Fixed

- Require the Pixel's live tailnet VPN after every acceptance lock, Airplane and Doze cycle without
  disturbing the measured browser; prove HTTPS reachability after the journey during equipment
  restoration. Fail precisely before later stages if the path is lost, retaining private
  boolean/timing evidence without automatic remedies.
- Report the upstream canary's resolved OMP version, pre-flight failures, and Bun engine requirement
  in summaries and failure issues, and expose successful scheduled runs correctly.
- Recheck Windows launch and Pixel lifetimes, provider-response deadlines and attached-firewall
  ownership at dispatch; bound development cleanup independently and retain exclusive Pixel
  custody until restoration completes.
- Keep directory coverage and launch feedback consistent through loading hosts, SSE keepalives,
  terminal session states, and cancelled notification or resume launches; retain the mounted
  generation on View-to-Control, preserve expired-route notices through unchanged snapshots,
  and prevent delayed transitions from remounting disposed shells.
- Wake and unlock Android, then send HOME before the published-byte smoke's installed-WebAPK
  launch; re-launch once after ten seconds without extending the focus deadline, and retain
  only bounded private activity, power, and keyguard evidence when focus never arrives.
- Require alias-matched outbound clear acknowledgements before Android Push overlap recovery
  re-arms using settled clear-only proofs, including removed fixture hosts. Retain typed delivery
  timeouts and late sampling at actual execution expiry without changing local-timeout or GCM
  attribution, preserve clear failure causes, and share standalone failure IDs with the runtime.
- Tighten browser-evidence linting for child-block response reassignments and static string aliases,
  and prove delayed-resume Hide reconciliation retains an unchanged-generation dismissal.
- Preserve actionable private browser failures and original qualification errors when outcome
  publication fails; bound Wi-Fi-cycle checkpoints by cancellation, the execution deadline and
  30 seconds, retaining unknown mutation status until re-enable and restoring radios on failure.
- Require readiness proof on execution-bearing passed qualification receipts, preserve controller
  expiry attribution and abort causes in Push failures, and reject fractional readiness durations.
- Stop every release-driver job binding mismatch with a durable diagnostic instead of re-planning
  forever, and stream qualification output into bounded, byte-exact private tails.
- Keep qualification preflight effect-free, retain Windows cleanup failures across recovery,
  preserve Pixel cleanup-failure origins, prevent ambiguous BrowserStack record DELETE replay,
  and restore the Pixel under a fresh owner.
- Retain bounded private smoke-child output and original failure causes before release-driver
  terminal evidence, and preserve nested Android command logs before removing smoke staging.
  Keep public diagnostics sanitized and leave staging intact when diagnostic retention fails.
- Let Android acceptance use a bounded top-level HTTPS health navigation of an owned tab when
  the host drops ICMP, for example with macOS firewall stealth mode. Chrome's Local Network Access
  blocks the same request from an opaque document. Retain which probe satisfied admission in
  private evidence, preserve owned browser cleanup, and keep qualification preflights read-only
  and ICMP-only.
- Require the qualification Pixel to exempt Tailscale from Doze before qualification or smoke,
  with read-only admission and explicit operator setup to keep forced Doze from dropping the VPN.
- Prune older release-driver work checkouts after close and offer guarded dry-run/apply cleanup.
- Keep thousands separators in generated public release quantities without changing stored evidence.
- Generate release records on current main, refresh stale branches, and use smoke completion dates.
  Keep generator reads, writes, and consumed-fragment deletions within the checkout.
- Render OMP 18.17.0 `wait` message lists in View and Control with their senders and bodies
  instead of an empty `← anyone` card; keep rendering older hosts' single messages (#559).
- Retry the Windows qualification lane's WinRM admission and read-only probes after a refused
  connection or an unreachable host while a fresh guest boots, instead of ending the lane as a
  `helper_failed` harness error (#565).
- The background Push qualification lane reconnects the Tailscale VPN when the push socket stalls
  after Airplane-mode recovery and before releasing the Pixel, avoiding device-side delays (#567).
- Wait up to 60 seconds for the attestation visit's service worker to settle before the device-cloud
  journey navigates, avoiding the TestingBot Galaxy S25/S24 `uncontrolled` stall observed in
  `v0.9.1-prealpha.4` without weakening installed-shell readiness (#569).

## [v0.9.0] — 2026-10-27

This release uses stock OMP v18.12.5 as its engineering baseline. The 56 changelog entries below record the changes since v0.8.0. Historical receipts do not qualify these bytes.

### Added

- Qualification-only private rotating structured gateway logs and bounded Push send/ack evidence.
  Push recovery permits one evidence-backed fresh ask per phase, preserves existing delivery bounds,
  records late posts and per-delivery timings, and stops unexplained timeouts without retry. Durable
  write-ahead log health, retained-host raw-stream proof, explicit runtime protocol negotiation,
  outbound-clear acknowledgement, and drained cancellation preserve recovery evidence across failure.
  Synchronous log bursts coalesce durability barriers; retained-Mac proof paths remain POSIX on every host.
  Recovery binds opaque qualification aliases to the exact fixture ask before mutation. Bracketed log
  reads, committed rotation boundaries, durable local retention and sticky search-permission failures
  preserve evidence; bounded nested Android operations retain late-created targets and readiness late posts.
  An in-directory writer lease rejects unclosed histories even when failure writes are impossible.
  Unproven CDP target/forward cleanup blocks Pixel release; task restoration cannot reopen CDP.
  Re-arm rechecks generation before mutation, metadata timeouts retain late sampling, and post-evidence
  deadline checks plus bounded integer phase durations prevent stale delivery success.
  Writer/collector exclusion and atomic log-directory retirement close retention races; forced HTTP
  shutdown drains admitted handlers before releasing the durable writer claim. Readiness checks both
  delivery and clear budgets after awaited evidence, every persisted duration is a bounded integer,
  and network fallbacks preserve containment failures. Cleanup checks source-scoped v2 triage stores;
  guarded fixture asks reject a changed acknowledged session at the extension boundary. Portable
  fixture regressions prove Windows permission refusal without relaxing POSIX admission; bounded CLI
  startup failures retain fixed diagnostic booleans without extending the two-second exit assertion.
  Readiness failure timing starts before mutation and evidence-construction failure cannot skip
  restoration. Request attestation preserves containment on expiry; snapshot faults retain their
  identity, clear budgets include metadata work, and late samplers follow ask settlement and delivery.
- Automatic same-candidate qualification retries for validated, fully contained infrastructure
  failures: attempts 0–2, persisted 60/120-second backoff, immutable failed-attempt evidence,
  exact-owner lease retention and privacy-safe tracking comments. Product, harness, unknown,
  mixed, dirty and exhausted failures stop; historical device-cloud holds remain manual.
  Retry authority requires agreeing observed terminal evidence and original outcome/log digests;
  pending plans retain failed-job identity until launch, and probe the live OS lock without
  changing ownership. Receiptless retries require an explicit effect-free predecessor proof.
  All retries consume predecessor authority before renewed admission; standalone preflight is
  restricted to the initial attempt.
- Closed qualification failure and machine-outcome contracts, POSIX-only private atomic outcome persistence,
  and additive schema-3 receipt validation, including paired private readiness owner epochs and
  closed phases. Complete owner-bound failure graphs, effects-free preflight boundaries and
  containment-consistent outcomes fail closed; resumed attempts clear stale failure authority.
  Unknown, mixed, unresolved or unbound failures remain non-retryable; this change does not
  enable automatic recovery or reinterpret historical failures.
- Finalize failed stable campaigns after healthy siblings settle, complete independent OMP
  publication lifecycle proof, and retain typed collateral evidence for an unrestored Pixel.
  Add an effectful rig-readiness gate with device/service restoration before expensive fan-out, bounded owner
  cancellation, and exact-bound failed-attempt recovery without rewriting passed proofs.
  Fence fresh retry ordinals, validate every persisted receipt, preserve admission failure ownership,
  restore poisoned resources despite checkpoint failures, and reap remote fixture process groups
  before cleanup. Readiness and provider cancellation retain one failure allocator and terminal proof.
  Fence every retained-Mac command path after unproved termination, retain command owners through
  settlement, preserve passed publication proofs on relay teardown failure, validate execution and
  artifact bindings before writes, and restore every readiness owner despite persistence failures.
  Keep cleanup/reconciliation/persistence failures monotonic across later successful cleanup;
  preserve failure identities and Pixel poisoning through terminal writes. Unify shell uploads,
  PTYs and reboot ownership behind whole-process-group settlement, retain fixtures for unresolved
  cloud/Push owners, and propagate Windows physical-client/restoration cancellation. Readiness
  explicitly does not yet restore byte-identical private installation state.
- Structured Windows transport failure evidence, bounded read-only reconnects, deadline-aware
  subprocess reaping, and interrupted-upload reconciliation without write replay. Cleanup skips
  confirmed-absent guests and treats guest-command failures as diagnostic only after VM destruction,
  while retaining independent firewall, tailnet, Pixel, and vault containment requirements. Commit
  containment before deleting recovery state; fence incomplete same-epoch uploads, unknown process
  exits, legacy staging without upload claims, and cancellation races instead of recovering them
  as successful work. Retire the old epoch vault before replacing development identity, and require
  settled provider inventory before cleanup completion. Fence every guest mutation with durable
  single-shot claims, preserve committed containment during retirement failures, and share one
  allocation/admission deadline from before firewall creation. Refuse cancelled final evidence
  and contradictory transport status; keep POSIX signal-escalation coverage off Windows runners.
  Check allocation expiry immediately before creation POSTs, settle firewall-only recovery vaults
  without false ownership vetoes, contain cancelled development attempts, and reject late poll
  success. FreeRDP input failures reap their child; resumed admission retains stability evidence.
  Retained-state refusals and preflight failures enter independent containment; expired local
  budgets carry typed controller-deadline evidence. Completed admission resumes under reconnect
  bounds, and expired creation authority cannot consume the private creation counter.

### Fixed

- Retain redacted qualification cause chains and stacks on private CLI stderr, plus an exclusive
  private readiness browser-substep diagnostic with the CDP method, without changing receipts.
  Preserve causes across lane ownership and deadlines, bound private bytes, and keep diagnostic
  retention failures outside the sanitized failure graph. Preserve ordinary caught errors and
  aggregate readiness metrics, redact nested opt-out markers before emission, and propagate
  whole-chain diagnostic flags without duplicating abort roots.
- Accept fully acknowledged Push fan-out for one request alias, retain bounded recipient/send/ack
  counts, and refuse stale retained-rig subscriptions before the readiness ask. Attribute browser
  baseline failures to closed browser/CDP substeps while preserving restoration and operator-only
  subscription recovery. Bind readiness counters to the final snapshot, require lock-screen
  presentation and clear proofs, reject out-of-order telemetry, and preserve execution deadlines.
  Detect a disconnected Pixel GCM transport before browser capture or any ask, try one bounded
  Wi-Fi reconnect, and fail fast with typed infrastructure evidence and a censored private sample
  if it remains disconnected; retain additive readiness booleans and restore the device baseline.
  Keep command and reconnect deadlines distinct, reject malformed/duplicate connection flags,
  retain censored context across all failure exits, avoid pre-browser notification cleanup effects,
  and stop exhausted GCM remedies for diagnosis rather than granting another campaign attempt.
  Reject every malformed connection-label prefix and preserve completed Push context through
  enclosing checkpoint, deadline and restoration failures without putting private samples in receipts.
- Retain bounded, byte-exact qualification child stdout/stderr in immutable private release-driver
  job logs for successful and failed campaigns, retries and preflights before terminal publication.
  Bind both logs into the retry plan's job digest without changing sanitized diagnostics or public
  announcements.
- Re-enter only the current process's retained development Pixel lease during automatic cleanup,
  bounded by its fresh cleanup deadline; preserve foreign or changed ownership. Attribute
  execution-clipped helper timers to controller expiry, recheck rejected mutations, and guard the
  resource lifetime at final guest dispatch. Parse complete Windows fetch options and the same
  dispatcher's GET-only gate; reject overriding options and legacy unguarded callbacks.
- Retain an initial Windows development guest only for a typed, known-disposition product assertion;
  contain infrastructure, authentication, harness, unknown, and expired attempts. Guard firewall-rule
  POSTs after refetch, helper spawns after checkpoints, and every owned effect boundary; reject late
  successful or failed observations with one positive-budget guard instead of launching 1-ms probes.
  Arm subprocess cancellation before work and switch provider/guest/Pixel dispatch to the cleanup owner.
  Admit only reviewed guarded Windows fetch forms in repository policy while preserving GET-only retries.
- Contain browser CI flakes with one CI-only retry across both mobile Chromium and cross-engine
  core suites, closed privacy-safe attempt reports and summaries retained for 14 days, and a
  weekly/manual seven-day flake budget with fail-closed evidence coverage. Local runs keep zero
  retries and prepare PRs still execute their own required checks. Reject response-completion,
  request-finished and network-idle readiness waits in e2e; the delayed-resume tray race now waits
  for an applied local row transition while its remote snapshot remains held.
- Derive browser flake outcomes from attempt/expected-status evidence, bind HTTP-assertion lint
  exemptions to the same lexical response, and assess coverage from actually executed browser
  jobs so cancellation/selective reruns do not invent missing evidence. Validate explicitly pinned
  fleet targets separately from workflow heads; version-2 cohorts exclude pre-contract reports.
  The delayed-resume regression also waits for remote generation reconciliation before asserting
  that the mounted foreground shell was not superseded.

### Added

- Opt-in **New session** creation in Tern from administrator-approved project, working-copy, and
  profile choices on the execution host, with durable identity-scoped idempotency, lossless local
  block/pane and basename correlation, OMP-native adoption into **Control**, conservative
  interrupted/unknown outcome handling, and automatic `tern` removal on rollback with
  `<configDir>/config.pre-rollback.json` backup ([ADR-043](docs/DECISIONS.md#adr-043--opt-in-tern-creation-with-omp-native-adoption)).
  The PWA's **Create and open Control** wizard shows progress as three steps, replays a
  lost-acknowledgement request only within one hour, and never recreates on an uncertain outcome.
  Embedded sessions report snapshot progress (`Joining session… 43%` / `Reconnecting… 43%`) in the
  connection status chip and accept an optional memory-only **First task** draft once into an empty
  writable Control composer without auto-sending; native **Open in Tern** handoff remains
  upstream-blocked on Android ([tern-sdk #143](https://github.com/stencil-hq/tern-sdk/issues/143))
  and deferred on desktop.
- Resumable, skippable first-run trays for connection facts, optional background alerts, and
  View versus Control, reusing the existing tray and notification control. The bounded
  `omp.sessions.first-run.v1` record stores only step and timestamp. A same-scope queue clearance
  gets one emerald all-clear arrival, mirrored by the shell's answered check draw-in; fresh
  loads, routine refreshes, scope changes and reduced motion remain still (ADR-042).
- Unify Settings, Troubleshooting, Hide/Undo and request Options in one native tray system.
  Open request connects inside an amber tray and expands into the same live session without
  replacing its client, socket or composer draft. Nested focus/back, grip dismissal, safe areas,
  paused Undo expiry and reduced-motion paths share one implementation (ADR-041).
  Requests use one session-identity header and a flat client frame; Undo is a compact
  tile/copy/action notice, and the hero's quiet Options chip is visibly tappable.
  Keep successive requests coordinated with expansion and cancellation, let foreground choices
  supersede background resume, and return keyboard focus to the request after closing its tray.
- Document same-uid/private-ACL discovery for isolated OMP HOMEs and the unchanged
  18.12.5→18.12.6 collaboration contract; extend the local lifecycle proof with native-executable
  publication, real View/Control attach, restart and OMP-owned revocation checks, without changing
  the engineering baseline lock.
- Give every session the identity Tern shows for it: a light tile holding the title's leading
  Nerd Font icon (or a monogram) with the session state as a corner badge, two-line titles, and a
  metadata line of whole facts (project · state · uptime with day units · model) that wraps
  between facts instead of truncating each one; hosts appear only while several are in view,
  the host picker becomes one compact scope control, `Hide` becomes an icon-only control with the
  same accessible name, and incomplete host coverage shows an amber dot.
- Move between the directory and a session with a shared-axis slide in which the tapped tile
  becomes the session header's tile, and move rows when a session changes group, is hidden, or
  returns, with the heading cross-fading between `Sessions` and `Needs you` — Material emphasized
  curves, 200–400 ms, typed same-document view transitions gated on a structural signature so a
  routine refresh never animates; `prefers-reduced-motion` and unsupported browsers render the same
  DOM without motion; a row keeps its tile and facts while its session opens (ADR-040).

### Changed

- Show one connection-interruption story in the directory banner, reserve host rows for
  independently failed sources, and keep routine refreshes quiet with no Retry action.
- Report host coverage as counts without repeating host names; mark cached sessions and their
  counts as listed rather than live, using one consistent “list as of” clock.
- Keep empty and host-filtered directories informative when coverage is incomplete, without
  claiming there are no sessions on an unreachable or unauthorized host.
- Remove Retry from access-denied hosts; restoring access requires an operator or identity change.
- Keep session outage names in the connection chip and recovery timing in the triage bar,
  without repeating the same warning.
- Show initial session joins as neutral progress until gateway/relay health reports a fault;
  keep the fault name visible in compact request trays as well as full sessions.
- Replace unavailable Create actions with recovery choices, distinguish uncertain creation from
  failure, and identify Create-and-Control as a privileged action.
- Refresh the embedded OMP client and wire pin to v18.12.6: coalesce streaming renders and parse
  only Markdown tails (#14728), take linear-time Markdown/math lexing (#13961, #14667), stop idle
  agent-drawer polling, and adopt the eval renderer rework. Vendor the pure-JavaScript marked fork
  without native dependencies; retain gateway capability, Ask/photo/speech, recovery, artwork,
  and Show earlier behavior, including coalescing-safe return-to-tail. Transcript PUA symbols
  use the gateway's self-hosted Nerd Font fallback; the host baseline remains v18.12.5.

### Fixed

- Keep failed local targets distinct from an open remote session, including Next, Hold, and withdrawn Control actions.
- Clear expired-target notices after successful list recovery instead of recreating a resolved failure.
- Restore Hold immediately when a target failure is dismissed while its list refresh is still pending.
- Build a newly opened session's title and Control action from the latest authoritative metadata.
- Show a shared empty-list clock only when the hosts' observation instants actually match.
- Preserve cross-host Next and Hold failure notices through updates from the session still on screen, until dismissal or target recovery.
- Mark target-host access denial in red, distinct from amber connection or launch failures.
- Reject an in-flight session launch when View or Control is withdrawn, including launches resumed after browser restoration.
- Keep a newer session choice authoritative even when its launch fails while an older browser restoration is waiting.
- Resume pending request previews after a browser back/forward-cache restore without reusing an old launch.
- Restore remote sessions and update their request triage even when local authorization or the local list is unavailable.
- Attribute failed cross-host Next-ask actions to the target host and refresh expired target lists without replaying a launch.
- Return failed or changed request previews to the directory without retaining an obsolete host-selection snapshot.
- Show independently confirmed remote empty lists and retain empty-observation clocks during quiet rechecks.
- Preserve local connection faults and recovery across phone backgrounding and remote-session opens.
- Withdraw local sessions and invalidate old live events after authorization denial from launch,
  creation, or embedded probes, not only directory-list requests.
- Keep remote expired-session and failed-launch feedback on that host instead of replacing a local fault.
- Explain withdrawn, expired, and retained-empty observations in All hosts and single-host directories.
- Restore the current directory scope after a request preview is denied or cancelled.
- Keep the named connection fault visible while retrying a failed first session list.
- Report a remote launch access denial on that host alone, preserving the local connection story.
- Keep accepted session creation attached to the same host when fleet configuration recovers.
- Distinguish an authorization-withdrawn list from an observed empty list, even after going offline.
- Keep remote observations stale and bounded while offline, and resume polling after scheduled
  recovery even when the browser never emits an online event.
- Give failed fleet bootstrap one banner owner and retry it when the local connection recovers.
- Preserve the last successful empty-list clock, accessible Listed vocabulary, and neutral
  checking copy in held queues and answer feedback.
- Render Nerd Font Private Use Area symbols in session titles with a self-hosted Symbols Nerd
  Font Mono subset, split into immutable, content-hashed WOFF2 chunks loaded and cached only on
  first use; keep ordinary text on system fonts and make no remote font requests.
- Refuse a missing Pixel Tailscale/DNS path to the configured gateway before Android acceptance
  navigation, with named reachability/adb diagnostics and a read-only parent admission gate that
  does not poison the shared Pixel lease before a mutating child has run (#430).
- Recount prepared changelog entry-count drift against `release-text.json` before qualification,
  preserving every bullet, the exact requested candidate and immutable release records (#436).
- Keep local 21-case visual validation required while making only Percy upload failures
  advisory, with visible local/upload outcomes and capability-free diagnostic artifacts.
  Snapshot queueing no longer claims confirmed submission before build finalization.

## [v0.8.0] — 2026-10-23

This release uses stock OMP v18.12.5 as its engineering baseline. The 39 changelog entries below record the changes since v0.7.7. Historical receipts do not qualify these bytes.

### Added

- Explicit `release_class=minor` release requests select the next minor version, bind that class
  through preparation and promotion, and fold an unpublished patch preparation into the new cut
  without rewriting immutable candidates. Scheduled and default requests remain patch-only.
- Opt-in multi-host federation via browser-direct CORS (ADR-036): `fleet.label` (defaulting to the first DNS label of the `http.publicOrigin` host, while loopback dev origins keep the literal host) and `fleet.targets` (up to 7 remote origins; 8 sources total with `local`), `http.trustedDashboardOrigins` (up to 8 canonical dashboard origins), `GET /api/v1/client-config` (`schemas/client-config.schema.json`; `404` on older gateways falls back to local-only with speech off, while an invalid or origin-mismatched `200` shows `Fleet configuration unavailable — reload this app` with the local directory still working), and exact-origin CORS admission in `apps/gateway/src/http-policy.ts` restricted to `GET /api/v1/sessions`, `POST /api/v1/sessions/:instanceId/launch`, and their authenticated `OPTIONS` preflights (which never consume launch rate-limit tokens; `requestHasTrustedDashboardContext`), refusing any foreign non-admitted `Origin` on `/api/` routes (except loopback `GET /api/v1/health`) with `403` before identity checks, with no server-side proxying and home-scoped Web Push.
- **All hosts** view and **Host** picker in **OMP Sessions**: host labels on every row, **Up next** hero card, **On hold** row, and active collaboration shell bar; browser-observed waiting order (`observed waiting order`) across hosts while preserving `ask.since` FIFO within a single host; truthful **All clear** and **No live sessions** states only when every host in scope has a fresh snapshot; remote polling every `10 s` while visible with a `5 s` request timeout, `35 s` stale grace (`Cannot reach this host from this app.`), and readable `403` → forbidden (`Access withdrawn.`) until **Retry** or foreground transition.
- Source-bound collaboration recovery and lifecycle: `CollabEmbedOptions.probeGateway` coalesces `GET <source>/api/v1/sessions` (`"healthy" | "unavailable" | "forbidden"`, with `"forbidden"` setting `gatewayHealth.state = "forbidden"` and showing `Access withdrawn` in the embedded shell chip without relay refresh or automatic probe retry) while keeping the default same-origin `/api/v1/health` probe when omitted, and `pagehide`/`pageshow` resume preserves the originating source binding.
- Speech input in writable **Control** (#380, ADR-037): documented OS keyboard dictation baseline (`Permissions-Policy: microphone=()`, help copy `"Use your keyboard's microphone key to dictate into this box. iPhone: Settings → General → Keyboard → Enable Dictation. Dictation never sends — tap Send when the text is right."`) plus opt-in in-page Web Speech recognition (`speech.browserRecognition`, `CollabEmbedOptions.browserRecognitionEnabled`, `SpeechInput`; `lang = navigator.language || "en-US"`, `continuous`, `interimResults`, one alternative, no auto-restart; watchdogs `10 s` start, `120 s` capture, `5 s` stop; bounds `128` segments, `8,000` code points, `32 KiB`) with the pre-start privacy disclosure `"Your browser or OS may send audio to its speech provider before any OMP prompt is sent."` and strict separation between **Use text** (draft insertion) and **Send** (prompt submission). Issue #380's installed-iPhone acceptance remains pending physical-device verification.
- Tern execution-environment guidance, qualification procedure, acceptance matrix, and 2026-10-22 developer-workstation smoke evidence (**Smoke-tested**, not CI and not release qualification: Tern `0.9.5` build `2863c37` on macOS Apple silicon with stock OMP `18.12.6` one patch release above the `v18.12.5` engineering baseline pin, two `dev-localhost` gateways, colliding `instanceId` rows, remote View/Control preflight and launch, prompt and ask round-trip, remote outage isolation, and injected `SpeechRecognition` UI smoke; Tailscale Serve, phone/installed PWA, Tern `/new`/`/fork`/reconnect, native browser speech recognition, and Pixel/iPhone keyboard dictation remain pending) in `docs/OMP_INTEGRATION.md`, `docs/COMPATIBILITY.md`, `docs/TEST_PLAN.md`, and ADR-038.

### Changed

- Document HTML responses extend `Content-Security-Policy` `connect-src` with configured `fleet.targets[].origin` (never `http.trustedDashboardOrigins`) and set `Permissions-Policy: microphone=(self)` only when `speech.browserRecognition` is `true`; API, SSE, problem, and static asset responses retain `connect-src 'self' wss://my.omp.sh` and `microphone=()`.
- Migrate device-local triage storage in `localStorage` to `omp.sessions.held-asks.v2` and `omp.sessions.dismissed.v2` carrying `sourceId` and `sourceOrigin`. `omp-gateway install` preserves `http.trustedDashboardOrigins`, `fleet`, and `speech` verbatim, while `omp-gateway rollback` to a retained runtime older than `FLEET_CONFIG_SINCE_VERSION` (`0.8.0`) writes the full authored document to `<configDir>/config.pre-rollback.json` (`0600`, refusing if that file already exists), removes `http.trustedDashboardOrigins`, `fleet`, and `speech` from `config.json`, and prints restore steps (install `0.8.0` or newer, replace `config.json` with the backup, restart, reload the PWA); the next release must therefore be `0.8.0`.

### Added

- Advisory Percy visual review of 18 deterministic, authored synthetic states across phone,
  810×1080 tablet and desktop CSS viewports, with fail-closed serialized DOM/resource canary
  guards and source/serialized layout parity. CI always validates locally and uploads only for
  same-repository PRs, main pushes and GitHub-hosted dispatches; forks and gateway-ci dispatches
  receive no Percy secret. No production source or runtime assets change.
- BrowserStack setup/baseline/renewal runbook and ADR-035 separating Percy visual review,
  TestingBot release deviceCloud, Automate fallback under ADR-032, and capability-free manual
  Live review. Sponsorship review is due 2027-09-20 before the 2027-10-20 expiry.

### Changed

- Update the development-only Percy CLI from 1.32.11 to 1.32.12; keep the pinned Bun
  runtime and bundled production dependencies unchanged.
- Add BrowserStack Automate Mobile as an immediate pre-write fallback for empty TestingBot
  iPad and Samsung Android pools, keeping iPhone/Home Screen Push TestingBot-only and targets
  sequential. Pin Local 8.9 under Rosetta with the documented single-user child-argv exception,
  shared CONNECT containment, private crash-cleaned config, vendor-qualified ownership,
  per-target release attribution, complete retained-record audits and verified record deletion.
  Persist signed artifact inventories only in private recovery progress, require every artifact
  absent before restoration, and re-audit crash cleanup or count unaudited deletions explicitly.
  Detect opaque failed-command media and canonicalize Local ownership through symlinked paths.
  Accept references only as whole HTTP(S) string values with one scheme/hostname occurrence and
  no comma; reject reference-like keys or other values, retaining the exact dashboard exemption.
  Require each pinned hostname's raw and canonical JSON census to equal accepted reference counts.
  Extend that census to bounded fixpoint percent-decoded text and a single decoded scheme per
  reference, with character-class-pinned dashboard paths/queries and no userinfo, ports or fragments.
  Persist an incident for any unbound pre-build reference instead of retaining volatile pending
  references; deletion/absence checks still proceed, but fresh cleanup cannot clear the incident.
  Atomically checkpoint post-audit artifact references with an incident while continuing only
  deletion/absence verification across crashes, and reject data/media keys using value classification.
  Keep DELETE and bounded absence checks running after post-audit validation failures by atomically
  recording an unvalidated-record incident and safely recovered strict-JSON whole-value references.
  Verify record/log absence before failing for missing inventory, and accept clean XML/text artifact
  404 or reviewed media-403 bodies after raw scans/censuses without falsely requiring JSON.
  Scan every non-media retained-surface body before rejection,
  whatever its status, including pre/post-audit errors and transient GET-retry bodies, and persist
  capability hits as incidents. Preserve monotonic cleanup stages and recovery dependencies on
  release failure.
  Identify retitled Local descendants by PID/birth lineage, not argv; prepare before owning a tunnel.
  Keep signed-log expiry limits explicit and refuse the fallback entitlement from 2027-10-20
  without a reviewed renewal. Public-page development probes do not qualify a release.

- Add explicit same-receipt device-cloud availability resumption: finish publication lifecycle
  before reporting a clean hold, preserve other passed qualification proof, and require one
  guarded operator authorization per immutable release-driver retry job. Infrastructure holds
  never pass qualification, auto-retry, or clear ordinary failures or foreign host ownership.
  Keep machine outcomes in atomic private per-phase files rather than noisy lane stdout, record
  every hold leaf, consume old resume eligibility before setup, bind both hold scopes to the
  immutable worker host/source/policy, and replay a failed unclaimed tmux launch in the same job.

- Widen TestingBot's modern iPhone and Samsung device pools with explicit OS floors and canonical
  Galaxy hardware checks; keep A55 disabled pending an observed hardware-code proof. Check free
  inventory during read-only preflight and distinguish typed availability holds (exit 75) from
  diagnostic failures without changing schema 3 or qualification claims. Audit every partial
  attempt for exact contiguous 16-character link windows, minimize vendor-logged page results,
  attest before opening capabilities, and stage the cloud fixture only under the Pixel lease.
  Keep targets sequential within the vendor's session limit, block queued Pixel lanes after any
  release failure, and audit raw plus canonical retained metadata, asset inventories and declared
  logs. A shared strict JSON parser rejects duplicate keys at every depth before discovering
  references, with a parse-site invariant against lenient bypasses. Application asset checks
  return only an in-page comparison boolean to vendor command logs.

- Move the OMP engineering baseline to published v18.12.5 (#423), with pins derived by
  `scripts/upstream-pins.ts`. Registry v1, the discovery file format and socket paths, the relay
  protocol, `collab.autoStart`, `packages/wire/src/index.ts`, and every collaboration and
  `collab-web` source are unchanged from v18.12.3. Within the tracked paths, only
  `docs/extensions.md` documents GitLab MR references for `ctx.annotations`
  (can1357/oh-my-pi#16361) and the version bumps touch `package.json`; neither changes what the
  gateway reads or sends. The embedded client remains at v18.4.2. No qualification is claimed;
  published v0.7.7 stays bound to OMP v18.10.2.

- Move the OMP engineering baseline to published v18.12.3 (#409), with pins derived by
  `scripts/upstream-pins.ts`. Registry v1, the discovery file format and socket paths, the relay
  protocol, `collab.autoStart`, and the collaboration `host.ts`, `registry.ts`, `settings.ts`,
  and `packages/wire/src/index.ts` sources are unchanged from v18.10.2. Session entries gain an
  optional `runtime` build identity (can1357/oh-my-pi#15680), a CLI guest's prompt-cache key
  changes (can1357/oh-my-pi#15467), and the `collab-web` eval renderer changes
  (can1357/oh-my-pi#12730); none changes what the gateway reads or sends. The embedded client
  remains at v18.4.2. No qualification is claimed; published v0.7.7 stays bound to OMP v18.10.2.

- Rewrite the README, public site home page, and operator and user documentation reader-first.
  The README leads with the product promise, demo, a three-step quickstart, everyday use, the
  privacy model, and a two-column supported-platforms table, and drops release-ledger prose,
  fork-era history, and the architecture diagram. New `docs/README.md` indexes every document by
  task (use, trust, build on, dated records) and new `docs/USAGE.md` explains the directory,
  View and Control, Needs you, hold and hide, background alerts, app installation, and error
  states from the phone holder's point of view. `docs/OPERATIONS.md` keeps its numbered headings
  but reads as a task guide with a configuration table, doctor check list, and
  troubleshooting-by-symptom table; installer transaction internals move to
  `docs/ARCHITECTURE.md`. `docs/UPGRADE_ROLLBACK.md` opens with upgrade, rollback, boundary
  recovery, and what rollback never does, and restores the v0.6.0–v0.7.0 predecessor sections the
  release ledger links. `docs/COMPATIBILITY.md` leads with the support table and a plain
  current claim. Stale current-state claims (v0.4.0 status, Windows and background Web Push
  "not yet qualified", the ADR-018 worker-navigation gap) are corrected across the root security
  policy, package READMEs, and runbook introductions; the site home page, `llms.txt`, and all
  four site pages gain a Docs link. `scripts/docs-links.test.ts` fails on any relative Markdown
  link or heading fragment that does not resolve.
- Visual QA of the README on GitHub's desktop and phone renders: the install step is now one
  copyable block (`tar`, `cd`, `install`, `serve-guidance`, shared with Operations) instead of
  archive names in prose; the supported-platforms table shows the qualified OMP commit as a short
  SHA linked to the exact upstream commit so the table no longer scrolls sideways on a phone; the
  settings-sheet capture appears once, beside the background-alerts bullet. `release-generate`
  approve emits the linked short commit.
- The README adds BrowserStack's open-source attribution ("This project is tested with
  BrowserStack") below the TestingBot real-device acknowledgement.

### Fixed

- Confirm disposable Debian droplet deletion when DigitalOcean removes ownership tags
  before its final HTTP 404. Keep strict id/name/tag checks before DELETE and exact
  id/name checks during bounded absence polling; a missing tag never counts as absence.
  Wait for stream establishment before disconnecting it in the browser outage check.
- Read the release's tag endpoint before declaring it absent from GitHub's release list
  (#437). Keep the same release-policy and signed-asset checks when a newly published
  candidate is missing from the list; a missing tag or failed lookup still fails closed.
- Retain the Linux qualification droplet's create id before waiting for its public IPv4.
  Null networks and parse/API errors no longer mean resource absence; teardown deletes the
  bound id, requires HTTP 204/404 and fails if billing remains. Preserve credential-free
  provider response bodies and statuses as workflow artifacts, including failed cleanup.
- Allow up to 180 seconds for each authenticated WinRM probe on a fresh Windows qualification
  instance, still capped by the shared 12-minute allocation/admission deadline and requiring
  three consecutive successes spanning at least 60 seconds. Retain credential-free per-probe
  start, first-response, signal and exit timing in Windows progress and evidence, including
  failed admission and cleanup, without changing qualification pass gates.
- Fail closed on classified Percy diagnostics from either output stream and refuse snapshot
  POSTs after an SDK warning. Upload mode now audits the exact redacted CLI-log candidate after
  an isolated 18-state testing-host run and proves a planted SDK-log canary is rejected. Document
  that Percy uploads CLI logs with every build; the opt-out disables CI logs only.
- Run the Percy CLI under native Node instead of Bun's incompatible HTTP server layer, and pin
  its CI Node 24.22.0 LTS runtime. Preserve sanitized phase/reason/count diagnostics through both
  runner layers so a created build with zero accepted snapshots cannot hide its failing boundary.
- Disable automatic Percy drop-in baseline seeding; baseline approval stays manual. Classify CLI
  diagnostics without exposing their text. Only CLI 1.32.11's exact unconditional future-Node
  startup notice is nonfatal on the already-pinned Node 24 runtime; SDK/unknown warnings stay fatal.
- Resolve Percy Node executables through the platform-native lookup (including Windows), and
  disable test-only CSS animation replay so source/serialized parity does not capture entrance motion.
- Poll for the installed WebAPK's DevTools page target before judging the published-byte smoke render, with a fail-closed deadline and sanitized timeout diagnostics.
- Open sessions on tablet and desktop widths are no longer squeezed into the directory's 35rem
  column (#411, #412). The directory's `main` rule also sized the embedded client's `<main>`, so the
  transcript stayed 542px wide and code lines showed about 45 characters. From 37rem up, the
  session, its header, and its triage bar share one centered `min(100% − 2rem, 60rem)` column, and
  the transcript reaches the client's own 900px width (about 88 characters per code line). The
  directory keeps its 35rem triage column, and nothing changes below 37rem.
- The embedded-ask browser test now waits out the relay client's backoff after the relay
  returns. Its 5-second wait failed on slow runners, because each held reconnect doubles the
  retry delay to as much as 15 seconds under the test's fixed jitter.
- The deviceCloud lane reads TestingBot's iPhone session start correctly. TestingBot answers with
  a W3C `value` and also echoes the session id at the top level. The lane took that wrapper for
  the capabilities, so it refused every such allocation as "another platform or browser". This
  was found by the first Studio development run. Session start now reads the W3C `value`, still
  accepts JSON Wire responses, and treats two different session ids as an unidentified create.
- The iPhone Home Screen install now expands Safari's shortened share sheet on every observed iOS
  26 release. The expansion cell is labelled "View More" on 26.4 but "More" on 26.2, so the second
  development run could not find Add to Home Screen on an iPhone Air. The lane taps only that
  cell, never Safari's toolbar More button, which dismisses the sheet. Each install step now waits
  for the element it needs instead of a fixed pause, because an iPhone 17 Pro Max that had passed
  four times once rendered its menu's Share action later than the former 1.5-second pause.
- Pin the BrowserStack `browser_url`, `public_url`, `logs`, `video_url` and insight `optimize_url`
  shapes found by the third Studio development run, keeping dashboard/docs hosts unfetched and
  retaining only fixed audit/parser causes in memory while progress and receipts remain generic.
- Resolve the BrowserStack contracts exposed by Studio development runs four and five: accept the
  observed S26 `SM-S942U1`, ignore non-media capability echoes, track re-signed logs by object
  identity with the latest persisted URL, diagnose installed-shell timeouts with closed codes,
  and distinguish completed incident removals from unverified removal.
- The local Percy health test allows 30 seconds, the portable lane's per-test default. On a
  cold Windows runner, starting Node and loading `@percy/core` took longer than its former
  10-second limit.
- Close the PR #421 review gaps: detect nested/raw image retention without treating capability
  echoes as media, persist every failed BrowserStack audit through deletion/crash recovery,
  reject conflicting WebDriver ids regardless of capabilities shape, and permit only complete
  six-key signed-artifact queries plus optional `response-content-type`.
- Require the pinned session-bound BrowserStack `video_url` presentation on finalized records,
  and detect text-log media under unquoted/single/double-quoted keys and `:`/`=` assignments
  without treating quoted placeholders as retained containers.
- Preserve running-session media incidents across clean finalization and detect binary image/video
  signatures in non-media-labelled retained bodies before decoding, retaining the existing bounds,
  decoded text scans and declared-media body cancellations.
- Refuse BrowserStack retained text in any encoding other than UTF-8. A declared non-UTF-8 or
  repeated charset, or a decoded NUL (UTF-16/32 without a byte-order mark), is an incident, so
  interleaved text cannot hide a capability window from the scan.

## [v0.7.7] — 2026-10-13

This release uses stock OMP v18.10.2 as its engineering baseline. The 2 changelog entries below record the changes since v0.7.6. Historical receipts do not qualify these bytes.

### Fixed

- Classify a timed-out 1Password identity probe as a host fault with the macOS installed-path
  recovery recipe. Kill an unresponsive probe at its 30-second deadline, distinguish external
  signals from timeouts, and preserve the release driver's explicit new-candidate retry gate.

### Changed

- Move the OMP engineering baseline to published v18.10.2 (#398), with pins derived by
  `scripts/upstream-pins.ts`. Registry v1, the discovery file format, the relay protocol,
  `collab.autoStart`, and the collaboration `host.ts`, `settings.ts`, and `collab-web` sources
  are unchanged from v18.8.9. The registry moves onto native IPC with the same request and
  response lines and relocates overlong sockets under `/tmp/omp-<euid>`
  (can1357/oh-my-pi@a608a9ca07); host relay
  pings (can1357/oh-my-pi#14387) and `ctx.annotations` (can1357/oh-my-pi#15260) change nothing the
  gateway reads or sends. The embedded client remains at v18.4.2. No qualification is claimed;
  published v0.7.6 stays bound to OMP v18.8.9.

## [v0.7.6] — 2026-10-10

This release uses stock OMP v18.8.9 as its engineering baseline. The 8 changelog entries below record the changes since v0.7.5. Historical receipts do not qualify these bytes.

### Added

- Request a gateway release weekly on Mondays at 15:17 UTC after the exact-version stock OMP
  canary. Scheduled requests skip when the lock already equals or exceeds npm `latest` or any
  trusted open tracking request exists, including a re-check before filing. Manual dispatch and
  fixes-only requests are unchanged.

### Changed

- Move the OMP engineering baseline to published v18.8.9 (#390), with pins derived by
  `scripts/upstream-pins.ts`. Registry v1, discovery, the relay protocol, `collab.autoStart`, and
  the collaboration host and `collab-web` sources are unchanged from v18.8.3; the relevant-path
  changes add `/fork pane|window|tab` (can1357/oh-my-pi#13620) and `/dump anon`
  (can1357/oh-my-pi#15077), which the gateway does not use. The embedded client remains at
  v18.4.2. No qualification is claimed; published v0.7.5 stays bound to OMP v18.8.3.
- The release driver lands an order only from `carrythroughsystems[bot]` on a `carrythrough/*`
  head: the delivery App's new name and branch prefix.

### Fixed

- Verify only the exact digest-pinned v0.7.5 rollback predecessor using its retained original
  Cosign identity when historical build attestations are absent. Record that proof truthfully
  in qualification and approval; candidates and every other predecessor still require online
  GitHub attestations. Changed historical bytes or a failed signature refuse qualification.
- Run the release driver's detached jobs at interactive priority, as an operator's SSH session
  does. Its LaunchAgent ran as `Background`, then `Standard`, and every job it started inherited
  launchd's limits: on the Studio, `Standard` lowered their base priority from 31 to 20 and
  stretched a 10 ms sleep to 58–73 ms. v0.7.5's approve check failed three times on
  cross-process lease tests that pass over SSH, stopping the release after its campaign had passed.
- A busy release-host lease now refuses after one busy timeout instead of two. Bun's
  `Database.exec` ignores a failed statement unless it is the last one, so a contender went on
  past its busy `BEGIN IMMEDIATE` and waited again on its next statement. The repository check
  now rejects multi-statement `exec` calls on `bun:sqlite`.
- Publication and revocation waits now fail with their deadline message when a session-list read
  is still pending at the deadline, instead of the read's own timeout.
- A retried published-byte smoke can now be recorded. The release driver ran the smoke without
  `--force-reinstall`, so a retry found v0.7.5 already active from the failed attempt, skipped the
  install and reported `gateway.installed: false`, which the record generator rejects. The driver
  now always reinstalls the published bytes.

## [v0.7.5] — 2026-10-08

This release uses stock OMP v18.8.3 as its engineering baseline. The 8 changelog entries below record the changes since v0.7.4. Historical receipts do not qualify these bytes.

### Added

- Opt-in release requests gated by the existing stock OMP canary, and a resumable Studio release
  driver whose automated writes use the release bot. The founder alone merges the generated
  approve PR; exact-head checks, signed tags, candidate qualification, runtime equality, published
  provenance, rebuilt digests and installed-byte smoke remain mandatory.
- Deterministic prepare/approve/record generation with v0.7.4 golden evidence, workflow-independent
  release text, and a device-free offline `check:order` lane for Carrythrough patches.

### Changed

- Move the OMP engineering baseline to published v18.8.3 (#368), with pins derived by
  `scripts/upstream-pins.ts`. Registry v1, discovery, the relay protocol, and `collab.autoStart`
  are unchanged; upstream stops mirroring frames while no guest is joined
  (can1357/oh-my-pi#14714), and from 18.8.1 a generated session name may begin with a title-card
  icon and code. The embedded client remains at v18.4.2. No qualification is claimed; published
  v0.7.4 stays bound to OMP v18.5.1.

### Fixed

- Derive a session's folder label in linear time. The trailing-separator regex backtracked
  quadratically when a long run of path separators did not end the `cwd`: 200,000 separators took
  about 17 seconds. Parsed host snapshots already cap `cwd` at 256 code points, so the daemon never
  hit this; the exported `observedSessionFromSnapshot` no longer relies on that cap (CodeQL
  `js/polynomial-redos`, #365).
- Serialize stable qualification and published-byte smoke across processes and checkouts on the
  release account using a crash-released OS lock. Keep durable campaign ownership after a failure
  so only that campaign can recover its receipts before another tag or smoke acquires the host.
- Report a 1Password CLI that fails or never exits as itself in the real-device cloud lane's
  admission. v0.7.5's first campaign stopped at preflight with "the 1Password token is not a
  service account of my.1password.com" because the release host's `op` hung at exec; the
  admission now names the timeout, or `op`'s exit status and first error line.
- Re-plan when the release driver's pinned merge finds its PR moved. During v0.7.5, #369's head
  was replaced after the driver saved its merge intent, and every tick replayed the stale merge
  until the state file was edited by hand. An intent refused before any effect is now dropped,
  and the next tick plans from a fresh snapshot.
- Retry a failed release from a new request for the same OMP version. The order PR's "Closes #368"
  closed the tracking issue when the order merged, so the retry request opened #374, and the driver,
  which looked only for #368, waited indefinitely. It now takes the newest open request for the
  same version when the original issue is closed.

## [v0.7.4] — 2026-10-03

This release carries no gateway runtime fixes since v0.7.3. The OMP engineering baseline moves
to v18.5.1, the first release that retries a `collab.autoStart` launch whose relay is
unreachable or times out; the embedded collaboration client and its 18.4.2 wire pin remain
unchanged. A new script derives the upstream lock and Windows qualification pins.

### Added

- `bun scripts/upstream-pins.ts <version> [--write]` derives the exact tag, commit, tree, package
  versions, and Darwin arm64 and Windows x64 native pins for a published OMP release, hashing each
  native tarball only after it matches registry integrity. It refuses a Bun range the pin does not
  satisfy and any relevant path missing at the tag. That check found the lock still listing a
  settings schema upstream deleted before v18.4.2; it now names `collab/settings.ts`.

### Changed

- Move the OMP engineering baseline to published v18.5.1, the first release that retries a
  `collab.autoStart` launch whose relay is unreachable or times out (can1357/oh-my-pi#14112, #343).
  The upstream canary passed all ten Linux stages and all seven supported Windows stages. The
  embedded client remains at v18.4.2. Published v0.7.3 qualification stays bound to OMP v18.4.12
  (#361; canary run 37140425389).

## [v0.7.3] — 2026-10-02

This release carries no gateway runtime fixes since v0.7.2. The OMP engineering baseline moves
to v18.4.12; the embedded collaboration client and its 18.4.2 wire pin remain unchanged.
Qualification tooling tightens Mac reboot proof, admits any Pixel on Android 13+, and waits for
the launched WebAPK task. ADR-033 plans a retained Virtualization.framework Mac guest;
preparation and historical receipts do not qualify the new candidate.

### Changed

- Move the OMP engineering baseline to published v18.4.12 and refresh the measured Darwin arm64
  and Windows x64 native pins. The upstream canary passed all ten Linux stages and all seven
  supported Windows stages. The embedded client remains at v18.4.2; upstream Markdown-rendering
  changes are not imported. Published v0.7.2 qualification stays bound to OMP v18.4.8 (#351;
  canary run 37040958377).
- Document the planned retained Virtualization.framework macOS guest under ADR-033 (#348).
  Guest kernel, launchd, loginwindow, and reboot coverage do not cover physical firmware,
  FileVault, or Secure Boot; published bare-metal qualification remains historical evidence.

### Fixed

- Require the Mac persistence verdict to prove a changed guest boot identity, console login,
  recovered gateway readiness and doctor, and unchanged full readiness-token digest. Old-boot
  SSH or gateway output cannot qualify a reboot; identifying values are not printed (#349).
- Admit any identified Pixel on Android 13+ to background-Push qualification instead of
  requiring one handset model; refusals identify the attached model or Android release (#350).
- Poll for the launched WebAPK task every second for up to 30 seconds during published-byte
  smoke instead of sampling once after two seconds; the unchanged task assertion still fails
  closed at the deadline (#346).

## [v0.7.2] — 2026-10-02

This release carries no gateway runtime fixes. Qualification tooling adds session-lifecycle and
Push-triage scenarios, and the configured Mac Studio replaces the retained Scaleway Mac as the
qualification host, with a host-owned reboot guard. The OMP engineering baseline moves to v18.4.8;
its embedded collaboration client is byte-identical to v18.4.2 and stays unchanged.

### Added

- Support an optional host-owned Mac qualification reboot guard. Both preflights refuse busy
  or misconfigured guards before lane effects; persistence rechecks immediately before shutdown
  and reports up to 400 diagnostic bytes on refusal, without rebooting a busy shared host.
- Extend the upstream OMP canary with new-session, immediate fork, in-session rewind, and saved
  session continuation checks. Windows runs continuation and explicitly skips the three
  keystroke-driven stages; bounded summaries include the platform.
- Add retained-Mac `ompPublication` lifecycle evidence for `/new`, `/fork`, stop/revocation,
  `--continue`, and final revocation. Add `bun scripts/omp-lifecycle-development.ts --omp <path>`
  to prove the shared runner in an isolated loopback gateway before a stable campaign.
- Add physical Push triage and delayed-tap phases with two owned fixture hosts: FIFO,
  Hold/requeue, Hide/Undo/Show all, and stale attention taps. Delayed taps re-present the original
  notification's metadata-only data, proving tap handling rather than push delay or ordering.
  These scenarios qualify only after the next passed signed-candidate campaign.
- Document granular tailnet/device posture guidance in the operations and security guides.

### Changed

- Select the stable-qualification Mac through an explicit SSH destination and expected hardware
  model instead of a retained cloud lease lookup. Support a private sudo-password file or narrow
  passwordless sudo, record the measured hardware in schema-3 receipts, and make Homebrew tools
  available to noninteractive remote lanes. Existing qualification claims are unchanged.
- Move the OMP engineering baseline to published v18.4.8. Its collaboration host source and
  `collab-web` are byte-identical to v18.4.2, so the embedded client and its `@oh-my-pi/pi-wire`
  18.4.2 pin are unchanged. The Mac, Debian, and Windows qualification lanes now build stock OMP
  18.4.8; upstream reports that 18.4.3 through 18.4.7 crash at startup on Apple silicon macOS
  earlier than 27. The minimum host stays 18.1.20, and qualified release claims stay with v18.4.2
  until a candidate built from this baseline qualifies.
- Archive restored Push development progress automatically when the candidate, origin, or OMP
  pin changes, while retaining unfinished cleanup requirements.

### Fixed

- Require stock OMP >=18.1.20 on the Mac lane PATH during both preflights, before doctor can
  fail its compatibility check on a fresh account. Missing or unsupported OMP now refuses before
  any lane and reports the exact coding-agent install command from the upstream package pin.
- Bind Mac qualification effects to their configured SSH host in schema-3 receipts; refuse
  retargeted resume and unbound legacy cleanup before any remote call, and never clean an unowned
  host after admission refusal. Resolve remote measurement tools from a fixed system-first PATH
  and use the absolute system hardware probe so account-local executables cannot shadow it.
- Re-arm a Push phase after its one permitted foreign-notification overlap by waiting only for
  pending attention clears, then dismissing remaining owned notices. An activity-stop notice has
  no clear and previously held the re-arm until its 160-second timeout.

## [v0.7.1] — 2026-09-30

Tapping a notification no longer reloads an open collaboration or reopens it as View, a session
list left in the background no longer keeps the phone waking for live-update keepalives, and the
gateway releases event streams that stop reading. The other changes are qualification tooling and
evidence; the OMP engineering baseline stays v18.4.2.

### Added

- Add an isolated, bounded synthetic endurance command with scheduled metadata changes and host
  churn, sustained SSE subscribers, View launch and delivery latency distributions, and daemon
  CPU/RSS/descriptor trends. Numeric-only evidence and shared metadata leak checks keep capabilities
  out of artifacts; the weekly capacity workflow reuses the extracted discovery host fixture.
  Its first eight-hour run is recorded as tested evidence and is not a release-qualification claim.
- Record the first eight-hour observations of the v0.7.0 runtime in the release ledger and in test
  plan §6, as tested evidence rather than qualification. One is a default-relay soak of the
  installed release that includes the gateway's resident-memory series. The other is a 50-host
  synthetic endurance run of the release source, covering launch and delivery latency, CPU,
  resident memory and descriptors.

### Changed

- The default-relay soak (`bun run qualify:relay-soak`) also measures the gateway process named by
  `OMP_GATEWAY_SOAK_GATEWAY_PID`: it samples resident memory and CPU time when the relay goes live,
  about every minute, and at completion, fails if the gateway exits, and reports start/end/min/max
  RSS, the RSS trend per hour, and in-window CPU. `OMP_GATEWAY_SOAK_SAMPLES` appends every sample to
  a new CSV. The process is never inferred from the listening port, which may be a tunnel, as in
  stable qualification's SSH-forwarded relay lane, which also clears any inherited PID or samples
  path. Without a PID the soak takes no gateway measurement. The procedure had required start/end
  memory readings before any bounded-growth claim without taking them.

### Removed

- Post-release smoke no longer accepts `OMP_ANDROID_SERIAL` to bypass ambiguous device admission.
  All Android paths require exactly one authorized device; disconnect other devices before running.

### Fixed

- SSE streams that stop reading now release their subscription and keepalive timer when the queue
  fills, even while the session directory is quiet. Completed subscription admission also drops
  buffered events instead of retaining their metadata for the lifetime of the stream.
- Provider/control-plane reads retry transient connection, DNS and deadline failures within the
  same five-attempt budget as HTTP 5xx. GitHub state checks, Windows egress discovery and TestingBot
  reads/downloads share the helper; mutations and programming errors are never replayed. Repository
  admission rejects new direct harness fetches without a reviewed non-provider exemption.
- Tapping a notification no longer reloads an open collaboration. Chromium reports a window's
  creation URL, so on the Pixel's WebAPK a live `/client/` page looked like the directory, and the
  worker navigated it: the live client and any unsent composer text were lost, and an activity-stop
  tap relaunched a Control session as View. The worker now hands the tap to the open page, which
  revalidates it against current metadata and switches in place; a tap for the session already open
  keeps it. With no open page, the tap opens its route as before.
- A directory left in the background no longer keeps its live-update stream open. Chrome freezes a
  hidden page about a minute after it is hidden, but kept the connection, and the phone kept waking
  for its five-second keepalives: a backgrounded Pixel received them for all of a twelve-minute
  measurement. The page now closes the stream when it is frozen and rebuilds it from a fresh
  snapshot when it is shown again; a briefly hidden page keeps its stream.
- Android harness commands share one adb runner that rejects non-zero exits and withholds device
  identifiers, argv and subprocess output from errors. Acceptance no longer treats a failed device
  mutation as success. Shared restoration attempts every step and reports restoration failures with,
  never instead of, the phase failure. Acceptance restores and verifies the airplane, Wi-Fi and
  mobile-data baseline it found, leaving data off when it started off. On a multi-SIM phone, mobile
  data is read from the default data subscription, as the Push lane now does too, because the global
  setting can stay stale. Nested restoration errors retain the unrestored-Pixel flag, and a failed or
  timed-out acceptance child, whose restoration cannot be verified from outside, leaves the campaign
  refusing later Pixel lanes. Repository checks reject unsafe throws/returns in finally.
  Reachability observations consume ping failures inside the device shell, including Toybox's
  unknown-host exit during Airplane mode, while adb transport failures still fail the lane.
- Stable qualification refuses to start while the Pixel under test shares its connection through
  a hotspot, USB or Bluetooth tethering. This is checked at orchestrator admission, before provider
  lookup or any lane, and independently by Android acceptance, post-release smoke and the background
  Push lane. An unavailable or unrecognized tethering probe refuses admission too. Stable and Push
  admission also require Do Not Disturb (`zen_mode`) off before spending earlier lanes; a Bedtime
  schedule once intercepted every WebAPK notification. Notification phases keep their rechecks,
  and the harness never changes DND. Acceptance and post-release smoke do not need notifications,
  so they still run with DND on. The Push lane switches radios, so a
  controller on its hotspot lost WinRM, SSH and the gateway origin mid-campaign; this failed two
  v0.7.0-prealpha.1 campaign attempts.
- Background Push qualification enables the Pixel's mobile data only after Wi-Fi validates when it
  leaves Airplane mode. Mobile data validated first, Play Services opened its push socket there, and
  once Wi-Fi took over that socket held the authoritative clear past the 160-second recovery window.
- A Vultr instance or firewall listing that comes back without its array is re-read once after five
  seconds before the Windows lane fails, as a missing lookup already was. One such answer failed a
  v0.7.0-prealpha.1 attempt while its VM was still booting.
- The Windows qualification VM moves from 2 vCPU and 4 GiB (`vc2-2c-4gb`) to 4 vCPU and 8 GiB
  (`vc2-4c-8gb`). Building stock OMP 18.4.2 on the guest failed in two of the three
  v0.7.0-prealpha.1 attempts that reached it; the guest now also keeps that install and build
  output, for inspecting a retained development VM. The controller pin moves to FreeRDP 3.32.1.
- Qualification's provider reads retry a 5xx five times over about half a minute instead of three
  times over six seconds. Vultr answered 502 to all three reads of one staging lookup, which failed
  a development Windows run with its VM healthy.
- Windows qualification cleanup no longer fails after the lane's reboots when Windows has reused
  the stored OMP process ID: an ID that names another executable means OMP already exited, and that
  process is left alone. Cleanup can also be repeated after a completed teardown, where it failed
  restoring the Pixel from the removed vault and left the shared Pixel lock behind.

## [v0.7.0] — 2026-09-29

The embedded collaboration client moves to OMP 18.4.2's redesigned web client, and the OMP
engineering baseline moves to v18.4.2. The client also ships React's production build, and on
Windows the gateway fails closed when its scheduled task cannot be queried.

### Changed

- Refresh the embedded collaboration client and OMP engineering baseline to published v18.4.2,
  with `@oh-my-pi/pi-wire` pinned to 18.4.2. Adopt upstream’s buffered snapshot publication,
  completion-by-count, finished-stream clearing, redesigned client surfaces, and coarse-pointer
  text sizing. Keep gateway chrome, in-memory capabilities, photo/Ask controls, bounded recovery,
  and reader-preserving explicit transcript expansion; exclude OMP artwork. The minimum host
  stays 18.1.20 and qualified release claims remain unchanged pending a new qualification campaign.

### Fixed

- Fail closed on Windows when the gateway's scheduled task cannot be queried. Any failure other than
  a missing task read as a stopped gateway, which is how the WMI refusal fixed in v0.6.3 misreported
  a running one. Acting on that answer, `uninstall` could delete the task while the gateway kept
  running, and `stop`, readiness-token rotation and `install --no-start` could treat it as stopped.
  They now fail with the error, `status` reports it, and `doctor` fails its two service checks while
  keeping the rest of its report.
- On an iPad or a phone in landscape, iOS Safari no longer zooms into the collaboration composer
  when it takes focus. The client kept its text fields at 16px, the size below which iOS zooms on
  focus, only for screens narrower than 640px; it now does so for any touch screen. This adopts
  upstream collab-web [#13371](https://github.com/can1357/oh-my-pi/pull/13371), first shipped in
  OMP v18.4.1.
- The collaboration client shipped React's development build, which React documents as larger and
  slower. The web build never defined `process.env.NODE_ENV`, so React bundled its development
  variant. Every browser bundle now builds for production, and the build fails if the client still
  contains React's development build. The client's JavaScript shrinks from 884 KB to 644 KB.

## [v0.6.3] — 2026-09-27

On Windows, the gateway installs and runs from a standard (non-elevated) account. v0.6.2 and
earlier failed there twice: re-securing private folders required a privilege only administrators
hold (#293), and the logon task could only be registered by an administrator (#294).

### Added

- The `windows-service-lifecycle` CI lane also installs, reinstalls, and uninstalls the gateway as
  a standard local user, whose token has no `SeSecurityPrivilege` and may register tasks only for
  its own logon, and starts the registered task's command as that user until it reports ready.
  Every earlier step runs as the runner's administrator, which is why neither defect below was
  caught.
- The stable campaign's Windows lane (ADR-031, amended) now installs the candidate fresh as a local
  account outside Administrators whose token lacks `SeSecurityPrivilege`, after the Administrator
  journey on the same VM. It reboots, requires automatic start at that account's logon, then runs
  the full doctor, rotation, and uninstall as the account. Every Windows doctor and pre-login sample
  also requires the logon trigger to name the account the task runs as.

### Fixed

- On Windows, a standard (non-elevated) user's install failed with "The process does not possess
  the 'SeSecurityPrivilege' privilege" and rolled back
  ([#293](https://github.com/alphastorm/omp-session-gateway/issues/293)). The private-ACL helper
  re-secured each private path through `Get-Acl` and `Set-Acl`. Once a path's DACL was protected,
  `Set-Acl` also tried to write its SACL, which needs a privilege only administrators hold, so every
  command after the first failed. The helper now writes only the owner and the DACL, from a fresh
  security object, whether or not the caller is elevated. The ACL it checks for is unchanged.
- On Windows, a standard user's install also failed with "Access is denied" from `schtasks`
  ([#294](https://github.com/alphastorm/omp-session-gateway/issues/294)). The scheduled task's
  logon trigger named no user, so it fired on any user's logon, and only an administrator may
  register that. The trigger now names the installing user's SID. The gateway still starts at that
  user's interactive logon, with that user's token and least privilege.
- On Windows, `status` and `doctor` reported a standard user's running gateway as stopped when run
  over SSH or another network logon, and an upgrade or uninstall then stopped waiting for the task
  to end. The gateway read the task's state through `Get-ScheduledTask`, and WMI refuses those
  cmdlets to a standard user's network logon. It now asks the Task Scheduler's COM interface, which
  answers any account for its own task. The stable qualification's standard-user lane found this.
- On Windows, stopping the gateway for a restart, upgrade, or uninstall returned once the Task
  Scheduler reported the task ended, but its process could hold the port about 600 ms longer, so a
  restart inside that window could fail to bind. The slow `Get-ScheduledTask` poll had hidden
  that window. Stopping now waits for the gateway's own process to exit.

## [v0.6.2] — 2026-09-26

The gateway, PWA, and collaboration client are unchanged from v0.6.1. This release qualifies iPhone,
iPad, and Galaxy browsers on real cloud devices.

### Added

- Stable qualification (`qualify:stable`) also qualifies iPhone, iPad, and Android browsers on real
  devices in TestingBot's cloud (ADR-032). The `deviceCloud` lane opens the candidate gateway
  through TestingBot's tunnel. On each device it runs the directory, View, Control, prompt, and
  capability-sink journey against the campaign's live OMP session. The iPhone also installs the
  Home Screen app, enables background alerts with a real tap on the permission prompt, and taps a
  delivered alert into Control. Afterwards every test record TestingBot kept is checked for the
  sessions' live links. Each device must report itself as the requested kind of device, browser,
  and OS release, and the receipt records what it reported.

  The tunnel's local proxy is the lane's own, which reaches only the candidate origin and the
  relay its CSP names, never the workstation's loopback, LAN, or other tailnet services. The
  tunnel's Selenium relay and metrics server stay closed: stock, they listen on every interface,
  and the relay lends the TestingBot account to anyone who can reach it. The lane closes the
  tunnel and its fixture before handing the Pixel to another lane.
  Credentials come from the 1Password service account without a prompt. The lane has its own
  cleanup lane, and the receipt schema moves to version 3, so older receipts cannot resume.
- Stable approval from 0.6.2 requires passed `deviceCloud` evidence in `STABLE_RELEASE.lock.json`,
  as it has required Windows and background Push evidence since 0.6.0. The documentation checks
  now also flag "the next stable release" once nothing is unreleased, and iPhone or iPad described
  as untested on a physical device once the lock holds cloud evidence.

### Fixed

- The capability-sink scan no longer fails in iPhone and iPad Safari tabs, whose service-worker
  registration has no `getNotifications`, and it now also checks cache and database names.

## [v0.6.1] — 2026-09-26

### Added

- `bun run release:compare` checks a stable build against its qualified candidate: both archives
  must hold the same members, and every member outside the promotion metadata must have the same
  mode and bytes, read from the archive's own headers rather than an extraction.

### Fixed

- iPhone and iPad can enable background alerts. WebKit's `PushSubscription.toJSON()` leaves out
  an `expirationTime` of null, and the exact subscription check rejected that shape before the PWA
  sent anything, so the new subscription was removed and the control read "Background alerts
  unavailable" (#274). A missing `expirationTime` now means null in the PWA and the gateway.

## [v0.6.0] — 2026-09-25

### Added

- CI checks every change on Linux, macOS, and Windows (`portable-source`): repository scan,
  typecheck, web build, the test suite, and both leak scans. Linux and macOS run every test; Windows
  excludes five host-bound test files, each named with its reason in `scripts/test-portable.ts`.
- CI runs the browser-neutral end-to-end tests (tagged `@core`) on desktop Chromium, Firefox, and
  WebKit and on WebKit with iPhone-class emulation (`browser-core`): directory, View and Control
  launch, stale-route refusal, capability-sink sweeps, bfcache resume, reconnect, the software
  keyboard, and a service-worker update. The Pixel/Chromium lane keeps the full suite.
- The upstream OMP canary also runs on Windows (`canary-windows`): stock OMP starts in its own
  hidden console and publishes its named pipe, and the gateway's reader, stale-generation refusal,
  View and Control joins through the relay, prompt echo, and host-death checks run against it. A
  scheduled failure names the failing host in the tracking issue. OMP's own commands now have a
  60-second bound, because a fresh profile's first command also unpacks OMP's native addon.
- Windows install and checksum steps in PowerShell, rehearsed against the published v0.5.3 archive
  on a Windows runner.
- Stable qualification (`qualify:stable`) also qualifies a Windows host and background Web Push
  (ADR-031). The Windows lane creates a disposable Windows Server 2025 VM firewalled to the
  operator's address. On it, the exact signed candidate and predecessor run with stock OMP through
  install, a real reboot, automatic start at interactive logon, the physical Pixel, rotation,
  rollback, and uninstall; the VM, its firewall, and its tailnet node are destroyed afterwards. The
  background Push lane drives the Pixel's installed OMP Sessions app against the candidate gateway:
  - delivery with the app closed, at each detail level and on the lock screen;
  - taps to current Control and View, stale-generation refusal, and authoritative clear;
  - force-stop, permission revocation, Doze, network changes, and the capability sinks;
  - restoring the phone afterwards.

  Each lane has a cleanup lane bound to the attempt it released, and the Pixel's lanes take turns.

### Changed

- Support and qualification are separate claims (ADR-030). Linux, macOS, and Windows hosts;
  Chrome, Chromium, and Edge; Firefox; Safari/WebKit; and Android are supported and tested in CI,
  with iPhone and iPad tested as a WebKit browser. Qualification remains the exact hardware matrix
  each signed release passes. The README opens with a compatibility table, and the
  compatibility policy with the per-platform lanes.
- The PWA's outage messages and troubleshooting sheet no longer assume an Android phone: they
  speak of "this device", explain how to fully close the browser on Android, iPhone and iPad, and
  computers, and note that iPhone and iPad offer background alerts only to a Home Screen app.

### Fixed

- The repository scanners and several tests open files on Windows. They used a file URL's
  `pathname` as a filesystem path (`/D:/...`), and the scanners compared backslash-separated paths
  against forward-slash exemptions; the repository check now rejects the `pathname` pattern.
  Tracked text also checks out with LF line endings on every OS.
- Background notifications no longer stall after a burst of activity. Every push carried a
  per-session Web Push `Topic`, which FCM treats as a collapse key and limits to a burst of 20
  messages per device, then one every three minutes. On a Pixel, the 22nd and 23rd messages of a
  burst took 151 and 172 seconds, so an answered ask's notification stayed up for minutes. Pushes
  now carry no `Topic`; in the same test all 28 arrived within about 3 seconds. The push service
  also no longer sees a per-session identifier.
- On Android, an OMP Sessions alert cleared moments after it was shown could stay on screen for good,
  with a tap reporting it expired. This happened after a burst of queued pushes on reconnect, a
  duplicate delivery, or a replay just before the clear. Chrome can apply a notification's close
  before its own display, which leaves the display in place with nothing left to close it. The
  service worker now waits until two seconds after a display before closing it, and no longer
  re-shows an alert whose request and text are unchanged.
- The Windows qualification lane expected a pre-release candidate to install under its tag's
  version, for example `0.6.0-prealpha.1` instead of `0.6.0`, so its upgrade check failed for every
  candidate. Qualification scripts now derive a tag's package version in one place, and the
  repository check rejects slicing it from the tag (qualification tooling only, outside the
  runtime archive).
- On Windows, the gateway could exit at logon without ever listening, and it then stayed down until
  the next logon. The private-ACL helper (`powershell.exe`) starts cold, and right after install
  that start outlasted its 10-second reply deadline. The gateway stopped that helper, then waited on
  its output with nothing holding the process open, so it exited cleanly (status 0) before starting
  the retry. That wait now keeps the process alive. The retry's helper started just as cold and
  missed the same deadline, so each helper's first reply may now take 45 seconds; later replies
  keep the 10-second limit.

## [v0.5.3] — 2026-09-24

### Added

- Run a daily upstream OMP canary against latest stock OMP, checking discovery, queries, generation-
  bound View/Control joins, prompt echo, and host death; scheduled failures update one tracking issue.

### Changed

- Move the OMP engineering baseline to v18.3.0 and refresh the embedded collaboration client to
  OMP's v18.3.0 `collab-web`. The client renders the new `wait` tool, keeps the `hub`, `irc`, `job`,
  `await`, `poll`, and `cancel_job` renderers that older supported hosts still emit, and memoizes the
  transcript's active-tool scan so streaming tokens no longer re-walk the whole transcript.
  `@oh-my-pi/pi-wire` is pinned to 18.3.0. The minimum supported OMP stays 18.1.20, and the
  qualified matrix moves only when a candidate built from this baseline qualifies.

### Fixed

- Qualification, smoke, and canary fixtures start OMP with a model that stock OMP 18.3.0 resolves
  with the synthetic key. OMP 18.3.0 no longer offers `openai-codex/gpt-5.4-mini` without a signed-in
  Codex account, so its fixture host ran without a model and rejected the Control prompt. Fixtures
  now also skip OMP's onboarding wizard per process, and every lane fails when its fixture
  publishes without a model, instead of timing out a minute later at the prompt stage.
- The post-release smoke uses Bun's global stock OMP when the `omp` on `PATH` is another product,
  such as a Code Mode launcher, and refuses an unusable OMP before it changes the installed gateway.
- The upstream canary workflow runs on GitHub. It used the `runner` context in job-level `env`,
  which GitHub rejects, so the workflow never started. CI now lints every workflow with a pinned,
  checksum-verified actionlint, so a rejected workflow cannot merge as a silent no-op.

## [v0.5.2] — 2026-09-24

### Changed

- Prune superseded staged runtimes after successful ready installs, retaining the active runtime,
  two distinct predecessors, and any divergent service runtime; cleanup is bounded, crash-safe,
  best-effort, and never runs during rollback or failed/stopped installs (#231).

### Fixed

- Keep sessions visible when OMP adds a field to its registry v1 discovery file, snapshot, or
  replies. OMP added `busy` that way, and the next such field would have hidden every session again
  (#219). The gateway still requires and validates every field it reads, never forwards an unknown
  one, rejects other registry versions, and refuses a snapshot that names ask content.
- Stop leftover discovery files from killed OMP processes hiding new sessions. OMP deletes them only
  while listing and the gateway never does, so every round re-read and re-queried each one against
  the 100-publication budget. The gateway now reads unknown publications newest first and skips
  unchanged files whose socket already proved dead; `omp collab list` still prunes them immediately.
- Recognize the installed service's runtime when the installation path contains `&`, `<`, `>`, or
  `"`. LaunchAgent and task XML escape those characters and systemd quotes them, so `status`
  reported a false divergence and cleanup deferred.
- Remove the stale capacity qualification registry key and validate the workflow-generated config
  through the real gateway loader in script tests (qualification tooling only, outside the runtime archive).
- Measure Android recovery from the first successful rendered-directory probe with 250 ms between
  attempts and unchanged scenario windows, rather than a multi-second initial sleep (qualification tooling only).
- Retry a release-asset download up to three times into an emptied directory when GitHub answers
  HTTP 5xx, for stable qualification and the post-release smoke. A transient 500 had failed a
  qualification run before any lane started (qualification tooling only, outside the runtime archive).

## [v0.5.1] — 2026-09-23

### Fixed

- Stop an activated PWA update from closing a View/Control page or a launch in progress. Chromium
  reports a window's creation URL, so the worker saw every page opened from the directory as an
  idle `/` and navigated it to `/update/`. Activation now only retires old shells and claims
  clients; the page reloads itself only once no launch is pending, no routed notification awaits
  its snapshot, and no collaboration client is mounted (ADR-018 amendment). This matches the
  first-attempt View/Control smoke failures after gateway upgrades.
- Keep a mounted collaboration intact when a concurrent launch fails afterwards. The failure no
  longer rewrites that page's route, removes the shared collaboration stylesheet, or reloads it.
  An expired routed notification now applies a deferred PWA update instead of leaving it pending.
- Wait for the installed PWA shell to match the release before the post-release smoke drives
  View/Control, and report the last announced physical-lane stage when a withheld Android lane
  fails. Malformed lane output no longer reaches a JSON parse error, which Bun quotes.
- Wait about a minute for a freshly registered DigitalOcean SSH key to become readable before Debian
  qualification provisions a droplet, and delete the exported key id in teardown. DigitalOcean's
  eventually consistent key reads failed a qualification run before any droplet existed and hid
  that run's key record from teardown.

## [v0.5.0] — 2026-09-23

### Added

- Optional activity status and metadata-only stop alerts for OMP hosts publishing `busy` (#197).
  Only an observed continuing working-to-idle transition can alert; ask transitions take precedence.
  Stops reuse existing privacy settings and delivery limits, and taps revalidate then open View.
  Older/unknown hosts, observation gaps, replacement, and disappearance never imply completion.

### Fixed

- Check published OMP sockets during retained-Mac qualification cleanup instead of treating a
  reused PID as a live host. Missing/refused endpoints are dead; other failures remain blocking.
  Cleanup preserves OMP-owned discovery files and unrelated processes.
- Align browser JSON Schemas with emitted ask metadata and OMP's 8–64 character identities.
  List/SSE validation shares identity and numeric bounds, requires ask metadata exactly while
  input is required, and rejects private fields. Real HTTP/SSE regressions cover the contract.
- Accept the optional `busy` snapshot field introduced by OMP 18.2.9 without hiding live
  sessions (#219). Boolean activity is validated; absent/null remains unknown, and unrelated
  fields and malformed values remain rejected. No host-version or browser-client upgrade is required.

### Security

- Refuse a request that carries evidence of a second HTTP hop before reading its identity header.
  Pointing a tunnel or reverse proxy at the gateway's loopback port was a complete authentication
  bypass: the forwarder runs locally, so it satisfies the loopback check, the host really is on a
  tailnet, so the tunnel-device probe passes, and `Tailscale-User-Login` becomes whatever the remote
  caller typed — the session directory plus live View and Control. Measured against Tailscale
  Serve's own proxy, a Serve-originated request carries `X-Forwarded-For` set to exactly one tailnet
  address and `X-Forwarded-Host` set to the host Serve answered on, so a forwarded chain, a
  non-Tailscale source, a mismatched host, a `Forwarded`/`X-Real-IP`/`CF-Connecting-IP`/`CF-Ray`/
  `X-Forwarded-Server` marker, or a Funnel marking is now refused. A remote caller cannot instruct
  the proxy in front of it to stop inserting those. This is defence in depth, not authentication: a
  raw TCP forwarder inserts nothing and stays indistinguishable from Serve, so the operator rule
  against exposing the loopback port still stands.
- Dispatch exhaustively on the authentication mode. Reading the Tailscale identity header was the
  implicit default for "not dev-localhost", so a mode added later would have inherited header trust
  by omission; a new mode now denies until it is given an explicit arm.

## [v0.4.2] — 2026-09-22

### Fixed

- Serve a Windows private-path ACL request from a second helper when the cached one dies before
  replying, instead of failing the caller. A Windows CI run showed why the old behaviour was wrong:
  a `powershell.exe` helper never answered its first request, failing the whole check, and the very
  next request — served by a freshly started helper — succeeded in under three seconds. The reply
  wait is halved to 10 seconds so two attempts cost what one attempt used to, and a reply whose id
  does not match its request stays fatal and is never retried.
- Return to the session you were in after backgrounding the app, instead of to the session
  directory. Backgrounding an installed PWA fires `pagehide`, which disposes the collaboration
  client and drops its capability, so restoring the page produced an inert shell that had to be
  handed back to the directory — momentarily switching apps was indistinguishable from the session
  dying. The restore now relaunches the same session when it is still listed at the same generation
  with the same access, carrying the pending question back only while it is still the one waiting. A
  restarted host bumped its generation and legitimately ended that session, so that case still falls
  back to the directory rather than opening its successor. No capability is retained across the
  background: the resume fetches one from OMP exactly as the first launch did. Recorded as ADR-029.

### Changed

- Derive the qualification campaign's rollback predecessor from `STABLE_RELEASE.lock.json` instead
  of a hand-maintained constant. That constant went stale exactly once per release and then
  qualified the upgrade and rollback pair against a release nobody was running: #200 corrected it
  from `v0.3.0` to `v0.4.0`, and it was still `v0.4.0` while `0.4.2` was being cut. Publication
  rewrites the lock, so every later campaign inherits the right predecessor with no edit, and a
  reintroduced literal now fails the orchestrator's tests.

## [v0.4.1] — 2026-09-22

### Changed

- Qualify `v0.4.1-prealpha.3` for `0.4.1`, with published `v0.4.0` as the rollback predecessor. The
  stable lock binds that exact candidate source and archive digest. The release carries three
  behaviour changes over `v0.4.0`: the VAPID `sub` contact is the repository URL instead of a
  reserved `.invalid` address, the gateway chrome sizes from the live visual viewport instead of
  `100dvh`, and Windows private-path ACL checks are served by one long-lived helper. Eight-hour
  endurance is not rerun and not claimed; the founder-approved 1,800-second relay check stands in
  for it, and the qualified matrix and its limits are recorded in the release ledger.

## [v0.4.1-prealpha.3] — 2026-09-22

### Changed

- Serve every Windows private-path ACL check from one long-lived `powershell.exe` helper over a
  newline-delimited JSON protocol, instead of starting a separate process per path. A cold start
  performed eleven of those starts before the loopback listener could bind, which on a 2-vCPU host
  measured about 1,854 ms each. The validation itself is unchanged — protected ACL, current-user
  owner, exactly the current-user and `S-1-5-18` entries — and a reply whose id does not match its
  request now kills the helper rather than risk attributing a failure to the wrong path. The
  Windows CI lane fell from roughly four to seven minutes to about two.

## [v0.4.1-prealpha.2] — 2026-09-22

### Fixed

- Size the gateway chrome around the collaboration client from the live visual viewport instead of
  `100dvh`, so an open software keyboard no longer hides the composer. A phone keyboard shrinks the
  visual viewport without changing the layout viewport, so the `dvh`-sized shell kept its full
  height and pushed the composer row underneath the keyboard; the mounted client already publishes
  the measured height as `--viewport-height`, and the chrome wrapping it now sizes from the same
  measurement. Browsers without the Visual Viewport API keep the previous `100dvh` behavior. Covered
  by a browser test that drives a shrinking visual viewport and asserts the composer stays inside
  it. Reported against an installed iOS PWA, which remains outside every compatibility claim; the
  layout defect itself is not iOS-specific.

## [v0.4.1-prealpha.1] — 2026-09-18

### Fixed

- Sign Web Push requests with the repository URL as the VAPID contact instead of a reserved
  `.invalid` `mailto:` address. Apple's push service rejected every JWT carrying the unreachable
  contact with `403 BadJwtToken`, so no iOS subscriber received an attention alert; FCM never
  checked it, which hid the defect on the qualified Android path. Reported and reproduced
  externally in [#173](https://github.com/alphastorm/omp-session-gateway/issues/173). iOS Safari
  remains outside every compatibility claim.
- Reject malformed media manifests before using their asset records, preserving validation
  diagnostics instead of throwing a type error. Cover canonical-package acceptance and realistic
  corruption, private metadata, and stale provenance with isolated package-level tests.
- Validate media capture provenance against the vendored browser-client pin rather than the
  independent OMP host baseline. Replace stale editorial-copy waits with rendered-state checks
  and regenerate the canonical synthetic media with Bun 1.4.0 and the v18.1.14 browser client.
  The strict media gate remains enabled; synthetic demonstrations do not qualify live workflows.

## [v0.4.0] — 2026-09-14

### Changed

- Qualify `v0.4.0-prealpha.1` for `0.4.0`, the first stock-mainline-compatible release, with
  published `v0.3.0` as the explicit fork-era predecessor. The stable lock binds the exact
  qualified candidate; publication status is recorded in the release ledger. Require an exact
  candidate for on-demand Debian qualification instead of scheduled runs on a stale default.
- Pass fresh Debian 13 x86-64, Mac14,3/macOS 26.6.1 arm64, and Pixel 10 Pro/Android 17/Chrome
  152.0.7977.82 qualification with stock OMP 18.1.20 and Bun 1.4.0. The approved 1,800-second
  relay check replaces the eight-hour gate for this release: eight-hour endurance was not rerun,
  no historical evidence transfers, and residual prolonged-operation risk is accepted.
- Scope Linux ARM64 upstream checks to the three discovery/query registry suites consumed by the
  gateway, rather than unrelated collaboration tests and upstream-wide checks. Keep the required
  Windows gate on gateway contracts, ACLs, and service lifecycle; upstream Windows fixtures fail
  on SIGTERM handling and a Bun 1.4.0 crash. Windows OMP integration remains unqualified.
- Cut over to stock mainline OMP `>= 18.1.20` after upstream PR #11908 (`4999b98bd5`), shipped
  in `v18.1.20`. Remove the fork-era OMP patch set and gateway publisher transport; read OMP’s
  discovery directory, poll metadata, and fetch capabilities per launch without storing them.
  `collab.autoStart` is the only OMP setting required. Rename the gateway-only readiness token
  to `readiness-token` and its rotation command to `rotate-readiness-token`; installation removes
  the legacy fork-era `publisher-token`. Add `omp.discoveryDir` and `omp.queryTimeoutMs` config;
  `registry.heartbeatSeconds` now controls polling. Launch returns `409 mode_unavailable` when
  the host no longer shares the requested role. Qualification uses fresh mainline evidence;
  no published fork-era result transfers.

### Added

- Publish a canonical public site at `alphastorm.github.io/omp-session-gateway` (overview, compare,
  status, security, `llms.txt`, sitemap) from `site/` through a SHA-pinned GitHub Pages workflow that
  stages brand and media assets from their single sources. `bun run check` now fails when the site
  stops stating the locked stable release or OMP baseline, references a missing asset, or drifts
  from its sitemap.

### Fixed

- Accept bare and `omp/`-prefixed version banners during post-release OMP inspection, preserving
  the minimum supported version instead of rejecting an already compatible installation.
- Bound discovery enumeration, file reads, and query concurrency; preserve metadata through transient
  directory faults, reject mismatched host identities, and isolate malformed snapshot projections.
- Revalidate launch authorization after capability queries and close late or already-settled query
  sockets without sending a request after timeout.
- Reject snapshot timestamps outside the JavaScript date range before ISO projection.
- Enforce the approved 1,800-second relay floor and reject inadequate resumed proof without
  bypassing pending cleanup.
- Verify Windows active reinstall through nonce-bound readiness and a changed listening port rather
  than PID inequality; describe the gateway readiness credential accurately in maintenance output.
- Preserve authored `omp.discoveryDir` and `omp.queryTimeoutMs` when an install changes the origin,
  allowlist, or port, without persisting omitted environment-derived OMP defaults.
- Start post-release OMP fixtures in their owned directory so discovery labels match the
  qualification target instead of the repository directory.
- Make the stable-release JSON schema version-generic while retaining exact runtime policy
  validation; a historical qualified lock cannot authorize a different release.
- Install the repository-pinned Bun in every CI job, including ephemeral fleet runners whose
  shared base image may carry an older runtime. Check this contract before running the suite.
- Run release-workflow shell fixtures without an undeclared host `jq` dependency, while preserving
  the shipped admission and publication decisions under a controlled command path.
- Accept an installed Android WebAPK resuming the collaboration route during post-release smoke,
  rather than incorrectly requiring the directory title or navigating away from the existing session.

The release entries below are **fork-era history**. Their patched OMP prerequisites, publication
credentials, exact commits, and qualification results apply only to the named historical artifacts,
not the current mainline prerequisite. They are preserved rather than reclassified as mainline proof.

## [v0.3.0] — 2026-09-09

### Added

- Phone-first Take photo / Choose existing composer in Control, with bounded metadata-free JPEG
  preparation, optional notes, previews retained until host acknowledgement, and read-only enforcement.

### Changed

- Require exact patched OMP v18.1.14 and Bun 1.4.0; carry native MathML and reconnect tail recovery.
- Qualify signed candidate v0.3.0-prealpha.3 independently on Debian 13 x86-64, Mac14,3 / macOS
  26.6.1 arm64, and Pixel 10 Pro / Android 17 / Chrome 152.0.7977.75. Fresh eight-hour relay
  endurance and 49-file runtime equivalence passed; no historical qualification transfers.
- Use v0.2.1 as the qualified gateway upgrade/rollback predecessor. Its separately activated OMP
  v17.4.1 prerequisite is not changed by gateway rollback.

### Fixed

- Preserve existing managed-install configuration unless explicitly overridden; fail closed on
  malformed configuration and reject browser-normalized unsafe Markdown link schemes.
- Correct provenance rehearsal parsing, stale prerelease notes, and ownership-safe Mac cleanup.
- Give patched-OMP qualification 8 GiB after the unchanged upstream check exhausted the 4 GiB
  host, retaining two CPUs, bounded execution, and mandatory teardown.
- Make unsafe-file fixtures independent of umask and remove redundant Windows ACL fixture work
  without widening the test timeout.

## [v0.3.0-prealpha.3] — 2026-09-08

### Changed

- Refresh the engineering OMP baseline to exact v18.1.14, including the standalone controller/publisher
  patch, wire package, browser source, native hashes, and Bun 1.4.0 toolchain. Published v0.2.1 and
  v0.3.0-prealpha.2 retain their original v17.4.1 evidence; no qualification transfers.
- Carry upstream native-MathML rendering and reconnect tail recovery into the pinned client, without
  KaTeX fonts, stylesheets, third-party runtime assets, or changes to the memory-only capability path.

### Fixed

- Reject browser-normalized unsafe Markdown link schemes, including tab-obfuscated JavaScript links.
- Repair provenance-rehearsal asset parsing and remove historical qualification claims from prerelease notes.
- Remove qualification-owned patched-OMP symlinks during Mac cleanup and detect dangling residue.
- Preserve existing managed-install configuration unless explicitly overridden; malformed configuration
  fails closed rather than being replaced with defaults.
- Remove the unshipped standalone client bootstrap and its process-wide React mock, closing the
  Linux ARM64 test-order leak without changing the shipped embedded client.
- Derive Mac qualification checks from the exact OMP pin and reject a stale Bun toolchain before
  host lanes; bind stable promotion to its qualified GitHub Latest predecessor.
- Align standalone Mac, Linux migration, and rollback helpers with the current candidate and
  predecessor so a manual invocation cannot silently qualify an obsolete pair.
- Keep Codecov's project status green across Bun's observed same-tree LCOV variance while retaining
  a blocking project gate for coverage drops beyond the two-point reporter-noise allowance.

## [v0.3.0-prealpha.2] — 2026-08-30

### Changed

- Make the Photo action explicitly offer **Take photo** and **Choose existing**. The camera path
  requests the rear-facing system camera while the library path remains an unrestricted image
  picker, avoiding Android's one-input camera-or-library ambiguity.

## [v0.3.0-prealpha.1] — 2026-08-29

### Added

- Add a phone-first photo composer to Control sessions: one tap opens the system camera/photo
  chooser, up to four previews stay beside an optional note, and the pinned OMP client sends the
  normalized images through its existing encrypted collaboration frame directly to the host.
- Reject source dimensions above an 8,192px edge or 20 megapixels, then re-encode JPEG, PNG, and
  WebP input in browser memory as metadata-free JPEG bounded to a 2,048px edge and 1 MiB per photo.
  The gateway, service worker, URLs, logs, and browser storage never receive the image; the
  normalized prompt follows ordinary OMP transcript and model-provider handling after send.

### Fixed

- Capture active composer pointers so a transient phone status row cannot move Send, Stop, or
  photo controls out from under a tap before release.
- Keep a photo and its note visible until the host transcript acknowledges the prompt; an
  interrupted send now preserves the exact draft and enables bounded Retry instead of forcing a
  retake.
- Enforce View/read-only state inside every mutating collaboration-client method rather than only
  through rendered control state.
- Preserve link-derived View state when an older host omits the optional welcome flag, suppress
  pending Ask-response replay after a read-only downgrade, and require the pre-send transcript
  baseline before any matching photo entry can acknowledge a draft.

## [v0.2.1] — 2026-08-28

### Changed

- Give working-session titles the full card width and move uptime, project, and model into one
  compact secondary row; show the useful model slug, remove wasteful flex gaps, strengthen title
  contrast, and replace the ambiguous × with a quiet 44px `Hide` action.
- Compress the all-clear state into the same left-aligned information grid as the directory,
  removing repeated live/working counts while preserving honest alert state.

### Fixed

- Report the true product version from managed installations and diagnostics: the published
  v0.2.0 archive still names its version directories, `status` output, and doctor bundles
  `0.1.0-<content-hash>` because two runtime constants sat outside the release version sweep.
  Install and rollback identity bind to the content hash and source commit, so behavior was
  unaffected; a version-coherence test now fails `bun run check` when any constant lags
  `package.json`.
- Prevent long session titles from colliding with Control and connection state in the mobile
  collaboration shell by giving the title its own full-width header row.
- Derive draft and published release asset names from the validated tag version; the first 0.2.1
  candidate failed closed after signing when draft validation still looked for 0.2.0 filenames.

## [v0.2.0] — 2026-08-28

### Added

- Restyle the couch-flow directory for phone-first triage: full-width session titles with a
  compact per-row **Dismiss here** control, sentence-case ask previews with option counts, a
  labeled **Requeue** control on held rows, a calm borderless **All clear** statement, and a real
  empty state when no session is live.
- Move background-alert control, notification detail, and build identity into one Settings bottom
  sheet behind a persistent masthead control; the seven exact alert states are unchanged, the
  toggle disables in place, and the resting screen claims "You'll get pinged" only while alerts
  are enabled.
- Precache the pinned collaboration client with the application shell, preload it from the
  document, and warm its module import while the directory idles, so View/Control taps pay only
  for the no-store launch request and relay connect; capabilities are still fetched only on tap.
- Render long transcripts incrementally in the embedded client: the initial snapshot defers to one
  loading placeholder until it completes, and the transcript windows to the newest entries with a
  **Show earlier** control instead of building the full history DOM at connect.
- Add device-local couch triage to the PWA: exact-ask **Hold for desk** preserves authoritative
  attention while advancing to the next request, and reversible **Dismiss here** hides a
  non-attention row on one device without stopping OMP.
- Add a fail-closed stable release policy: only the exact bare v0.1.0 tag selects the stable
  archive claim and GitHub Latest publication; every engineering, alpha, and beta tag remains a
  prerelease, and unknown or cross-version shapes fail before artifact creation.
- Require a signed-tag-bound stable qualification manifest plus a GitHub-verified annotated tag
  before stable publication; recheck checkout HEAD and tag target before provenance, draft creation,
  and public promotion. Move future signatures to signed-release.yml so the superseded historical
  tag workflow can be disabled.
- Retire historical GitHub workflow ID 316404456 with state deleted and activate hardened
  signed-release.yml as workflow ID 339848215, preventing old commits from selecting
  pre-remediation tag logic.
- Rehearse the exact six-asset GitHub draft/publish commands with gh 2.97.0 in a private repository:
  prerelease remained not-Latest, stable became non-prerelease Latest only when published, the
  latest-release API resolved to stable, and all synthetic releases/tags were removed.
- Validate draft and published release state through the GitHub API, including uploaded asset
  digests and Latest status; on a failed post-publication check, delete the release. A private live
  rehearsal verified draft, publication, deletion compensation, tag cleanup, and no residual release.
- Compare every GitHub asset digest to the exact locally signed file, retry draft/published state
  observation on bounded 0/2/4/8-second delays, and delete either a failed draft or an unverified
  public release. Move macOS sudo and Linux GitHub credentials from SSH argv/environment prefixes
  to a NUL-framed stdin bootstrap.
- Make physical Android acceptance browser-selectable and record the exact package, installed
  package version, Browser.getVersion revision, activity, and DevTools socket in evidence.
- Add prolonged-outage recovery guidance in a help panel carried by the loaded PWA shell. The PWA
  keeps its bounded retry path, suggests force-stop/reopen only after 45 uninterrupted seconds of
  visible failure, removes the guidance on recovery, and makes no third-party probe.
- Add a bounded post-release smoke command that verifies published stable provenance, upgrades or
  verifies the configured local Mac without changing config/token or unrelated Serve mappings,
  exercises exact patched OMP through an owned tmux fixture, and drives physical Android
  View/Control, forbidden-sink, same-page recovery, and installed-WebAPK checks before scoped cleanup.

### Changed

- Remove the completed implementation-handoff packet and consolidate its remaining contributor,
  attribution, backlog, and release guidance into maintained documents.
- Define stable 0.1 as support for the exact qualified Debian/macOS/Pixel/Tailscale/OMP matrix,
  not unnamed platforms or a promise that JavaScript can repair Chrome's process-wide network
  wedge. Windows, background Push qualification, Portal Tunnel, userspace networking, alternate
  relays, and paired OMP packaging remain explicitly outside this release.

### Fixed

- Keep Android Chrome's native EventSource reconnection alive after transport errors while retaining
  the bounded snapshot fallback, so a lost JavaScript timer cannot strand a long-lived PWA after
  Airplane mode or Doze. Physical qualification now reads rendered state without competing fetches
  and fails on any page reload.
- Make browser recovery failure tests wait for and assert an active replacement SSE stream before
  disconnecting it, eliminating a race where the snapshot hid the banner just before EventSource
  installation and the fixture's disconnect became a silent no-op.
- Let Android network recovery snapshots run for 20 seconds once a directory is loaded, and back
  repeated failures off with equal jitter to a 30-second ceiling instead of aborting and retrying
  every four seconds. This prevents reconnect churn from keeping a long-lived Chrome tab wedged
  after the phone's tailnet route returns.
- Harden stable qualification with durable Debian dispatch identity, same-commit receipts, restart-safe
  Mac cleanup, NUL-framed sudo transport, exact candidate/native-byte pins, workstation-staged rollback
  assets, bounded session paths, generic persisted failures, and zero-listener teardown evidence.
- Treat a ready Android directory with the owned target plus unrelated live sessions as recovered,
  and require disposable-target eligibility in the standalone capability leak sweep. The prior
  exactly-one-row probe falsely failed local post-release smoke while preserving unrelated sessions.
- Let the macOS patched-OMP helper consume an explicit pinned Bun executable and private build/native
  staging paths, so release smoke does not need to replace the user's global Bun runtime.
- Refuse a missing, unauthorized, or ambiguous adb device before post-release download, host
  mutation, or fixture startup instead of failing after an otherwise valid release setup.

## [v0.1.0-beta.1] — 2026-08-21

### Added

- Add deterministic, provenance-bound README media capture and verification, canonical mobile
  screenshots/GIF/MP4/product-flow assets, a product-first public README, a source-verified
  alternatives matrix, and draft launch copy. All public media uses seeded synthetic data.
- Record the protected default-relay replacement soak: the complete 28,800-second authored window,
  22 room transitions, final phase `live`, exit code 0, and no process restart.
- Add a fail-closed `beta` release channel. The release workflow accepts `v<version>-beta[.<n>]` and
  derives `OMP_RELEASE_CHANNEL=beta` only from that validated tag shape; `release-info.json` records
  a beta qualification that names the combinations recorded at the source commit and the exact
  patched OMP baseline while explicitly disclaiming stable or production readiness; and the
  conservative beta draft notes keep the Windows-unadvertised, Android network-change, and
  unsupported self-hosted/proxied relay caveats alongside the required exact OMP patch.
  `release-candidate` and stable tags stay rejected, pre-alpha and alpha archives stay
  byte-compatible, and the SBOM stays channel-independent.
- Qualify the exact signed beta candidate on Debian 13 x86-64, macOS 26.6.1 arm64, and Chrome
  151 / Android 17 on a physical Pixel 10 Pro; verify checksums, attestations, Cosign bundles,
  byte-identical rebuild, gateway lifecycle/capability isolation, exact patched-OMP source builds
  and real publication on both host architectures, alpha.1 gateway rollback-by-reinstall on Debian
  and macOS, manual exact-OMP symlink/config reversal, and a fresh default-relay smoke. Android
  radio recovery and background Push, Windows, Portal Tunnel, and self-hosted/proxied relays remain
  explicitly unadvertised.

### Changed

- Move the beta OMP baseline to exact `v17.4.1` /
  `9350b7990d26ebf69a604edc82d8558ef04adf30`, update `@oh-my-pi/pi-wire` to `17.4.1`, and
  regenerate the six-commit collaboration patch from the maintained downstream series plus the
  carried health-probe commit. The qualified route reproduced its patch tree, passed source checks,
  built a versioned binary, auto-published View/Control, and revoked on stop.
- Keep the exact tested v17.4.1 OMP patch as the beta installation prerequisite. Paired OMP
  signing/install/update/rollback stays deliberately deferred and is a disclosed limitation rather
  than a beta gate; stock OMP is never sufficient on its own. Published alphas remain immutable at
  their recorded v17.3.8 patch.

### Fixed

- Preserve OMP's immediate `Closing session…` status and arm its bounded slow-close timer before
  collaboration teardown; the v17.4.1 upstream regression test exposed the ordering defect during
  the patch rebase.
- Bind `release-info.json` qualification to the workflow-validated release channel, so alpha tags
  no longer ship the pre-alpha claim and unknown future channels fail before producing artifacts.
- Make pre-release candidate notes channel-neutral and bind them to the current OMP patch,
  advertised beta lanes, limitations, and `v0.1.0-alpha.1` rollback predecessor instead of the
  already-published alpha-point plan.
- Make the documented OMP binary route work on a fresh host without ambient Git identity or
  Rust/Cargo by supplying a scoped synthetic committer identity and staging the exact official
  `@oh-my-pi/pi-natives@17.4.1` platform addon before the upstream binary build; retain `bun setup`
  as the source-development alternative.
- Give Windows managed-service startup a measured 60-second hard readiness deadline while
  retaining 15 seconds elsewhere, so cold per-path ACL verification no longer rolls back a
  progressing service before it can bind. A persistent Server 2025 source lane now passes install,
  reboot→interactive-login startup, `doctor` 17/17, rotation, upgrade/rollback, patched OMP
  publication, and uninstall; Windows remains unadvertised until signed gateway/OMP artifacts
  repeat it.
- Reconcile every current beta support surface with candidate `.20`: replace stale alpha-era
  detailed matrix rows, narrow Push and Android outage promises, require exact Bun 1.3.14 for the
  qualified source route, name Portal Tunnel as unsupported, make gateway/OMP rollback separation
  explicit, scrub live identity/token/capability fingerprints from public evidence, and make the
  published-build verification recipe target `v0.1.0-beta.1` instead of a historical provenance
  test tag.

## [v0.1.0-alpha.1] — 2026-08-21

### Fixed

- Admit SSE consumers through an atomic registry snapshot/subscription handshake, serialize
  reentrant registry mutations, and isolate observer failures, so healthy consumers receive one
  snapshot followed by every later revision in strictly increasing order.
- Preserve a renewed Web Push subscription when an older in-flight delivery for the same endpoint
  fails permanently; stale cleanup now removes only the exact failed transport target.
- Return a collaboration page restored from the browser back/forward cache to the live session
  directory after its capability-bearing client has been disposed, rather than leaving an inert
  client shell or attempting to reuse the capability.
- Refuse install, stop, and uninstall before touching files or service-manager state when either a
  loaded manager identity or an unloaded definition belongs to another gateway installation root;
  an unavailable ownership probe now fails closed.
- Scope launch rate windows to the authenticated identity and operation instead of caller-selected
  instance IDs, preventing one allowed identity from exhausting bucket capacity for another.
- Clear systemd's start-rate counter before an explicit install or rollback restart, so several
  successful version switches cannot deadlock the next operator-requested recovery.

### Testing

- Cover identity-isolated launch rate windows, declared and streamed request-body ceilings,
  identity-scoped push deletion, reentrant registry ordering and observer failure, push-renewal
  races, file-only and manager-loaded service ownership, and capability-safe back/forward-cache
  restoration.

### Documentation

- Align the release and rollback guides with the published `v0.1.0-alpha` tag contract and the
  implemented `omp-gateway rollback [--to <version>]` command.

## [v0.1.0-alpha] — 2026-08-21

First advertised release. Qualified for Debian 13 (trixie) x86-64 and macOS 26.6.1 arm64 as hosts,
with Chrome `151.0.7922.139` on Android 17 as the client, and for nothing else. Both hosts were
qualified from a signed candidate whose executable surface is byte-identical to this release: all 46
files match, and the only differences are `sourceCommit`/`sourceCreated` in `release-info.json` and
the same commit and timestamp inside `SBOM.spdx.json`.

Requires Tailscale's **TUN-mode** client; the daemon refuses identity headers otherwise. Never enable
Tailscale Funnel. Android network-change recovery is a known limitation, Windows is implemented but
not advertised, and self-hosted or proxied relay modes remain unsupported.

### Added

- **Alpha decision is GO** for two host platforms and one client, against candidate
  `v0.1.0-prealpha.17`: Debian 13 (trixie) x86-64 and macOS 26.6.1 arm64 as hosts, with Chrome
  `151.0.7922.139` on Android 17 as the client. All six release blockers are closed. Nothing outside
  that combination is advertised, and the scope rule is unchanged: passing a platform permits
  advertising only that exact platform and version.
- Coverage reporting through Codecov, with the runtime's limits recorded in `codecov.yml` rather than
  left for a badge reader to misread: Bun emits **no** branch records at all and no per-function
  attribution, and it omits modules no test imports. `scripts/module-import-sweep.test.ts` imports
  every server-side module so an untested file becomes a visible row instead of an absent one, and it
  doubles as a smoke test for import-time side effects — which is how it found that
  `synthetic-publisher.ts` published sessions into a live gateway merely by being imported.
- `apps/gateway/test/security-mutations.test.ts` weakens seven named security guards in a copy of the
  tree and requires a specific named test to fail, so the suite demonstrates that its assertions
  discriminate rather than only that lines executed. A `find` pattern that stops matching is a
  failure rather than a skip, because a silently inapplicable mutation is worse than none.
- `runDoctorChecks` takes an injectable topology probe, closing a wiring gap an earlier commit
  recorded as unprotected in its own message.
- `doctor` now withholds `listenerLoopbackOnly` when tailscaled owns no TUN device. A loopback bind
  address is necessary but not sufficient, because userspace-networking `tailscaled` forwards inbound
  tailnet connections to localhost and the caller then arrives as a loopback peer that `auth.ts`
  trusts ([#98](https://github.com/alphastorm/omp-session-gateway/issues/98)).
- A scheduled capacity workflow and an evidence checker that compares machine-readable qualification
  records against the ledger, so a claim that contradicts its own measurement fails mechanically
  rather than relying on someone rereading a log.
- `omp-gateway rollback` is qualified on Linux, and a Linux lane now exercises the command itself
  rather than only rollback-by-reinstall.

### Security

- **The daemon now refuses to believe `Tailscale-User-Login` unless Tailscale's tunnel device is
  present.** `tailscaled --tun=userspace-networking` has no TUN device, so its netstack forwards
  inbound tailnet connections to localhost; a listener bound strictly to `127.0.0.1` was therefore
  reachable from the whole tailnet, and the caller arrived as a loopback peer whose forged identity
  header was trusted verbatim. Demonstrated against a real host, from a distinct tailnet node, on a
  build whose listener was correctly loopback-bound
  ([#98](https://github.com/alphastorm/omp-session-gateway/issues/98)).

  In `tailscale-serve` mode the gateway now reads the host's interface table and returns `403` to
  every request unless an interface carries an address in `fd7a:115c:a1e0::/48` or a
  `100.64.0.0/10` host route on a tunnel-named interface. `100.64.0.0/10` alone is not accepted: RFC
  6598 assigns it as shared space that carriers and container networks also use, so a CGNAT address
  on an ordinary interface proves nothing. `doctor` gains `loopbackTrustSound`, and an admitted SSE
  stream is re-authorized on each keepalive so a feed cannot outlive the topology that justified it.

  **This is a behaviour change.** A host running userspace-mode `tailscaled` now receives `403`
  instead of working; that configuration was never supported and is the vulnerable one.
  `auth.trustIdentityWithoutTailnetDevice` exists for loopback-only harnesses on machines with no
  Tailscale installed, logs `http.identity_trust_declared` whenever it is set, and cannot influence
  what `doctor` reports. Note that a config carrying that key will **not** load on an older gateway,
  which rejects unknown `auth` keys, so a host that sets it cannot roll back without editing config.

- `SECURITY.md` now names userspace-mode `tailscaled` as a forwarder that defeats loopback trust.
  This was previously implied by a general rule about tunnels and reverse proxies; it is now stated
  explicitly because it is the forwarder an operator is most likely to run, and because it was
  demonstrated as a working remote authentication bypass against a real host.

- Bumped `actions/attest-build-provenance` from v2.4.0 to v4.2.2, two majors on the action that
  produces release provenance. Validated by a tag run rather than a pull-request check, because
  `release.yml` executes only on tag pushes and a green check on the pull request would have proved
  nothing about the attestation path. `provenance-test-v0.1.0.11` published six assets whose
  checksums, three GitHub attestations and three Cosign bundles all verified independently from a
  clean directory, with a byte-identical rebuild from the exact tag.

### Known limitations

- Recovery after an abrupt radio transition on Android may require force-stopping Chrome.
  Chrome-for-Android wedges its own network stack browser-wide while the device remains healthy, so
  network-change and reconnect are not proven
  ([#65](https://github.com/alphastorm/omp-session-gateway/issues/65)).
- Windows is implemented and partly qualified but not advertised
  ([#90](https://github.com/alphastorm/omp-session-gateway/issues/90)).
- Self-hosted and proxied relay modes remain unsupported.

### Fixed

- Mirror the upstream fix for the silent publisher latch
  ([#61](https://github.com/alphastorm/omp-session-gateway/issues/61)) as the sixth commit of the
  OMP handoff patch. `CollabRegistryPublisher` latched publication off in one place and never reset
  it, and its setup `catch` treated every error that was not `ENOENT`/`ECONNREFUSED` as a security
  event, so a transient publisher-token read was indistinguishable from a real privacy violation.
  Because `CollabController` builds the publisher once behind `??=`, `/collab stop` then `/collab`
  reused the latched instance, and a live session stayed absent from the directory for the rest of
  the OMP process lifetime while the daemon reported healthy. Only a deterministic
  `PublisherSecurityViolation` now latches; everything else retries with backoff, a manual
  `/collab` resumes, and `/collab status` reports the publication state.

- Re-bind the registry socket when its path disappears underneath the daemon. macOS reaps idle
  per-user `TMPDIR` entries, which deleted `registry.sock` and its parent directory while Bun kept
  listening on the unlinked inode, so every OMP publisher failed to connect with `ENOENT` and no
  session could ever appear. The daemon now records the bound device/inode, re-checks the path every
  15 seconds, and recreates the private runtime directory and listener when the path is gone. A path
  owned by a different inode is reported as unhealthy instead of being clobbered.
- Report `status: "degraded"` from `GET /api/v1/health` when publishers cannot reach the registry
  endpoint. Readiness previously proved only that the HTTP listener answered, so a daemon that no
  publisher could reach still passed `status`, `doctor`, and install readiness checks.

### Changed

- Refresh the OMP pin from `v17.0.6` / `89d6a8f6d14286f32f09ec9c8aa8af7b3451d2d6` to `v17.3.8` /
  `858f7dd91fff9b84cf8a2c6a6bb85aa0e6d03a55`. The previous mbox no longer applied
  (`interactive-mode.ts`, `agent-session.ts`, `session-manager.ts`, and `builtin-registry.ts`
  conflicted), so it is regenerated as five commits reproducing tree
  `1320e3e7e7596dbe2f6a130d568072a9a38f2943`. The first four are the reviewed handoff artifact
  `gateway-collaboration-v17.3.8.mbox` (sha256 `f63f74c9…`) applied verbatim; the fifth restores the
  health-probe commit the maintained series no longer carries. `@oh-my-pi/pi-wire` moves to `17.3.8`; `collab-web`
  stays at package version `16.3.6` with refreshed source.
- Re-vendor the pinned collab client onto `v17.3.8`. Only `Composer.tsx` needed manual resolution
  (upstream added `RefObject` and composition handlers; the gateway had added `useMemo` and
  `disabled`); all eleven prior local patches survived unchanged. The client keeps npm `marked`
  rather than upstream's new `@oh-my-pi/pi-utils/marked`, because that import pulls
  `@oh-my-pi/pi-natives` and its per-platform binaries into a previously pure-JavaScript runtime
  closure. The `Marked` API is identical, so the divergence is one import line.
- Reset every native, Tailscale, relay, Android, browser, and signed-artifact ledger row to
  **NOT RUN** for the new pin. Only source-level evidence was regenerated; the previous pin's
  platform qualification does not transfer.

### Testing

- Scale the OMP publisher fixtures' per-test and handshake budgets by platform. Every Windows
  publisher-token fixture is secured, and the publisher's token ACL validated, by spawning
  `powershell.exe`; hosted runner images made that spawn cost seconds rather than milliseconds, so
  the file's first test — which pays two cold starts — exceeded the 5-second default and the
  2-second handshake budget while asserting security behavior that had not regressed. The patch is
  regenerated, so its five commit SHAs changed.
- Drive a virtual clock in the collab-client fake-timer harness. `CollabSocket` schedules its idle
  relay probe as `lastRelayActivityAt + RELAY_IDLE_PROBE_MS - Date.now()`, and `#commit()` runs
  between the two reads, so faking `setTimeout` while leaving `Date.now()` on the wall clock let
  real milliseconds shorten the delay to `9_99x`. The relay-probe test failed roughly one full-suite
  run in six. The clock now advances only when a fake timer fires; injecting 3 ms of real work into
  `#commit()` reproduced `9997` before the change and `10000` after.

## [0.1.0-prealpha.14] - 2026-07-26

### Added

- Measure the same-origin gateway path with adaptive probes and the encrypted browser-to-host relay
  path with optional idle ping/pong frames; ordinary host traffic provides passive relay liveness
  between explicit bidirectional probes.
- Keep submitted Ask actions in a disabled `Sending…` state until the host acknowledges
  `ui-request-end`, including idempotent resend and acknowledgement after relay reconnection.

### Changed

- Keep healthy collaboration chrome quiet as a green dot. Brief interruptions show only
  `Reconnecting…`; failures lasting three seconds identify the gateway or relay and show the next
  jittered retry, while recovery confirms `Connected` briefly.
- Replace fixed gateway polling and deterministic reconnects with RTT-adaptive timeouts,
  two-result hysteresis, passive liveness, hidden-page probe cancellation, bounded WebSocket
  handshakes, and capped full-jitter retry scheduling. Directory metadata cannot replace `Sending…`
  with `Answered` before host acknowledgement. The existing no-secret service worker remains
  deliberately unchanged; Workbox and Background Sync add no safe value to the capability-bearing
  live path.
- Stop collaboration path probing as soon as the client becomes terminal so the final action and
  keyboard focus remain stable. Standalone select responses now retain the chosen option and expose
  the same visible, polite `Sending…` acknowledgement state as the embedded PWA shell.

### Testing

- Exercise gateway hysteresis/timeouts, event-cancelled probes without false degradation, recovery
  without an `online` event, hidden-page relay cancellation, blackholed WebSocket handshakes,
  relay idle-probe failure, stale-pong rejection, full-jitter retry caps, delayed snapshot sync,
  response resend/acknowledgement, acknowledgement-gated answer feedback in embedded and standalone
  modes, terminal focus and probe shutdown, quiet accessible healthy chrome, keyboard triage
  dismissal, outage attribution changes, recovery confirmation, and unobscured `Sending…` feedback
  at both Android viewports.

## [0.1.0-prealpha.13] - 2026-07-26

### Fixed

- Match the approved Couch Flow 3d client body: remove the embedded client's competing header and
  agent rail, keep one transcript/composer, and render the active Ask as the native input card with
  numbered radio rows, explicit selection, recommendation badge, and green `Send` action.
- Complete all four shell triage states. Answer feedback remains dismissible; relay reconnection
  and clean session end now remain visible below the composer with exact copy, status markers, and
  the specified return action.
- Center the shell title independently of its left/right controls and keep every top-bar target,
  composer inset, and bottom safe-area boundary intact at both approved Android viewports.

### Security

- Keep the collaboration capability confined to the pinned client's in-memory bootstrap while the
  gateway shell receives lifecycle state only; no capability enters shell markup, URLs, history,
  storage, caches, or diagnostics.

### Testing

- Exercise embedded Ask selection/submission, recommendation ownership, transient relay recovery,
  clean ended-session feedback, absent duplicate chrome, and non-overlapping composer/triage
  geometry at 390×844 and 412×915.

## [0.1.0-prealpha.12] - 2026-07-26

### Fixed

- Implement the approved Couch Flow 3d shell as one fixed frame: gateway top bar, the untouched
  pinned collaboration client, and an answer-only bottom triage bar below the composer.
- Remove the embedded client's connecting window and ended-session popup; connection lifecycle is
  represented only by the shell's Connected, Reconnecting, or Offline chip.
- Show triage feedback only after the exact opened request resolves, then dismiss it after eight
  seconds, tap-out, or swipe without covering the composer or its safe-area inset.
- Route direct and historical `/client/` navigation back through the PWA directory and stop
  shipping the obsolete popup/MessageChannel bootstrap.

### Security

- Continue passing the launch capability directly into the pinned client mount in memory without
  adding it to shell state, DOM, URL, history, browser storage, or service-worker caches.

### Testing

- Exercise the exact three-child shell frame, single transcript/composer/interrupt controls,
  lifecycle-popup suppression, answer-only triage, composer geometry, Back restoration, and direct
  `/client/` recovery at both Android viewport sizes.

## [0.1.0-prealpha.11] - 2026-07-26

### Fixed

- Match the approved couch-flow resting screen exactly: remove the explanatory lede and footer,
  keep background-alert settings below the session directory, and restore all-clear state, list
  order, and scroll position immediately from route-safe history state.
- Drive the collaboration shell's Connected, Reconnecting, Offline, and ended states from the
  pinned client's lifecycle instead of rendered-text inspection; focus request Control on the
  pending composer and keep all four triage states outside its viewport.
- Complete answer feedback with exact next/all-clear copy, eight-second expiry, tap-out and swipe
  dismissal, and authoritative request-resolution gating.
- Use the exact phone, tailnet, desktop, and relay failure copy while preserving timestamped,
  authenticated session metadata through transient transport failures.

### Security

- Bind every request-specific Control launch to both generation and opaque request ID at the final
  capability lookup, closing the same-generation clear/re-arm race for home, shell, triage, and
  notification launches.

### Testing

- Exercise one through six asks, all-clear, every failure banner, exact shell lifecycle and triage,
  composer inset, request-bound Control, and cache-first Back behavior at 390×844 and 412×915.

## [0.1.0-prealpha.10] - 2026-07-26

### Added

- Complete the approved Couch Flow handoff with whole-screen waiting/all-clear modes, FIFO ask
  ordering, boolean fallback, whole-row session actions, exact collaboration-shell triage, and
  capability-free directory order/scroll restoration.
- Add per-device Private, Session, and Preview notification detail with a mobile bottom sheet,
  server-built payloads, exact-request clearing, one notification per session, app badge counts,
  and notification-to-Control request routing.

### Fixed

- Distinguish phone-offline, tailnet-unreachable, desktop-unreachable, and relay-reconnecting states
  while retaining the last authenticated directory with a freshness timestamp.
- Remove the prominent manual Refresh control; liveness detection, bounded reconnect, and PWA
  activation now own routine recovery.

### Security

- Derive opaque ask identities in gateway memory without changing the capability-bearing publisher
  contract; revalidate the exact ask and generation before every notification-launched Control.
- Keep collaboration capabilities out of push state and payloads, notification data, URLs, history,
  browser storage, caches, logs, and diagnostics while limiting optional visible detail to the
  level selected for each device.

## [0.1.0-prealpha.9] - 2026-07-26

### Fixed

- Show an accent `Recommended` badge on the explicitly recommended option while an Ask request is awaiting a remote Control response, including late joins, without treating OMP's default selection index as a recommendation.

## [0.1.0-prealpha.8] - 2026-07-25

### Added

- Replace the mixed session-card dashboard with the approved ask-first couch flow: a FIFO boolean-only attention queue, gold request hero, compact working rows, and an all-clear resting state.
- Wrap the pinned collaboration client in gateway chrome with Sessions navigation, View-to-Control upgrade, relay state, in-memory directory/scroll restoration, and authoritative answer/ended triage bars.

### Fixed

- Recover dashboard sessions automatically across half-open Wi-Fi/Tailscale transitions by closing silent SSE streams after 12 seconds, timing out snapshots after 4 seconds, and retrying on bounded 1/2/4-second backoff.
- Refresh an active collaboration relay transport after browser network changes or a failed-then-recovered 3-second same-origin health probe, without persisting or transmitting a collaboration capability.
- Activate changed PWA shells automatically without a manual Refresh: idle directories reload through a scrubbed no-store update route, while pending or active collaboration defers the new document until ordinary failure recovery, Back, or Leave.
- Run Playwright through a cross-platform Bun wrapper that clears the conflicting `NO_COLOR` value before worker startup when the harness forces color, removing Node's ignored-environment warning without suppressing other warnings.

### Security

- Keep the redesign on the existing metadata-only `inputRequired` contract: no prompt previews, request IDs, collaboration capabilities, URLs, storage, or service-worker payloads were added.

### Changed

- Record the user-reported physical Android `v0.1.0-prealpha.7` core background-Push flow as partial evidence while keeping exact-version lock-screen, force-stop, stale-generation, network-change, and forbidden-sink qualification open.

## [0.1.0-prealpha.7] - 2026-07-24

### Fixed

- Correct the release install/upgrade and rollback instructions to include the CLI's required `--origin` and `--allow` values. The signed `v0.1.0-prealpha.6` artifact remains valid, but its published install command was incomplete.

## [0.1.0-prealpha.6] - 2026-07-24

### Added

- Add explicitly enabled background Web Push using private persisted VAPID/subscription state, strict metadata-only attention/resolution payloads, duplicate collapse, resolution cleanup, and stale-endpoint pruning.
- Add one-tap notification-to-Control routing through a synchronously scrubbed metadata-only path, exact current-generation/attention validation, and the existing no-store in-memory capability launch.

### Security

- Keep prompt/session labels, paths, request data, transcript content, and collaboration capabilities out of push state, payloads, visible notification text, routes, history, service-worker messages, logs, and diagnostics.
- Treat browser push endpoints/keys and the VAPID private key as bounded user-only state; retain the session registry and collaboration capabilities in memory only.

### Changed

- Recorded the signed `v0.1.0-prealpha.2` recovery relay soak as passed after 28,800 seconds, eight room transitions, a live final phase, no restart, and a 720 KiB gateway RSS increase; physical Android relay qualification remains open.
- Recorded the corrected `v0.1.0-prealpha.4` physical trial on Pixel 10 Pro / Android 17 / Chrome 150: installed-PWA View/Control/Back, exactly-once retained response, attention clearing, metadata-only foreground and lock-screen notification, dashboard-only notification tap, lock/resume, network transition, relay reconnect, generation replacement with stale `409`, and TTL removal/republication passed. Distinct-device denial, deep browser-sink inspection, physical interrupt, remaining switch/branch/resume cases, and signed host release qualification remain deferred.
- Recorded the signed `v0.1.0-prealpha.5` physical Android three-process and silent-partition trial plus a 50-publisher capacity run: all three real OMP cards appeared automatically, Airplane mode cleared them by the 40-second observation after the configured 35-second deadline, and recovery restored exactly three, while 50 normal-cadence publishers averaged 0.125% of one CPU core and stayed below 63 MiB observed daemon RSS.

## [0.1.0-prealpha.5] - 2026-07-21

### Fixed

- Replace opaque SSE comment pings with metadata-free `keepalive` events and clear session cards after two missed heartbeats, so silent Android/Tailscale network partitions cannot leave stale sessions visible.
- Fetch a fresh authoritative snapshot when transport resumes; physical Android testing covered three real auto-published OMP sessions, Airplane-mode loss, bounded stale-state clearing, and automatic three-card recovery without Refresh.

## [0.1.0-prealpha.4] - 2026-07-21

### Fixed

- Mount the collaboration client in the installed PWA's current document so Android Chrome cannot discard the in-memory capability handoff by reusing a standalone window without `window.opener`.
- Preserve the separate same-origin `MessageChannel` bootstrap only as an ordinary-browser fallback, with Android-sized View/Control launch, back-navigation, URL, history, storage, cache, and no-popup regression coverage.

## [0.1.0-prealpha.3] - 2026-07-21
### Added

- Publish a strict metadata-only `inputRequired` boolean, surface attention-first session cards, and retain bounded host-origin response requests so a later Control guest can answer once while View remains read-only.
- Add explicitly enabled foreground browser notifications for authoritative false-to-true attention transitions; permission is never requested on load, state remains volatile, and notification taps return only to the dashboard.
- Add deterministic dashboard/service-worker tests and Android-sized Playwright coverage for attention ordering, stale-state clearing, notification dedupe, click routing, and forbidden-content canaries.

### Changed

- Pin the OMP integration and collab-web source to `can1357/oh-my-pi@89d6a8f6d14286f32f09ec9c8aa8af7b3451d2d6` (nearest release v17.0.6).
- Split the downstream OMP artifact into four reviewable commits covering controller/publisher integration, bounded pre-writer request retention, generation-scoped response-required publication, and collaboration-aware response UI/startup ordering.

### Security

- Keep prompt text, options, prefills, answers, request IDs/types/counts, and collaboration capabilities out of IPC metadata, list/SSE responses, DOM copy, notifications, service-worker messages, storage, caches, logs, diagnostics, screenshots, and traces.
- Authenticate Windows named-pipe servers with the same nonce-bound mutual HMAC handshake used on POSIX before the publisher sends any proof or capability-bearing frame.


## [0.1.0-prealpha.2] - 2026-07-21

### Fixed

- Recover established collaboration guests across transient relay room replacement with bounded exponential retries while keeping initial missing rooms and exhausted recovery terminal.

## [0.1.0-prealpha.1] - 2026-07-21

### Added

- Versioned protocol package with strict publisher, metadata, SSE, launch, and secret-separation validation.
- Authenticated local IPC registry, generation revocation, monotonic TTL expiry, publisher bounds, and privacy-safe logging.
- Loopback HTTP API with Tailscale identity allowlisting, exact-Origin launch protection, SSE, security headers, and no-store responses.
- Mobile PWA with live session states, explicit View/Control actions, safe back behavior, and shell-only service-worker caching.
- Pinned OMP collab-web source with direct in-memory one-time `MessageChannel` capability bootstrap.
- Apply-ready OMP `CollabController`, auto-start, local publisher, lifecycle revocation, and test patch.
- Cross-platform user-service definitions and management commands for install, uninstall, status, doctor, token rotation, and Serve guidance.
- Deterministic redacted diagnostics archives and Bun-runtime release archives with SPDX 2.3 dependency inventories and SHA-256 manifests.
- Keyless GitHub OIDC build attestations and Cosign signatures with immutable tag-triggered pre-alpha releases and documented verification.
- Unit/integration coverage for protocol, registry, IPC, HTTP authorization and launch, config permissions, services, diagnostics, and capability leaks.
- Explicit compatibility/support matrices and a release-status gate ledger separating implemented, smoke-tested, qualified, and supported claims.
- Protected `main` with signed commits, pull-request/CI gates, immutable releases, dependency alerts, automated security updates, secret scanning, and push protection.
- Loopback-only, no-store-enforcing default-relay soak harness with bounded duration and secret-free results.

### Changed

- Replaced handoff-only `bun run check` with TypeScript, browser/client build, full test, handoff, and capability-leak gates.
- Pinned the research baseline to OMP commit `39c95e5e29b1c8b082059f57421ce445c3dffdd4` (nearest release v17.0.5).
- Kept all platform and Android support entries unadvertised until real-device and cross-OS acceptance passes.
- Qualified the final source-review-hardened OMP patch in the complete pinned upstream checkout; checks and every official TypeScript test bucket passed with documented upstream-baseline exclusions restored afterward.
- Completed an eight-hour default-relay endurance run: the read-only client remained connected for 28,804 seconds and finished in the live phase.
- Published and independently verified the immutable provenance-test `provenance-test-v0.1.0.8` from the post-soak `main` commit, including deterministic archive/SBOM/checksum reproduction, GitHub build attestations, Cosign bundles, and immutable release-asset attestations.
- Published and independently verified immutable provenance-test `provenance-test-v0.1.0.9` from protected `main`, including the mutual-authentication and reconnect hardening, current hosted Windows qualification, byte-identical exact-tag archive/SBOM/checksum reproduction, GitHub build attestations, Cosign bundles, and a signed-artifact macOS packaging/runtime smoke through Tailscale Serve; native lifecycle and physical Android gates remain open.
- Published and independently verified corrected immutable provenance-test `provenance-test-v0.1.0.10` from protected `main`, including host-suspension reconnect recovery, current hosted Windows qualification, byte-identical exact-tag archive/SBOM/checksum reproduction, GitHub build attestations, Cosign bundles, and signed-artifact macOS Serve, restart, patched-publisher, and finite-suspension smoke; native lifecycle and physical Android gates remain open.
- Documented the distinct product boundaries and best-fit workflows for OMP Session Gateway and `omp-deck` without presenting either as a universal replacement.
- Adopted the dark-first Gate visual identity across the PWA and repository, including installable platform icons, accessible View/Control hierarchy, branded social artwork, and a normative brand specification.

- Made production install a config/service/runtime transaction with prior-endpoint checks, instance-bound HMAC readiness, verified legacy-runtime rollback, exact external Serve-port guidance, and recovery uninstall that does not require a readable application config.

### Fixed

- Kept Bun's HTTP idle timeout above the SSE keepalive interval so live updates do not cycle through reconnect state.
- Close authenticated publisher sockets without a protocol-error payload after idle expiry or missing heartbeat state so the existing bounded reconnect path republishes sessions after host suspension; isolated launchers can now select the publisher-token file without replacing child-tool XDG configuration.
- Refresh the active gateway card's bounded title, directory basename, and `provider/model` metadata after live OMP name, working-directory, or model changes without rotating its generation or capabilities.
- Redirect direct, reloaded, invalid, and BFCache-restored collaboration client documents to the secret-free session directory; discard stale reconnect sends and emit a fresh guest hello before current-generation frames.
- Force a fresh collab relay transport after mobile foreground and online transitions so suspended sockets cannot remain silently stale.
- Revoke the active OMP collaboration generation before session mutation, keep manual hosts stopped when auto-start is off, force explicit relay replacements, and revoke/re-publish same-relay View/Control mode changes.
- Harden Windows config and publisher-token paths with current-user/SYSTEM-only ACLs, write Task Scheduler XML as UTF-16, run Bun directly, and wait for exact task termination during reinstall and uninstall without exposing a loopback shutdown credential.
- Bound unauthenticated IPC handshakes and authenticated publisher idleness so stalled local clients cannot exhaust publisher capacity; partial frames now use fixed-capacity buffers that are scrubbed on release.
- Made unsafe-permission test fixtures independent of the invoking shell's `umask`.
- Bound registry authentication, frame buffering, idle connections, publisher slots, private config/token reads, diagnostics command output, and launch-path decoding; verify POSIX publisher endpoint ownership; reject cross-connection instance replacement; and derive Windows pipe names from a normalized stable user identity.
- Authenticate both registry peers with fresh nonces and domain-separated HMAC proofs before capability release; never send the publisher key over IPC; reject replayed proofs and fake named-pipe servers; and enable the OMP publisher's current-user Windows named-pipe path with strict token ACL validation.
- Detect bare default-relay capabilities in leak scans and redact malformed collaboration capabilities from parser errors so they cannot enter logs or crash reports.
- Authenticate loopback startup/doctor readiness with a publisher-token HMAC challenge so another local account cannot satisfy install health checks by pre-binding the configured port.
- Stage immutable content-addressed gateway runtimes, verify their manifests and payload digests across version upgrades, idempotently reuse a verified payload during Windows reinstall, preserve the prior runtime for rollback, and retain the fresh publisher token while stopping the service if rotation restart fails.
- Ship `bun.lock`, its SHA-256, the embedded SPDX inventory, complete reviewed license texts, and the distributed OMP coding-agent patch component in deterministic release archives.
- Detect raw extensionless publisher-token files, percent-encoded legacy collaboration links, and contextual publisher-token JSON/file leaks in staged release payloads and CI leak gates.
- Reject unknown CLI options, missing values, and query-bearing API/static requests before mutation or cache admission; rate-limit repetitive denial/protocol logs; bound readiness response bodies; order PWA snapshots and SSE events by connection epoch and revision; clear stale metadata on transport loss; distinguish empty, unauthorized, offline, unavailable-action, and busy states; and arm the client handoff before capability fetch so an immediately ready collaboration window cannot race launch.
