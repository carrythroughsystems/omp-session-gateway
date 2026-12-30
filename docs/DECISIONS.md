# Architecture decision records

ADR-001 through ADR-027 are **fork-era historical records**. Their references to patches,
publication credentials, endpoint settings, source pins, and qualification results describe the
then-current architecture, not the shipping prerequisite. ADR-028 records the mainline cutover;
entries superseded by it keep their original rationale and evidence below.

## Current implementation audit — 2026-09-14

This note describes current discrepancies; it does not amend the historical decisions below.

- **ADR-016 recovery timing:** ADR-019 supersedes clearing last-known metadata on transport
  failure, and ADR-020 supersedes the collaboration-client probe mechanics. The 5-second SSE
  keepalive and 12-second silence deadline remain implemented. Current directory recovery instead
  uses 20-second snapshots after the initial 4-second request and randomized delays in the upper
  half of 1/2/4/8/16/30-second caps. That numeric policy differs from ADR-016; this audit does not
  approve the divergence.

See [ARCHITECTURE.md](ARCHITECTURE.md) and [PROTOCOL.md](PROTOCOL.md) for current behavior.

## ADR-001 — Use a PWA, not a native Android protocol client

**Status:** Accepted

**Context:** OMP already ships a browser collaboration client that understands the encrypted capability, relay protocol, transcript, composer, tools, interrupts, and subagents.

**Decision:** Build a PWA dashboard and reuse that client. Add a TWA only for packaging needs.

**Consequences:** Lowest duplication and protocol risk. Native-only background/OS features are deferred.

---

## ADR-002 — Aggregate through a local daemon

**Status:** Superseded by ADR-028 (publication transport); fork-era record

**Context:** Multiple independent OMP processes need one discoverable list. Capabilities must not be persisted to disk.

**Decision:** A per-user daemon holds an in-memory registry and receives authenticated local IPC publications.

**Consequences:** Requires one autostart component, but provides clean lifecycle/TTL semantics and one secure phone endpoint.

---

## ADR-003 — Require a small OMP core patch

**Status:** Superseded by ADR-028 (core-patch prerequisite); fork-era record

**Context:** Process scanning cannot create/recover a live collaboration host, and the documented extension API does not currently expose built-in collab startup.

**Decision:** Extract a reusable `CollabController`, add opt-in auto-start, and publish controller events. Preserve an upstream-safe default of off.

**Consequences:** A fork/PR is required initially. The patch can later enable an extension-only publisher.

---

## ADR-004 — Tailnet-only dashboard via Tailscale Serve

**Status:** Accepted

**Context:** The dashboard distributes bearer capabilities and must not be public. The user wants access from one Android phone without port forwarding.

**Decision:** Bind the gateway to loopback and expose it through Tailscale Serve, with grants and application allowlisting.

**Consequences:** Requires Tailscale on both devices and initial login. Avoids public ingress and supplies authenticated identity headers.

**Amendment — 2026-10-22:** Every gateway keeps this loopback and Tailscale Serve boundary; opt-in cross-origin read and launch access from explicitly trusted dashboard origins uses browser-direct CORS without server-side proxying ([ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)).

---

## ADR-005 — Keep the existing E2EE relay for v1

**Status:** Accepted

**Context:** The collaboration protocol already encrypts payloads client-side. Proxying/self-hosting the relay increases deployment and long-lived WebSocket risk.

**Decision:** Use the existing relay for v1. Self-hosting is optional after a soak-tested transport is available.

**Consequences:** The relay still observes limited traffic metadata and remains an availability dependency, but not plaintext/content keys.

---

## ADR-006 — Capabilities are memory-only and fetched just in time

**Status:** Superseded by ADR-028 (daemon capability storage); fork-era record

**Context:** Full links grant control; even view links expose sensitive transcripts.

**Decision:** Store capabilities only in daemon and process memory, omit them from list/SSE, and return one only after an explicit no-store launch POST.

**Consequences:** Daemon restart loses the registry until live OMP publishers reconnect, which is desirable. Offline access is intentionally impossible.

---

## ADR-007 — Use SSE for dashboard metadata

**Status:** Accepted

**Context:** The dashboard needs one-way low-rate updates; WebSocket proxying is unnecessary for discovery.

**Decision:** Use ordinary HTTP plus SSE for metadata. The collab client connects directly to its relay.

**Consequences:** Simple proxy behavior, reconnection, observability, and security. No secret crosses SSE.

**Amendment — 2026-10-22:** SSE (`GET /api/v1/events`) remains same-origin to the hosting gateway; remote fleet targets are polled via browser-direct `GET /api/v1/sessions` ([ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)).

---

## ADR-008 — Optional WebAuthn gate, not native biometrics

**Status:** Proposed after v1

**Context:** A lost/unlocked phone with an active tailnet identity could control sessions.

**Decision:** Offer WebAuthn user verification for Control launches before considering a native app.

**Consequences:** Strong user-presence check with the same PWA; requires one-time credential enrollment.


---

## ADR-009 — Bootstrap the collab client in memory, not through a URL

**Status:** Accepted

**Context:** OMP browser deep links conventionally carry the collaboration capability in a URL fragment. Fragments are not sent to the HTTP server, but they can remain in browser history, copied URLs, screenshots, and test artifacts.

**Decision:** Add a small pinned/upstreamable in-memory bootstrap API to `collab-web` and pass the just-in-time capability directly from the PWA. A same-origin `MessageChannel` is acceptable for a separate client page. Ephemeral fragment removal is a temporary compatibility fallback only.

**Consequences:** Requires a small collab-web integration change, but materially reduces accidental persistence and makes the security invariant testable. Reload intentionally returns to the session directory.

**Amendment — 2026-10-22:** Capabilities launched from a configured remote fleet origin are passed into the same hosting-document in-memory bootstrap without URL fragments or storage ([ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)).

---

## ADR-010 — Open source under MIT with no telemetry by default

**Status:** Accepted

**Context:** The gateway handles powerful bearer capabilities, so users benefit from auditable code and reproducible releases. The upstream OMP project is MIT-licensed.

**Decision:** Publish OMP Session Gateway under MIT, preserve upstream notices, ship no telemetry/analytics/remote runtime assets, and require private vulnerability reporting plus release provenance.

**Consequences:** Public review improves trust, while maintainers assume responsibility for security triage, dependency hygiene, compatibility documentation, and release integrity.

---

## ADR-011 — Pin OMP main and patch collab-web source in memory

**Status:** Superseded by ADR-028 (host core-patch prerequisite; pinned client integration remains); fork-era record

**Context:** Upstream `main` at `89d6a8f6d14286f32f09ec9c8aa8af7b3451d2d6` still has the slash command directly own `CollabHost`, exposes no supported `ctx.collab` extension API, and has `collab-web` write every connected capability to `location.hash`. Its relevant host, UI, wire v3, and collab-web blocks are byte-identical to the prior pin; unrelated interactive-mode plan/token-rate changes must be preserved.

**Decision:** Target that exact v17.0.6 commit, keep the initial controller/publisher integration as a narrow core patch, and build a pinned collab-web source integration with a direct in-memory bootstrap that never writes the capability to a URL.

**Consequences:** The OMP patch remains necessary for automatic startup and lifecycle-safe publication. The gateway cannot consume upstream collab-web unchanged because doing so would violate the no-persistence capability invariant.

---

## ADR-012 — Prove managed readiness and activate immutable runtimes

**Status:** Superseded by ADR-028 (shared publication/readiness token only; immutable runtime activation remains); fork-era record

**Context:** A generic loopback health body does not prove that the configured port belongs to the
newly managed gateway; another local account can pre-bind it. In-place runtime replacement also
makes failed upgrades and cross-version rollback difficult to verify.

**Decision:** Stage each gateway payload in a private content-addressed version directory, verify
its manifest and complete payload digest before activation, and advance an atomic current pointer
only after the exact managed service answers a fresh publisher-token HMAC challenge bound to a
one-time instance nonce in its service definition. Snapshot the prior config before mutation and
restore config, service state, and runtime pointer if install fails. Probe both prior and requested
loopback endpoints before replacement. Runtime manifests record the readiness protocol; accept
prior SemVer runtime directories only after the same containment, manifest, and digest verification,
and use a stable service-manager check with the legacy HMAC only for a verified pre-nonce runtime.
Publisher-token rotation never restores the previous token; a failed restart retains the fresh
token and stops the service.

**Consequences:** Installs and upgrades reject generic, same-token-stale, and authenticated
foreground readiness responses without exposing the publisher token. Verified legacy payloads
remain rollback-compatible. Disk use grows by one immutable payload per staged version until an
explicit future garbage-collection policy is qualified.

---

## ADR-013 — Mutually authenticate local registry peers without transmitting the key

**Status:** Superseded by ADR-028 (publisher-token mutual-authentication protocol); fork-era record

**Context:** A first-frame publisher key authenticates the client to the gateway but not the gateway
to the publisher. On Windows, a same-session process may pre-create the expected named-pipe name
before the gateway starts and receive that key and subsequent capabilities. OS ACLs prevent
cross-user access but do not establish that the process owning the pipe is `omp-gatewayd`.

**Decision:** Replace the raw-key hello with a four-frame, nonce-bound mutual HMAC handshake on every
platform. The publisher sends a fresh client nonce; the gateway sends a fresh server nonce and a
domain-separated server proof; the publisher validates that proof before sending its separately
domain-separated client proof; and the gateway accepts capability-bearing frames only after that
proof validates. Bind both proofs to both nonces, `instanceId`, and PID. Require exact frame keys,
fixed 43-character base64url values, constant-time proof comparison, bounded handshake time/space,
and mutable-buffer scrubbing. Derive the Windows pipe name identically in both components and
require the private token ACL to contain only the current user and SYSTEM.

**Consequences:** The publisher key never crosses IPC, a process that merely squats the pipe
namespace receives only a nonce-bearing hello, stale proofs do not replay, and Windows OMP
publication can fail closed on an unauthenticated server instead of remaining disabled. This is a
clean pre-alpha protocol cutover: old publishers and daemons do not interoperate. Same-user malware
that can read the private token remains outside the v1 threat boundary.

---

## ADR-014 — Recover publication by reconnecting without replacing ambient tool configuration

**Status:** Superseded by ADR-028 (publisher reconnect and token-path override); fork-era record

**Context:** A host suspension can outlive the registry TTL while leaving the local IPC socket open.
The registry then forgets the record, but a heartbeat alone cannot reconstruct capability-bearing
state. Sending a protocol-error frame after authentication also makes the security-hardened
publisher disable itself rather than reconnect. Separately, an isolated trial that repoints
`XDG_CONFIG_HOME` so the publisher can find its token also hides GitHub and other XDG-backed
credentials from OMP child tools.

**Decision:** When an authenticated publisher exceeds its idle deadline or heartbeats a missing
record, close its IPC connection without an error payload. The existing bounded reconnect path
must re-read the token, mutually authenticate, and re-send the current upsert. Permit isolated
launchers to provide an absolute publisher-token path through
`OMP_GATEWAY_PUBLISHER_TOKEN_PATH`, while retaining every ownership, mode, ACL, symlink, length,
and alphabet check and leaving normal installations on the standard per-user token path.

**Consequences:** Gateway and publisher suspension ordering no longer leaves a live OMP session
permanently absent after TTL. Trial OMP processes retain ambient Git, GitHub, and other XDG-backed
tool configuration without sharing the gateway token location. Actual OS sleep, wake, and network
transition still require native-device qualification.

---

## ADR-015 — Publish metadata-only response-required state

**Status:** Accepted

**Context:** A phone user cannot tell which OMP session is blocked on a host-origin response operation. The gateway does not proxy or decrypt collaboration traffic, and a user may open Control only after the operation began.

**Decision:** Add a boolean `inputRequired` field to the existing v1 publisher and browser metadata contracts. OMP retains a bounded serializable UI request before any writable guest exists, publishes `true` while at least one admitted host-origin response operation remains unresolved, and replays the request to later Control guests. Concurrent operations use generation-scoped reference-counted leases; no prompt text, options, answers, request IDs, counts, or transcript content leave OMP through the gateway. The dashboard orders attention cards first. An optional explicit permission action enables foreground-only browser notifications for authoritative false-to-true transitions; notification text contains only a fixed title and the already-approved bounded session title or directory label, and a tap opens or focuses `/`.

**Consequences:** The gateway remains a session directory and capability broker rather than a collaboration proxy. View stays read-only. Same-generation metadata can change without rotating capabilities, but old generations cannot mutate or retain attention state. Browser notification permission is browser-managed; application request state and dedupe state remain volatile. Multiple open dashboard tabs may each notify, killed-browser and background Push API delivery are unsupported, and physical Android lock-screen presentation remains a release qualification gate.

---

## ADR-016 — Detect silent dashboard transport loss with observable SSE heartbeats

**Status:** Accepted

**Context:** On physical Android, Tailscale can keep a virtual interface present while the radio path is unavailable. In that state `navigator.onLine` may remain true and an existing `EventSource` TCP connection may emit no error for more than 30 seconds. The gateway's SSE comment pings kept intermediaries alive but were not observable by dashboard JavaScript, so stale session cards could remain visible.

**Decision:** Emit a metadata-free named `keepalive` SSE event every 5 seconds. The loaded dashboard resets a 12-second liveness deadline on every directory event or keepalive. Missing that deadline clears all displayed session metadata, closes the potentially half-open `EventSource`, and begins authenticated snapshot retries with a 4-second request timeout and bounded 1/2/4-second backoff. While the collaboration client is visible, probe the same-origin generic health endpoint every 5 seconds with a 3-second timeout and listen for browser online, foreground, BFCache, and Network Information changes. A failed-then-successful probe or explicit network transition replaces the potentially stale relay WebSocket without replacing the logical guest.

**Consequences:** Silent dashboard partitions now have a bounded 12-second stale-display window and recover without waiting for a half-open transport to emit another event. Each loaded dashboard receives at most twelve metadata-free keepalives per minute; each visible collaboration client makes at most twelve generic health requests per minute. This local/tailnet availability traffic is accepted to avoid manual Refresh after radio roaming. The additive keepalive remains safe for older v1 clients, and probes carry no session metadata or capability. API responses and navigation remain outside service-worker caches; a cold installed-PWA launch while fully offline is intentionally unavailable, while an already loaded shell fails closed without stale metadata.

---

## ADR-017 — Deliver actionable attention through metadata-only Web Push

**Status:** Accepted; amended 2026-09-25 (no coalescing topic) and 2026-09-30 (taps routed into an open page); the 2026-10-22 home-only scoping is narrowed by [ADR-048](#adr-048--fleet-notifications-through-the-home-gateway-as-coordinator) (fleet notifications through the home gateway)

**Context:** Foreground SSE notifications cannot reach an installed PWA after its page closes. The
phone user needs an actionable alert that reaches the exact live session with one tap, without
placing a collaboration capability or prompt content in a notification, URL, or persistent browser
state. A native Android/FCM wrapper would retain the same server-side delivery work while adding an
APK, signing, Digital Asset Links, distribution, and native lifecycle surface.

**Decision:** Use standard Web Push from the loopback gateway to each browser-provided push endpoint.
Persist one per-install VAPID key pair and at most eight authenticated browser subscriptions in a
user-only state file; this state is separate from the in-memory session registry and never contains
session metadata or collaboration capabilities. Send only strict `attention`/`resolved` envelopes
containing protocol version, `instanceId`, and generation, encrypted by Web Push, with a short TTL,
high urgency, and a per-generation coalescing topic. Visible notifications use a fixed title and no
body. After explicit opt-in, the notification tap is the explicit Control action: open a
metadata-only attention route, synchronously scrub it to `/`, authenticate through the normal
Tailscale path, validate exact generation plus current `inputRequired`/Control availability, and
then use the existing no-store in-memory launch flow. Stale taps fail closed to the directory.

**Consequences:** Closed-page delivery works without public gateway ingress or a custom cloud broker,
but the browser push service observes endpoint and delivery timing and remains an availability
dependency; payload content is encrypted. Browser force-stop, notification settings, power policy,
offline devices, or a sleeping desktop may delay or prevent delivery. Push state now has a narrowly
scoped private persistence exception, while collaboration capabilities and the session registry
remain memory-only. Physical Android background, lock-screen, tap, force-stop, and network-change
qualification is release-blocking. A native FCM wrapper remains a fallback only if this path fails
that qualification.

**Amendment — 2026-09-25:** Messages carry no coalescing topic. FCM treats a Web Push `Topic` as
a collapse key and limits collapsible messages to "a burst of 20 messages per app per device, with
a refill of 1 message every 3 minutes"
([FCM throttling](https://firebase.google.com/docs/cloud-messaging/throttling-and-quotas)). Every
ask sends an attention and a clear, and stops and page-load replays add more, so ordinary use
exceeds that budget. The physical background-Push lane failed twice at the same late step: an
answered ask's clear did not arrive within a minute, so its notification stayed up. A controlled
comparison on the same Pixel isolated the topic. With it, 21 messages arrived within 3.5 seconds
and the next two took 151 and 172 seconds; without it, immediately afterwards and with that budget
spent, all 28 arrived within 3.1 seconds. Dropping the topic also stops exposing a stable
per-session identifier to the push service.

Residual, accepted: a device that was offline receives every unexpired message on reconnect, not
only the newest, so an ask resolved meanwhile can alert briefly before its clear closes it. Push
services do not guarantee order either way, and the request-specific clear still cannot close a
newer ask. Activity-stop messages follow the same rule.

**Amendment — 2026-09-30:** A tap is routed into an open page; the worker never navigates one.
Chromium reports a window client's creation URL, not the route the page later reached through the
history API (ADR-018 amendment), so the worker cannot tell an idle directory from a live `/client/`
collaboration. On a Pixel 10 Pro (Android 17, Chrome 154.0.8037.57) the installed WebAPK reported
`/` while live at `/client/`, and a tap's `navigate()` reloaded that document in the foreground and
in the background: the live client, its in-memory capability, and any unsent composer text were
lost, and an activity-stop tap relaunched a Control session as View.

The worker now focuses the most recently focused same-origin window and posts it the notification's
metadata-only data (version, type, instance ID, and request ID or generation) over a
`MessageChannel`. A page that accepts it takes the routed-load path in place: fresh authenticated
metadata, the exact request or generation, then the ordinary generation-bound no-store launch. A tap
for the collaboration already open, at the authority the tap grants, keeps it, so an activity stop
never downgrades Control and an attention tap relaunches only to gain Control. A stale tap during a
collaboration keeps it open and shows a notice only when no triage prompt is showing. Focus comes
first because Chrome freezes a page about a minute after it is hidden: a hidden WebAPK page answered
at 2 and 17 seconds but not at 62, a Chrome tab received `freeze` 60 seconds after it was hidden, and
bringing the page forward resumes it. With no open window, or none that accepts within three
seconds, the worker opens the route exactly as before.

Residual, accepted: a page loaded before this change never accepts, so its tap waits three seconds
and then opens the route; in the WebAPK that route may still replace the open document. Pages
reload into current code when idle (ADR-018), so this lasts only while an older collaboration stays
open.

**Amendment — 2026-10-22:** Web Push subscriptions, VAPID state, notifications, app badges, and worker tap routes remain strictly scoped to the originating home gateway; remote fleet targets are never pushed or routed through the home service worker ([ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)).

---

## ADR-018 — Activate PWA upgrades automatically without interrupting live collaboration

**Status:** Accepted; amended 2026-09-23 (worker-initiated client navigation removed)

**Context:** An installed Android PWA can keep an already-loaded JavaScript document and leave a newly installed service worker waiting, so a gateway upgrade previously required a manual Refresh or reopen. Reloading while `/client/` is active would destroy the collaboration capability that intentionally exists only in JavaScript memory.

**Decision:** Build every shell with content-hashed assets and a content-derived cache name. The new service worker caches its complete shell, calls `skipWaiting`, removes prior shell caches during activation, and claims clients. If activation observes a prior shell cache, it navigates only an exact same-origin `/` directory client to the no-store `/update/` bootstrap; the newly loaded app synchronously scrubs that route to `/`. Reserve `/client/` synchronously when a View or Control launch begins, and never auto-navigate `/client/`, `/attention/`, query-bearing, or cross-origin clients. An update-aware page also observes controller replacement and performs a bounded fallback reload only when no capability launch or collaboration client is active. A deferred update applies after a failed launch returns to the directory or when the user naturally leaves collaboration.

**Consequences:** Idle installed PWAs adopt a new build without manual action, including the transition from older clients that do not understand the update protocol. Active collaboration remains uninterrupted and adopts the update on its ordinary return to Sessions. The update route carries no metadata or capability, is synchronously removed from history, is never cached, and adds one authenticated shell navigation per upgrade. A browser that cannot install or activate service workers retains ordinary network-navigation behavior but cannot provide zero-touch in-place upgrades.

**Amendment — 2026-09-23:** Chromium reports a window client's creation URL, not the route a
page later reaches through `history.pushState` or `replaceState`: in desktop Chromium,
`Clients.matchAll()` kept reporting `/` for a page at `/client/`. The worker could therefore not
tell an idle directory from a pending launch or a live `/client/` collaboration, and activation
navigated all three to `/update/`. That also matches the recurring first physical View/Control
smoke failure after a gateway upgrade, which later runs never reproduced. Activation now only
retires prior shell caches and claims clients; it never navigates a client, so no synchronous
`/client/` reservation is needed. The page alone performs the bounded fallback reload, and only
while no launch is pending, no routed notification awaits its snapshot, and no collaboration
client is mounted. Every published release since `v0.1.0-prealpha.8` carries that page fallback,
so older update-unaware clients no longer justify worker navigation. The no-store `/update/`
bootstrap and its synchronous scrub remain only for activations by earlier workers.

Residual, accepted: a `skipWaiting` activation replaces the controller of every existing client,
whether or not the worker claims it, so a page still running v0.5.0 or earlier code when the fixed
worker activates applies its own predecessor fallback. That fallback still protects a single
pending launch and a mounted collaboration; it can still reload during two concurrent launches or
while a routed notification awaits its snapshot. Only pages loaded from the fixed release onward
carry the complete guard. Avoiding this would require giving up `skipWaiting`, which this decision
rejects.

---

## ADR-019 — Complete the couch-flow attention contract with bounded presentation metadata

**Status:** Accepted

**Context:** The approved couch-flow handoff requires request-specific triage, per-device notification detail, notification-to-Control routing, and stale-list recovery. ADR-017 deliberately limited attention to one boolean and a bodyless notification, so the partial implementation could not distinguish consecutive requests in one generation, preserve an exact opened request through the shell, or offer the explicitly approved notification detail choices.

**Decision:** Keep the OMP publisher protocol compatible and capability-free. On each accepted `inputRequired: false → true` transition, the gateway creates an opaque, random, in-memory request identifier and receipt timestamp; repeated `true` updates retain them, and clear, removal, or generation replacement destroys them. Browser metadata exposes this bounded attention identity as `ask.requestId` and `ask.since`; an optional server-truncated plain-text preview and option count may be added only when a future publisher contract explicitly supplies them. Until then every surface uses the specified boolean fallback. Push subscriptions persist only endpoint/key material, authenticated identity, and the chosen `private`, `session`, or `preview` detail level. Encrypted push payloads are assembled at send time: `private` is bodyless, `session` may contain bounded session/project labels, and `preview` may add the bounded preview but falls back to `session`. The settings UI warns that non-private text may persist in notification history, screenshots, and wearables.

Push messages use a per-instance notification tag, carry only bounded presentation metadata plus opaque routing identifiers and pending count, and never carry a capability. A tap opens `/collab/:instanceId?request=:requestId`; every request-specific Control POST carries that opaque identity, and the gateway atomically revalidates it with the generation at final capability lookup before releasing Control. Directory transport failures retain the last authenticated metadata in volatile page memory with an explicit stale timestamp; authorization failure still clears it. History state contains only route-safe ordering and scroll data, never session records or capabilities.

**Consequences:** Session labels and optional previews can leave the desktop in encrypted Web Push and become visible/persistent on the selected phone surfaces, but only at the user's per-device detail level. Opaque request IDs and timestamps may appear in list/SSE, push, routes, and history; they are routing metadata, not authorization. Collaboration capabilities remain confined to live process/gateway/client memory. ADR-017's bodyless, generation-tagged envelope and `/attention/` route are superseded; its explicit permission, private push-state, capability isolation, and stale-tap fail-closed requirements remain.


---

### Activity-stop extension — 2026-09-23

**Decision:** Consume the optional `busy` sample added by upstream PR #12844. The registry owns
true-to-false detection on a continuing identity/generation, excluding either waiting sample and
all observation gaps. Its internal event and record-local revision marker prevent stale queued
stops without a new broker or durable activity history. Add strict `activity_stop` to Push v2,
reuse existing privacy levels/topic/tag, and give attention precedence. Stop taps always revalidate
and open View, including on a view-only host; no new Control authority or completion claim.
The complete trigger, coalescing, rollout, and routing rules are in ATTENTION_SPEC.md.

### Activity-stop alerts retired — 2026-12-06

**Decision:** The founder chose Web Push alerts only for input requests. Keep exact-request
`attention` and `clear` in Push v2 and v3. Keep `busy` as directory metadata only. A tap on an old
notice of the retired type only focuses or opens the app, without routing to a session.

**Evidence:** In OMP v19.4.6, the
[registry snapshot](https://github.com/can1357/oh-my-pi/blob/v19.4.6/packages/coding-agent/src/collab/host.ts#L789-L812)
reports streaming as `busy`, so `busy: false` can occur while a run waits for subagents or jobs.
The operator also received notices for turns already watched or deliberately stopped. The notices
had no corresponding clear and stayed visible until dismissed or replaced.

**Known gap:** Plan-ready approvals have no remote alert until upstream OMP mirrors plan review
or reports it as pending input through `inputKind` and the gateway consumes that signal.

**Compatibility:** Already-deployed fleet sources may still send `stop` feed events. The
coordinator must accept and ignore them without dropping the connection; new sources do not emit
them ([Fleet notifications](PROTOCOL.md#fleet-notifications)).

### Label input requests and narrow alerts — 2026-12-18

**Decision:** Amend ADR-017, ADR-019 and ADR-048. Label cards and tray entries **Approval**,
**Question** or **Other dialog** when OMP reports the kind. Keep all requests in **Needs you**,
but alert and count only writable approvals (including plan reviews), questions and requests of
unknown kind. A dialog becoming an approval or question gets a new request ID and receipt time
even if `inputRequired` stays true, so a hold or launch cannot transfer to it. A return to a
dialog keeps the ID and clears the prior notification.

**Evidence:** OMP's [registry contract](https://github.com/can1357/oh-my-pi/blob/v19.8.2/docs/collab.md)
reports the most urgent pending `inputKind` without exposing the prompt. A slash-command picker
does not warrant a phone interruption. OMP now mirrors plan reviews as approvals, closing the
plan-review gap above on hosts that mirror them.

**Compatibility:** Missing or unfamiliar OMP kinds retain the boolean fallback. The source
filters request IDs before sending the fleet feed; older sources may still alert for dialogs.
Neither the feed nor the Push v2 or v3 payload carries the kind.

## ADR-020 — Measure network paths adaptively and acknowledge remote actions

**Status:** Accepted

**Context:** Browser online/type signals do not prove the gateway or encrypted relay path, fixed
five-second polling wastes healthy radio time, deterministic retry bursts synchronize clients, and
WebSocket-open state does not prove the host is still reachable. The shell also removed an Ask as
soon as its response was written to the socket, so a drop before host settlement looked successful.
The installed PWA and existing top/bottom shell already provide the required lifecycle surfaces;
a native wrapper, Workbox runtime cache, or persisted Background Sync queue would add complexity and
could retain capability-bearing action data.

**Decision:** Keep the PWA and its exact no-secret service worker. Treat browser lifecycle and
Network Information events only as triggers. Measure the same-origin gateway with smoothed RTT and
variance, bounded adaptive timeouts, a 15-second healthy cadence, a two-second suspect cadence, two
result hysteresis, and capped full-jitter outage retries. Count authenticated host frames as passive
relay liveness between explicit probes; after ten idle seconds, hosts that advertise the optional
encrypted extension answer sequence-numbered ping frames. Hidden pages cancel idle and pending
relay probes; foreground and network signals request a gateway probe and, only after required
gateway hysteresis reaches healthy, an immediate relay probe. A stale pong or unrelated inbound
frame does not satisfy the current bidirectional probe.
One missed reply degrades the path and triggers an immediate second probe; two
misses replace the socket. Every WebSocket handshake has a ten-second deadline, and subsequent
reconnects use capped full jitter.

Healthy chrome is only an accessible green dot. A disruption first shows `Reconnecting…`; after
three seconds the existing top/bottom shell identifies `Gateway unavailable` or `Relay unavailable`
and shows a meaningful retry countdown. Recovery shows `Connected` for 1.8 seconds. Submitted UI
responses remain visible, disabled, and marked `Sending…` in embedded and standalone modes until
the host sends `ui-request-end`; directory metadata cannot announce `Answered` first. The client
preserves and resends one pending response after a fresh welcome. A writable duplicate or late
response receives a targeted end frame even when the host already settled it, making the
acknowledgement idempotent without changing the v3 wire protocol. Adaptive recovery stops when the
client becomes terminal so the final action, status, and keyboard focus remain stable.

**Consequences:** Healthy operation has no persistent status text and fewer active probes. Gateway,
relay, and terminal Mac/session failures are distinguishable on existing surfaces without trusting
browser hints. Active actions cannot be mistaken for acknowledged actions, and an acknowledgement
lost during reconnect converges without a second user action when OMP includes patch commit 5.
Older hosts remain usable for ordinary live collaboration: their frames provide passive liveness
and they never advertise idle probes. They do not provide the duplicate-response acknowledgement
needed to guarantee pending-action convergence across reconnect. The extension adds only encrypted
timing traffic and no session data, capability, storage, URL, native surface, Workbox dependency,
or Background Sync queue. ADR-016's fixed collaboration-client probe cadence and reconnect
mechanics are superseded by this decision; its SSE heartbeat contract remains.

---

## ADR-021 — Treat the registry rendezvous path as failure-prone and make readiness prove it

**Status:** Superseded by ADR-028 (gateway publisher-socket watchdog); fork-era record

**Context:** A production daemon ran continuously for a week yet published no sessions. It had not
crashed: macOS reaps entries under the per-user `TMPDIR` after roughly three idle days, and it had
deleted `omp-session-gateway-<uid>/registry.sock` together with its parent directory. Bun kept the
listening socket alive on the now-unlinked inode, so `lsof` still showed the bound path while
`stat` returned `ENOENT`. Publishers resolve that path by name, so every OMP `upsert` attempt failed
with `ENOENT`. ADR-required behavior — a missing gateway never breaks OMP — then converted a total
outage into silence: bounded retry, no UI noise, and nothing in the daemon log. `GET /api/v1/health`
returned `{"status":"ready"}` throughout because it only proved that the HTTP listener answered, so
`omp-gateway status`, `doctor`, and the install readiness probe all agreed the daemon was healthy.
The runtime directory cannot simply move: OMP's publisher independently computes the same darwin
`TMPDIR` path, so changing one side alone breaks the rendezvous until a patched OMP ships.

**Decision:** Treat the filesystem rendezvous point as failure-prone rather than assuming the OS
preserves it. The IPC server records the device and inode it bound, and `verifyEndpoint()`
re-`lstat`s that path on a bounded 15-second cadence. A missing path means our own rendezvous point
vanished, so the daemon stops the orphaned listener, recreates the `0700` runtime directory, re-binds,
re-applies `0600`, and re-asserts private permissions. A path that exists but resolves to a different
inode means another process owns it; the daemon reports an unhealthy endpoint and never clobbers it,
because two daemons fighting over one socket is worse than one daemon reporting degraded. Readiness
becomes state-faithful: `/api/v1/health` returns `degraded` whenever the endpoint is unreachable,
keeping the HMAC challenge shape unchanged and still exposing no paths, counts, or publisher detail.
`gatewayReady` already requires `status === "ready"`, so an unreachable endpoint now fails readiness
instead of passing it.

Moving the darwin runtime directory out of the reapable `TMPDIR` to
`~/.local/state/omp-session-gateway/run/` remains the preferred way to remove the trigger, but it is
a rendezvous-contract change that must ship in lockstep with a regenerated OMP publisher patch. It is
deferred to that coordinated release; the watchdog is not a reason to skip it.

**Consequences:** A reaped socket now self-heals within one watchdog interval instead of causing a
silent multi-day outage, and the same control covers any other cause of socket loss. Detection costs
one `lstat` per interval. Sessions published before a reap survive the re-bind because live publisher
connections are not closed. The `degraded` status is a new observable value for health consumers, so
monitoring that only checked HTTP reachability now distinguishes a serving daemon from a usable one.
Until the lockstep path migration lands, the reap still happens; the daemon merely repairs it.

---

## ADR-022 — Refresh the OMP pin to v17.3.8 and keep npm `marked` in the vendored client

**Status:** Accepted

**Context:** The repository pinned `v17.0.6` / `89d6a8f6d14286f32f09ec9c8aa8af7b3451d2d6` from
2026-07-21, but the maintained downstream integration and the author's activated runtime had moved
to `v17.3.8` / `858f7dd91fff9b84cf8a2c6a6bb85aa0e6d03a55`. The shipped mbox no longer applied
there: `interactive-mode.ts`, `agent-session.ts`, `session-manager.ts`, and `builtin-registry.ts`
all conflicted. Separately, upstream `collab-web` replaced its npm `marked` dependency with
`@oh-my-pi/pi-utils/marked`, which drags `@oh-my-pi/pi-natives` and its per-platform binaries into
the bundled runtime dependency closure.

**Decision:** Refresh the pin to `v17.3.8`. Take the maintained series verbatim from the reviewed
handoff artifact `gateway-collaboration-v17.3.8.mbox` (sha256 `f63f74c9…`, four commits in
authoritative order `0006 → 0002 → 0003 → 0004`) and append a fifth commit. Take upstream's `collab-web` source wholesale
except for one line: keep `import { Marked } from "marked"`. Restore the health-probe and
response-acknowledgement commit, which the maintained series had dropped.

**Consequences:** The gateway ships a pure-JavaScript runtime closure instead of multi-platform
native addons for a markdown renderer, at the cost of a twelfth documented local patch that must be
re-applied on every refresh. The `Marked` API is identical across both import sources, so the
divergence is one import line. Because only source-level evidence was regenerated, every native,
Tailscale, relay, Android, browser, and signed-artifact row reverts to **NOT RUN** for this pin;
the previous pin's platform evidence does not transfer. Had the dropped health-probe commit not
been restored, the client's relay probes would have gone permanently inert rather than failing
loudly, because `#relayProbeSupported` only becomes true when the host sends a seed pong.

---

## ADR-023 — Move the unreleased OMP target to v17.4.1 without widening alpha support

**Status:** Accepted

**Context:** OMP released `v17.4.1` at
`9350b7990d26ebf69a604edc82d8558ef04adf30`. The maintained downstream
`gateway-collaboration` series already uses that exact base. Relative to the alpha's v17.3.8 pin,
upstream changed neither collab-web source nor wire-protocol source; collab-web only changed package
authorship metadata, while coding-agent integration points changed enough that the new
slash-command fixture needed to model `resumePublication()`. The published alphas remain qualified
only for v17.3.8.

**Decision:** Target v17.4.1 on the default branch for the next candidate. Regenerate the shipped
six-commit mbox from the maintained v17.4.1 commits `0006 → 0002 → 0003 → 0004 → 0007`, restoring
the separately carried health-probe commit before `0007`. Update `@oh-my-pi/pi-wire`, upstream
locks, licenses, notices, release metadata, doctor expectations, and hosted patch-application lanes
to the same immutable commit. Keep npm `marked` and the existing in-memory client integration;
there is no upstream client-source change to re-vendor.

**Consequences:** Source application and test results can establish that the patch is correctly
rebased, but v17.3.8 platform evidence does not transfer. Until a signed candidate repeats the
applicable host, relay, and physical-client lanes, v17.4.1 is an unreleased development target and
must not be advertised as supported. The published alpha matrix remains immutable.

**Qualification update (2026-08-21):** Signed candidate `v0.1.0-prealpha.20` repeated the
applicable Debian, macOS, physical-Pixel, patched-OMP, and relay lanes at this exact pin. The
condition above is therefore satisfied for the bounded beta matrix only; alpha support remains
immutable at v17.3.8 and no loose OMP compatibility range is inferred.

---

## ADR-024 — Use the exact OMP patch as the beta prerequisite and defer paired packaging

**Status:** Superseded by ADR-028 (patched-activation-route prerequisite); fork-era record

**Context:** Stock OMP v17.4.1 still does not provide the automatic collaboration controller and
authenticated registry publication required by the product. Removing the patch would restore
manual `/collab` commands and link transfer, eliminate zero-touch discovery, and drop the
generation-ordered revoke/publish guarantees. A persistent Windows source lane proved the patch can
produce and run a working binary, but building, signing, installing, updating, rolling back, and
qualifying paired OMP artifacts is a separate distribution project.

**Decision:** Accept the exact, tested v17.4.1 patch in `patches/oh-my-pi` as the supported beta
prerequisite. Upstreaming discussion #6460 and a paired OMP package are not beta gates. The route
must remain command-complete and versioned: exact checkout and tree assertions, upstream-supported
source build, a separate `omp-gateway-patched` activation path, explicit config verification, and
symlink-based rollback. Do not imply stock-OMP compatibility. Windows remains unadvertised for
independent signed-platform reasons, not because paired packaging is absent.

**Consequences:** Beta can ship without waiting on an upstream maintainer or expanding into a
second installer. Installation is more manual than the final product goal, and every participating
OMP process must be launched from the verified patched binary. A future upstream seam or paired
installer can replace this prerequisite, but neither blocks the bounded beta support matrix.

**Qualification update (2026-08-21):** The exact route now passes on both advertised architectures.
macOS candidate qualification and Debian [run `32537603211`](https://github.com/alphastorm/omp-session-gateway/actions/runs/32537603211)
each reproduced the source/tree, used the matching official native addon, built the binary,
auto-published View/Control, validated no-store launches, and revoked on process close. Isolated
exact alpha/beta builds also passed symlink/version/config reversal. This proves the documented
manual primitive; it does not create a coupled gateway/OMP updater or weaken the paired-packaging
deferral.

**Engineering baseline update (2026-09-08):** Accept exact upstream v18.1.14
(`daf07999c2fee9b22edc7bf8fea1fb6272e0df5e`) plus the refreshed standalone gateway patch for
the current 0.3.0 source. Reuse the maintained downstream collaboration series and preserve the
gateway-only encrypted health/acknowledgement seam. The versioned build, in-memory client
bootstrap, manual rollback, stock-OMP exclusion, and paired-packaging deferral remain unchanged.
This supersedes the source baseline only: published v0.2.1 qualification stays bound to v17.4.1;
v18.1.14 needs its own exact evidence before a stable claim.

## ADR-025 — Publish stable 0.1 against a narrow matrix and bound browser-process failure

**Status:** Accepted; its support scope is amended by ADR-030

**Context:** GitHub excludes every prerelease from its Latest release surface. The qualified beta
already proves the gateway's core security, host, lifecycle, View/Control, and physical-Android
paths for two exact hosts and one exact client, but the release workflow intentionally rejects a
bare tag. Issue #65 separately proves a failure below the PWA: Android retained a healthy default
route while Chrome failed both the gateway and unrelated public traffic, stopped answering on its
DevTools socket, and recovered only after its process was force-stopped. A newly landed Chromium
NetworkChangeNotifier self-heal is relevant but not yet proven to resolve that failure.

**Decision:** Add one fail-closed stable channel selected only by the exact bare v0.1.0 tag. The
stable claim remains limited to the Debian, macOS, physical Pixel, TUN-mode Tailscale Serve, and
exact patched-OMP combinations recorded at the tag's source commit. Every pre-alpha, alpha, beta,
provenance, unknown, and cross-version tag stays a prerelease or fails before artifact creation.
Publish the bare tag as GitHub Latest only after a signed candidate repeats the applicable matrix.
The stable workflow must also refuse the bare tag until the exact signed tag's tree contains a fully
passed STABLE_RELEASE.lock.json candidate matrix and runtime-byte comparison. It must require a
GitHub-verified signed annotated tag, assert checked-out HEAD equals the event SHA, bind the
candidate tag/source/archive digest, and revalidate tag targets before provenance, draft creation,
and public promotion.
The non-prerelease and Latest flags must be rehearsed against GitHub in a private repository before
the real tag; syntax-only or mock evidence is insufficient for that external state transition.
The hardened workflow moves to signed-release.yml. The superseded release.yml workflow must be
disabled in GitHub before another tag is created; otherwise an old commit can select its historical
workflow definition and bypass controls that did not exist there.
**Control-plane update (2026-08-22):** historical workflow ID 316404456 for release.yml reports
state deleted; hardened signed-release.yml is active on main as workflow ID 339848215.
Draft and published release state must be read back through the GitHub API, including six uploaded
asset digests compared with the exact local signed files and Latest status. Observation receives
bounded 0/2/4/8-second retries. A persistently failed draft or post-publication observation attempts
release deletion; public attestation/Rekor evidence may remain as failed-attempt provenance.

Treat #65 as a documented browser-process environment limitation, not as a passing PWA reconnect
case and not as a reason to add another transport workaround. After 45 uninterrupted seconds of
failure while visibly foregrounded, the PWA must offer a clean retry and an in-shell
force-stop/reopen help panel; it must reset that clock while offline or hidden, remove guidance on
recovery, and make no third-party connectivity probe.
The physical-device driver must validate package, activity, and socket selectors before ADB,
require an explicit socket for alternate packages, and reject evidence when the CDP product version
does not match the selected Android package version. Canary evidence may narrow or retire the
limitation later; v0.1.0 does not claim the upstream fix is proven.

ADR-024's exact patched-OMP prerequisite and paired-packaging deferral extend to this narrow 0.1
release. Windows, background Push qualification, Portal Tunnel, userspace-networking Tailscale,
and self-hosted/proxied relays remain outside the stable core support claim.

**Consequences:** stable means supported inside one exact, evidence-backed matrix; it does not
mean universal platform support or that page JavaScript can repair a failed browser process. The
project can publish an honest GitHub Latest release without waiting for a speculative Chromium
backport, while every correction still requires a new immutable tag. Operators retain a manual
patched-OMP prerequisite until upstreaming or paired packaging is separately accepted.

## ADR-026 — Keep couch triage device-local without inventing session lifecycle

**Status:** Accepted

**Context:** The directory can identify one current input request, but its metadata has no
completed/activity signal and the PWA has no OMP-side command path that can gracefully exit or
deregister a process. A couch workflow still needs to defer a request that requires the desk and
hide an ordinary row that is not useful on one device. Calling that second action Close would claim
an effect the PWA cannot perform.

**Decision:** Implement both choices only in the PWA. **Hold for desk** records the exact
`(instanceId, requestId, heldAt)` ask and removes it from this device's couch rotation while the
gateway's authoritative attention state, pending count, and badge remain unchanged. **Dismiss
here** records `(instanceId, generation, dismissedAt)` only for a non-attention row, immediately
hides it on this device, offers five-second Undo plus persistent Show all, and performs no network
mutation. An authoritative ask change clears its exact hold; removal, generation replacement, or
later attention clears a dismissal. Transport failures clear neither. Both record sets are bounded
and may contain no labels, paths, models, prompts, transcripts, or collaboration capabilities. An
active-shell Hold is committed only after the next launch succeeds; a failed advance keeps the
current ask queued and the capability-bearing shell mounted. Live/working totals continue to count
rows hidden by dismissal.

Do not change the gateway/IPC protocol or OMP patch for these presentation choices. Do not call a
non-attention row Completed, and do not label local dismissal Close or Exit. A real graceful remote
close requires a separately threat-modeled OMP command path and protocol decision.

**Consequences:** A held ask still needs input and remains visible to other devices. A dismissed
session keeps running and consuming its ordinary resources until OMP itself stops; only this
device's row is hidden. Exact ask/generation scoping makes later work visible automatically, and
the permanent restore surface prevents local state from becoming irrecoverable.

**Amendment — 2026-10-22:** Device-local Hold and Hide records are source-qualified with `sourceId` and `sourceOrigin` in `omp.sessions.held-asks.v2` and `omp.sessions.dismissed.v2` while keeping the same non-secret bounds ([ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)).

## ADR-027 — Ship the couch-flow visual system with a Settings sheet and a precached client

**Status:** Accepted; its visual system is superseded by [ADR-049](#adr-049--signal-a-monochrome-system-in-which-color-is-state)

**Context:** The first couch-flow directory carried a labeled "Dismiss here" button on every
working row, rendered ask previews in uppercase mono, kept notification controls as a bottom-of-
page block, showed an "All clear · 0 working" summary for an empty directory, and promised "You'll
get pinged" regardless of alert state. Launching View/Control fetched the ~600 KB pinned
collaboration-client module over the tailnet at tap time because the service worker precached only
the app shell.

**Decision:** Keep every couch-triage semantic from ADR-026 and restyle its presentation: the
dismiss action becomes a hairline-divided compact per-row control with the explicit "Dismiss …
on this device" accessible label; ask previews render as sentence-case body text with the option
count; held rows requeue with a labeled control; list re-renders animate nothing. Move
device-scoped preferences — the seven-state background-alert toggle, notification detail options,
and build identity — into one Settings bottom sheet behind a persistent masthead control, with the
toggle disabling in place instead of reopening the sheet. Show the `collab.autoStart` empty state
when zero sessions are live, and state the ping promise only while alerts are enabled, otherwise
offering a Settings chip. Treat the pinned collaboration-client module and stylesheet as part of
the content-hashed application shell: the service worker precaches them, the document preloads
them, and an idle directory warms the module import while capabilities remain fetched only on tap.

**Consequences:** Session titles get the full row width and rare actions stop dominating the
resting screen. Notification behavior keeps its exact seven labels and explicit-gesture permission
flow with one added tap of indirection through Settings. The shell cache grows by the client
bundle, keeping launches independent of tailnet round-trips for static bytes; the update flow is
unchanged because the cache name derives from the full asset list. The alerts promise is now
truthful per device state, and media, e2e, and unit fixtures encode the new presentation.

---

## ADR-028 — Consume mainline OMP discovery and resolve capabilities only at launch

**Status:** Accepted; the Bun prerequisite is amended by ADR-046

**Date:** 2026-09-14

**Context:** [PR #11908](https://github.com/can1357/oh-my-pi/pull/11908), merge `4999b98bd5`, ships in [OMP v18.1.20](https://github.com/can1357/oh-my-pi/releases/tag/v18.1.20). Mainline OMP now owns the
collaboration controller and local registry. Maintaining a second OMP transport, activation route,
and shared credential is no longer necessary. Fork-era gateway artifacts retain their original
compatibility and qualification evidence.

**Decision:** Require stock OMP `>= 18.1.20` and only `collab.autoStart`. Remove the downstream
OMP patch set and gateway publisher listener. Read OMP’s private discovery directory, query
metadata snapshots on a bounded poll interval, and resolve the exact generation and access with
a per-host `link` request only after an explicit authorized launch. Never write, rename, or
unlink OMP’s discovery files or sockets. Only `ENOENT`/`ECONNREFUSED` proves a queried host dead;
transient errors retain metadata until TTL expiry. Never store or cache capabilities in the gateway.

**Additive extension, 2026-09-23:** Accept the optional boolean `busy` introduced by upstream
PR #12844 (`1eb2f51bb4d1a4324e46cdfad5c259be9b8ccee9`) under unchanged registry v1. Omitted/null
means unknown, not idle. Keep other snapshot keys strict and retain the 18.1.20 baseline and
existing client/native pins. The compatibility fix does not itself implement stop notifications.

**Additive evolution, 2026-09-24:** Supersedes "keep other snapshot keys strict" above. Upstream
adds registry v1 fields without a version bump, because a bump would hide every host from
differently versioned listers; rejecting unknown keys therefore hides every session on each
addition, as #219 did. Require and validate the discovery, snapshot, `model`, and reply fields the
gateway reads, ignore other keys, and build every result from named fields only, so nothing
unknown reaches browser metadata. Keep the exact version gate, and refuse a snapshot that names ask
content (`prompt`, `question`, `options`, `prefill`, `answer`, `requestId`, `count`).

Upstream prunes a killed host's discovery file only while listing, and the gateway never deletes
one. After revisiting admitted publications, examine at most 4,096 names per round and read
unknown publications newest first, so leftovers and other residue ahead of a new session in
directory order cannot displace it. Remember each publication whose endpoint proved dead by file
identity, bounded at ten per admission slot, and skip its unchanged file without a read or query.
A replaced file is read again; a pruned one is forgotten.

Rename the local managed-readiness credential to `readiness-token` and the rotation command to
`rotate-readiness-token`; it is not an OMP credential. Installation removes the legacy fork-era
`publisher-token`. Add `omp.discoveryDir` and `omp.queryTimeoutMs`; retain
`registry.heartbeatSeconds` as the poll interval. Keep browser HTTP/SSE shapes, with the added
`409 mode_unavailable` refusal when OMP no longer shares the requested role.

This supersedes **ADR-024** (patched activation route), **ADR-013** (publisher-token mutual
authentication), and the shared-token portion of **ADR-012**. It also supersedes the transport or
host-patch portions of **ADR-002**, **ADR-003**, **ADR-011**, **ADR-014**, and **ADR-021**, and
narrows **ADR-006** from a memory-only secret store to no gateway capability storage at all.
Unchanged client, browser, identity, and immutable-runtime decisions remain in force. Historical
OMP pins and support decisions in ADR-022, ADR-023, and ADR-025 continue to describe only their
named fork-era releases.

**Consequences:** Operators install mainline OMP, enable `collab.autoStart` once, and start plain
`omp`; no second OMP binary, gateway-specific OMP plugin, or gateway publication credential is
provisioned. The gateway remains a separate installation with Bun 1.4.0 and TUN-mode Tailscale Serve. Gateway restart repopulates metadata by polling without an
OMP reconnect. Discovery visibility is bounded by polling rather than push timing. The exact
engineering pin is `v18.1.20` / `1bd60c6fbd0e800a75fd09b1e4804af5a5e6d63b`; the minimum
host version is not a claim that every future version is qualified. Fork-era OMP processes must
restart under mainline at cutover. Older gateway configuration/credentials must be handled through
the matching historical release during rollback, not a transport shim. Mainline core qualification
and explicit stopped-predecessor recovery passed for the exact signed candidate and matrix in
the [release ledger](RELEASE_STATUS.md). Windows, background Web Push, specialized attention, and
branch/resume remain unqualified. The approved fresh 30-minute relay check passed; eight-hour
endurance is **not rerun or claimed**, with prolonged-operation risk accepted. No old test count,
signed receipt, native result, or relay endurance result is transferred.

**Amendment — 2026-10-22:** Each gateway continues to read only its local OMP discovery directory and resolve capabilities only at launch; multi-host directory access is browser-direct ([ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)) and Tern-hosted OMP uses this native discovery path unchanged ([ADR-038](#adr-038--tern-is-an-execution-environment-not-an-integration)).

**Engineering baseline update (2026-09-24):** Accept exact mainline v18.3.0
(`62bc57be1b03ef0802a33cf7f5f530e534527531`, tree `b36226cce6a225a4c0d2c2162da223d61d7123da`) as the
engineering pin and refresh the embedded client to its `collab-web`. Registry v1, the collaboration
protocol, and relay framing are unchanged apart from the optional `busy` field; the minimum host
stays `18.1.20`, and the client keeps the hub-family renderers that older supported hosts still
emit. This supersedes the source baseline only: published v0.5.2 qualification stays bound to
v18.1.20, and v18.3.0 needs its own exact signed-candidate evidence before a stable claim.

**Engineering baseline update (2026-09-29):** Accept published mainline v18.4.2
(`4620bb8338e0ecace7ea237da9d5088d16068617`, tree `71855eece785c0655d99d7700b52ef5f77c0e185`) as the
engineering pin and refresh the embedded client and npm wire pin together. Registry v1 and the
wire source are unchanged; the minimum host remains `18.1.20`. Adopt upstream's buffered snapshot
publication, completion-by-count, finished-stream clearing, redesigned client surfaces, and
coarse-pointer text sizing. Keep gateway embedding, bounded recovery, capability isolation,
photo/Ask controls, and explicit transcript expansion; exclude OMP artwork. The Darwin arm64 and
Windows x64 baseline native hashes identify official npm artifacts, not qualification results.
Published v0.6.3 qualification stays bound to v18.3.0. This source update requires fresh exact
signed-candidate qualification before any stable claim; unpublished v18.4.3 is not the baseline.

**Embedded-client engineering update (2026-10-24):** Refresh only the embedded collab-web source
and npm wire pin to v18.12.6 (`45c35e40c46166dc726ccc52f5d27f40f2449f99`). The host baseline
remains v18.12.5 and minimum host remains 18.1.20. Adopt render coalescing/streaming-tail parsing
(#14728), linear-time Markdown/math lexing (#13961/#14667), idle agent-drawer polling shutdown,
and the eval renderer's printed table/JSON/Markdown views. Amend ADR-022's npm-parser choice: upstream's
`startFrom` and source-context hooks require its fork, so vendor the six exact pure TypeScript
pi-utils parser/list/math sources, retaining original Marked/Markdown and fork licences, rather
than installing pi-utils or pi-natives. Retire upstream-provided MathML and npm-parser delimiter
adapters with regression tests; carry every remaining gateway behavior. Adapt URL sanitization
to the fork's literal href entities and source-tab expansion before the browser-URL allowlist.
Keep explicit 150/300 Show earlier windowing and a monotonic live-transition epoch across
coalesced renders. Use the gateway's PUA-only symbol face as a text-stack fallback without
client font loading. This is a source integration, not signed-artifact or device qualification;
published history is unchanged and rollback to v0.8.0 restores the older v18.4.2 client.

**Engineering baseline update (2026-10-01):** Accept published mainline v18.4.8
(`717f97f4d22b3d65c4a4eef6a744255d46f4d1a6`, tree `3f8ecdad21e55c5f47785ccfbd4f8c0528186976`) as the
engineering pin. `packages/coding-agent/src/collab` and `packages/collab-web` are byte-identical to
v18.4.2, so registry v1, host queries, the collaboration protocol, and relay framing are unchanged,
and the minimum host remains `18.1.20`. The embedded client keeps its v18.4.2 source and npm wire
pin: a client refresh would change only provenance labels, and pi-wire 18.4.8 adds only the Tern
Surface Protocol module and optional `AgentProgress` fields, which `collab-web` does not read.
Upstream reports that 18.4.3 through 18.4.7 crash at startup on Apple silicon macOS earlier than 27,
which includes the macOS 26.6.1 qualification host, so none of them is a baseline. The Darwin arm64
and Windows x64 baseline native hashes identify official npm artifacts, not qualification results.
Published v0.7.1 qualification stays bound to v18.4.2; this source update requires fresh exact
signed-candidate qualification before any stable claim.

---

**Engineering baseline update (2026-10-02):** Accept published mainline v18.4.12
(`7318a70cf4ed04133366884d2723f72d9d490a15`, tree `d804bc6bff03bb96057dd46f3bf6ae0479e7c649`)
as the host engineering pin, with registry v1 and minimum host `18.1.20` unchanged. Relative
to v18.4.8, collaboration changes are confined to CLI guest extension lifecycle mirroring;
host/controller/registry/relay sources and the wire index are unchanged. The embedded client
retains its v18.4.2 provenance and wire pin; upstream's transcript math performance changes are
not part of this host-only update. Official npm native tarballs supply both platform hashes,
verified against registry sha512 integrity and sha1 shasums.

[Canary run 37040958377](https://github.com/alphastorm/omp-session-gateway/actions/runs/37040958377)
passed all ten Linux and all seven supported Windows stages; the three Windows keystroke stages
are intentional skips. This does not establish signed-artifact or macOS qualification. Published
v0.7.2 remains qualified on v18.4.8. The green run does not resolve the transient auto-start risk
tracked in #343; upstream retry fix can1357/oh-my-pi#14112 remains open at this observation.

---

**Engineering baseline update (2026-10-03):** Accept published mainline v18.5.1
(`d0cc52397dc2a68d39cba49b0009b9e50ffd643e`, tree `f80f979c55f14c2e097b1d83e2f37ade2fa44ce4`)
as the host engineering pin, with registry v1 and minimum host `18.1.20` unchanged. v18.5.1 is the
first release carrying upstream retry fix
[can1357/oh-my-pi#14112](https://github.com/can1357/oh-my-pi/pull/14112), merge
`b1e84317b74f5171137fecec4e1c578128f3aa72`; v18.5.0 predates it. An automatic start whose relay is
unreachable or times out now retries on the existing relaunch backoff instead of leaving the
session unpublished until `/collab`, a session switch, or a restart (#343), and the recovered room
still publishes generation 1. Relative to v18.4.12 it is the only change to the collab host and
controller; `guest.ts` gives a CLI guest's replica its own session-ownership lease. The registry,
collab settings, wire index, and `collab-web` are unchanged, so the embedded client keeps its
v18.4.2 provenance and wire pin. The minimum host stays `18.1.20`: older hosts still satisfy the
discovery/query contract and only lack the retry.

[Canary run 37140425389](https://github.com/alphastorm/omp-session-gateway/actions/runs/37140425389)
passed all ten Linux and all seven supported Windows stages; the three Windows keystroke stages
are intentional skips. A throwaway macOS tracer under Bun 1.4.2 refused each host's first relay
connection and started a local relay only after the host showed `Collab auto-start failed`: stock
18.5.1 published generation 1 with Control access 1,007 ms later, and stock 18.5.0 never published
in the following 60 seconds. This is tested evidence, not signed-artifact or macOS qualification;
published v0.7.3 remains qualified on v18.4.12. `scripts/upstream-pins.ts` now derives the lock and
Windows pins; run against v18.4.12, it reproduced every pin #351 measured by hand.

---

**Engineering baseline update (2026-10-08):** Accept published mainline v18.8.3
(`3e3c488a58d294e3a10051da588628e2cfb9d35c`, tree `307c09c826aff7f0818c7aa19722c504646a49fd`)
as the host engineering pin (#368), with registry v1 and minimum host `18.1.20` unchanged.
`scripts/upstream-pins.ts` derived every pin. Relative to v18.5.1, `registry.ts`,
`collab/settings.ts`, `docs/collab.md`, the collaboration slash commands, and
`packages/wire/src/index.ts` are unchanged, so discovery files and their socket paths, registry
v1, and `collab.autoStart` behavior are unchanged.
[can1357/oh-my-pi#14714](https://github.com/can1357/oh-my-pi/pull/14714), merge
`418bc4aa7f67cb58deb3d143153656fa23b0e7ba`, mirrors event, entry, bus, state, and agents frames
only while a guest is joined and serializes each replicated payload once; the frame fields, the
packed relay envelope, the welcome snapshot, and registry publication are unchanged, so the relay
protocol is unchanged. [#14715](https://github.com/can1357/oh-my-pi/pull/14715) and
`f085ca82927e1c3a35b13b7b5e6a928abbfa568b` touch only the CLI guest.
[#14728](https://github.com/can1357/oh-my-pi/pull/14728) and
[#14667](https://github.com/can1357/oh-my-pi/pull/14667) change `collab-web` rendering, which the
embedded client does not import; it keeps its v18.4.2 provenance and wire pin, and
`@oh-my-pi/collab-web` stays 16.3.6. `@oh-my-pi/pi-wire` 18.8.3 changes only `tsp.ts`. From 18.8.1
(`355b5d9685529d337875d7d387ef53b1f32e7a72`), a generated session title is written in the card form
`<icon> <CODE>: <title>`, so `sessionName` may begin with an emoji or Nerd Fonts glyph; the field
remains a string inside the gateway's 256-code-point label bound and needs no gateway change.

This is source review only: no canary, candidate, or qualification is claimed for v18.8.3, and
published v0.7.4 remains qualified on v18.5.1.

---

**Engineering baseline update (2026-10-10):** Accept published mainline v18.8.9
(`fa5ff4a3a977a28b93d025f4cf50f046e019f18c`, tree `3017032181e2f9a11ee8269dabb963dc5acb4703`)
as the host engineering pin (#390), with registry v1 and minimum host `18.1.20` unchanged.
`scripts/upstream-pins.ts` derived every pin. Relative to v18.8.3, `packages/coding-agent/src/collab`
(including `host.ts`, `registry.ts`, and `settings.ts`), `docs/collab.md`, `packages/collab-web`,
and `packages/wire/src/index.ts` are byte-identical, so discovery files and their socket paths,
registry v1, the relay protocol, and `collab.autoStart` behavior are unchanged. Merges
`bf1b71aba7661ba6f6b557b7a223c714fd21ed6c` and `c25d7aba89736e04456c301d543e0202343faafa` name
collab files in their first-parent diffs but leave them as at v18.8.3.
[can1357/oh-my-pi#13620](https://github.com/can1357/oh-my-pi/pull/13620)
(`be4acc5f44a1f3bbbe9446a9ac09c0172b59470b` through `c1d5701415544b7035f8e9c5f146bd324341e79d`)
adds `ctx.ui.openTerminal()` and `/fork pane|window|tab` in `docs/extensions.md`,
`modes/types.ts`, `extension-ui-controller.ts`, and `builtin-registry.ts`;
[#15077](https://github.com/can1357/oh-my-pi/pull/15077)
(`2616e32bed53579fb1dc36def292462b5e00fd12`) adds `/dump anon` to the collaboration slash
commands; [#15058](https://github.com/can1357/oh-my-pi/pull/15058)
(`61ad7d2b7486e4094830a55b209b3b57114a4b25`) and
[#14908](https://github.com/can1357/oh-my-pi/pull/14908)
(`428c97f28e9ff31ccfbb185e9472c5781dd81913`) change only TUI selector and `/wt` handler types;
`bd0a8f72caff30d4807edce275be8479db849774` documents queued asides; and
`6c99a355d64fe43e027b047ce97859a566afd760` plus the version bumps touch only `package.json`. The
gateway reads and sends none of these. `@oh-my-pi/pi-wire` 18.8.9 changes only `tsp.ts`, and
`@oh-my-pi/collab-web` stays 16.3.6; the embedded client keeps its v18.4.2 provenance and wire pin.

This is source review only: no canary, candidate, or qualification is claimed for v18.8.9, and
published v0.7.5 remains qualified on v18.8.3.

---

**Engineering baseline update (2026-10-12):** Accept published mainline v18.10.2
(`c8913466dd7bf92040de911f8e00e30b8f4e48a2`, tree `bbe0b2fa461fc34bf45cb544432a24e767f155ec`)
as the host engineering pin (#398), with registry v1 and minimum host `18.1.20` unchanged.
`scripts/upstream-pins.ts` derived every pin. Relative to v18.8.9, `host.ts`, `settings.ts`,
`docs/collab.md`, `packages/collab-web`, and `packages/wire/src/index.ts` are byte-identical, so
the discovery file format, registry v1, the relay protocol, and `collab.autoStart` behavior are
unchanged. `a608a9ca07c9443634e80d877d61c602099dab91` moves `registry.ts` onto the pi-natives
`IpcServer`/`IpcConnection` transport: each query is still one newline-terminated JSON request
and one newline-terminated JSON response, the socket stays `<dir>/<entryId>.sock` at mode 0600
beside a new `<entryId>.sock.bind.lock`, an overlong path moves from `/tmp/omp-collab-<hash>` to
the owner-only `/tmp/omp-<euid>`, Windows pipes become `\\.\pipe\omp-<entryId>-<hash>`, and the
host refuses peers running as another user. The gateway reads the endpoint verbatim, reads only
`.json` names, already requires an owner-private directory and a 0600 socket, and queries as the
publishing user, so it reads and sends the same bytes.
[can1357/oh-my-pi#14387](https://github.com/can1357/oh-my-pi/pull/14387)
(merge `ae88edd36cb31a5004fd8e3f70ede57dbf33812d`) adds host relay WebSocket pings and a
silent-socket reconnect without a new relay message;
[#15260](https://github.com/can1357/oh-my-pi/pull/15260)
(merge `d8e57c951927fbb01326f9e5330a1185e5f49520`) adds `ctx.annotations` and `supportsEditor`
in `docs/extensions.md` and `extension-ui-controller.ts`;
[#11798](https://github.com/can1357/oh-my-pi/pull/11798)
(merge `80cf9110c9b0c0847d598abe32de8caa3ac2c671`) documents command-backed extension providers;
`25d28798d9db70b72e33c37178c20cacfb601851` removes two TUI composer methods from `modes/types.ts`;
and the version bumps touch only `package.json`. The gateway reads and sends none of these.
`@oh-my-pi/pi-wire` 18.10.2 changes only `tsp.ts`, and `@oh-my-pi/collab-web` stays 16.3.6; the
embedded client keeps its v18.4.2 provenance and wire pin.

This is source review only: no canary, candidate, or qualification is claimed for v18.10.2, and
published v0.7.6 remains qualified on v18.8.9.

---

**Engineering baseline update (2026-12-29):** Pin stock OMP and the embedded client
to `v19.9.0` (`b07ddb6ca52430f54152e66b4212a3b8d524171b`, tree
`92c66eaefb308c033d30d37a0345ea7773c78352`). Collab-web remains `16.3.6`;
pi-wire is `19.9.0`. The registry and `collab.autoStart` are unchanged from
`v19.8.2`, `COLLAB_PROTO` stays at 3, and the host floor stays at `18.1.20`.
The host's optional model preset state stays inside the encrypted room and the
browser does not display it. The [baseline review](UPSTREAM_STRATEGY.md#v1990--2026-12-29)
records the source comparison and passing Linux and Windows canary, not release qualification.

---

**Engineering baseline update (2026-12-18):** Pin stock OMP and the embedded client
to `v19.8.2` (`e3b95344b3f24c7bbe42c9e482b05419cd337a00`, tree
`2b236c570bc1c391e33288646f71a39cc446f629`). Collab-web remains `16.3.6`;
pi-wire is `19.8.2`. Keep registry v1, `collab.autoStart`, discovery paths and
native IPC queries, `COLLAB_PROTO` 3, the relay envelope and the `18.1.20` minimum.
The optional registry `inputKind` (`approval`, `ask`, `dialog`, or `null`) shipped
in `v19.4.10` (`49ed580fc3`, `b000b7ce29`; upstream `docs/collab.md`). The pin
does not make the gateway read it.

`SessionState` gains optional `continueShortcuts` in `v19.4.8`, and optional
`isCompacting` and `isRetrying` in `v19.4.10` (#22275). That release mirrors plan
review to writable guests as approval selects (`c19a0ed6d4`) and lets long Ask
prompts scroll (#22029); `v19.5.1` marks the preselected answer (#22381). The
embed keeps its explicit **Recommended** label and separate **Send**. Transcript
file identity and `atRecordStart` are optional since `v19.4.8` (#21460); the
refreshed browser sends neither. It does not use `DEFAULT_SPOTLIGHT_URL`, dropped
in `pi-wire` `v19.8.0`.

`v19.4.9` made `/branch` an in-place move again (`cdd6f0de72`), so a rewind keeps
the instance and generation, and `v19.7.0` removed the rewind status line
(`fe49390e2d`). The canary proves the rewind from the next prompt's ancestry
(#729). This engineering pin does not qualify a release.

---

**Engineering baseline update (2026-12-08):** Pin mainline v19.4.9
(`67e3ac158b31c811b126d7e0e201ce62c60001b7`, tree
`2f18c79ed3e3985410c01b1e45ffd4fcccab3507`) for issue #715. `scripts/upstream-pins.ts`
derives the agent and wire packages at `19.4.9`, collab-web `16.3.6`, and the
Darwin arm64 and Windows x64 native digests. Registry v1, `collab.autoStart`,
discovery and query endpoints, `COLLAB_PROTO` 3, and the relay envelope are
unchanged. PR #21460 (merge `86d4a8e3b1`) adds an optional transcript file identity
and `atRecordStart` flag so a host restarts a read after a rewrite; `676fc5fc3c`,
`30c45fde80` and `e25b7ceb57` add optional session and progress fields. The gateway
reads none of them and the embedded client keeps its v19.4.6 provenance.

Keep the `18.1.20` minimum. No canary run is recorded for 19.4.9. This is an
engineering pin, not a release qualification.

---

**Engineering baseline update (2026-12-06):** Pin mainline v19.4.6
(`e8c09171198f8efaff4aefd54c8ce892a529b742`, tree
`e9f2acde2288796675e4d878fdb9d7f2d7542563`) and embed the client from the same source.
The agent and wire packages advance to `19.4.6`; collab-web stays `16.3.6` and the
gateway stays on Bun `1.4.5`. Registry v1, `collab.autoStart`, discovery and query
endpoints, `COLLAB_PROTO` 3, and the relay envelope are unchanged. The OMP daemon
touch broker is not part of the registry. Rewind rotates the collaboration
generation from v19.2.0 onward, using the existing revocation contract.

Keep the `18.1.20` minimum, the older-host renderers, and the client boundaries
for redacted capability errors, bounded relay recovery, and first-party assets.
Record exact official native tarball and binary digests under the new pin; the
Windows x64 addon now omits `-baseline`. The canary's Linux rewind and Windows
publication failures were harness artifacts fixed in #703; the pull-request
canary at `108371f8` (run 47678502596) passed every Linux and supported Windows
stage on 19.4.6. This is an engineering pin, not a release qualification.

---

**Engineering baseline update (2026-11-23):** Pin published mainline v19.1.1
(`31ffee513f27a01bba7d4dfbe12bae239cdc646a`, tree
`3f27b6346d6319234bcd91d8148c15d077cea436`). `scripts/upstream-pins.ts` derives
both native tarball/binary hashes after checking official npm integrity and shasum;
the native file names are unchanged. Agent and wire packages are `19.1.1`;
collab-web stays `16.3.6`, and Bun stays `1.4.4` (upstream requires `>=1.4.4`).
The registry, collab settings and collaboration documentation are byte-identical
to v18.20.0: minimum host `18.1.20`, registry v1, discovery paths, query shapes,
`COLLAB_PROTO` 3 and the relay envelope remain unchanged. The native IPC crate is
renamed and gains TCP and raw-upgrade primitives; its endpoint, Unix-socket and
named-pipe sources are unchanged.

The host changes below shipped in v19.1.0; v19.1.1 changes the tracked paths only in
`docs/extensions.md` (extension todo backends) and package versions. The host
accepts writer-only `resume` and `deliver-queue` guest frames and an optional
prompt `followUp` flag, coalesces queued subagent progress per agent id, and
re-encodes the session's new `agent_pause` as the `agent_end` with
`isTerminal: false` and `yielded` flags that v18.20.0 hosts already sent. The
embedded client follows the collab-web changes in its own reviewed refresh,
committed separately with patch and provenance records in
`packages/collab-client/upstream/UPSTREAM.json`; a **View** capability still
rejects every mutating client method, including the new senders. Extension
provider takeover, `/copy local`, `/commit`, tray and Tern TSP changes add no
gateway registry fields.

The daily canary that installs npm `latest` passed every Linux stage and every
supported Windows stage on 19.0.0, 19.0.1 and 19.1.0 (runs 44577425931,
44779508819, 44923572742 and 45044046190), and the pull-request canary at
`c945ade8` (run 45122265372) installed 19.1.1 and passed the same stages. No
candidate, qualification or installed-byte smoke is claimed, and published
v0.12.0 stays bound to its recorded v18.20.0 qualification.

---

**Engineering baseline update (2026-11-13):** Pin published mainline v18.20.0
(`c308970263ae13744ea15ab67302e3dac840e266`, tree
`ba890953dd69eb4bf73bb7233bbe50ccfacd6912`) independently of the embedded client.
`scripts/upstream-pins.ts` derives both native tarball/binary hashes after checking
official npm integrity and shasum. Agent and wire packages are `18.20.0`;
collab-web stays `16.3.6`, and Bun stays `1.4.4` (upstream requires `>=1.4.4`).
The registry, collab settings, native IPC sources and collaboration documentation
are byte-identical to v18.18.0: minimum host `18.1.20`, registry v1, discovery
paths, query shapes and relay envelope remain unchanged.

The host/relay changes isolate an overloaded guest rather than ending sharing
and send the additive `error.resync` marker; the client must re-hello with a
bounded retry budget. Optional `select.approval` metadata marks a permission
wait without a new response shape. Ask rendering changes from question cards
to HTML-form results, and task rendering consumes name/agent/task/steps. The
embedded client follows them in its own reviewed refresh, committed separately
with patch and provenance records in `packages/collab-client/upstream/UPSTREAM.json`.
Extension dialog budgets, pre-shutdown hooks, transcript attachment ordering,
CLI-guest lifecycle and Tern TSP changes do not add gateway registry fields.

Upstream `7027a619a41c1eccdae6a5f07de91c43e2a487e3` changes the successful
rewind status from `Rewound to selected point` to `Rewound N turns` when turns
were dropped. v18.19.0 and v18.20.0 contain that change, which is why the canary
failed at `branch-rewind` on Linux (#343). The matcher now accepts the old text and
the counted singular and plural forms, and still rejects zero, malformed, failed and
undone statuses. The pull-request canary at `6bf0013f` (run 43386041824), which
installed npm `latest` (18.20.0), passed every Linux stage and every supported
Windows stage; a release request runs the canary pinned to its exact version. No
candidate, qualification or installed-byte smoke is claimed, and published v0.11.0
stays bound to its recorded v18.18.0 qualification.

**Canary compatibility update (2026-12-06):** Upstream
[`c1ae78e924`](https://github.com/can1357/oh-my-pi/commit/c1ae78e924), shipped in OMP 19.2.0,
makes `/branch` rewind into a new session file and adds `in a new session` to the status.
The POSIX canary requires the same instance at the next generation on that status, with old
View and Control queries refused or gone. The trailing prompts the status says were dropped
must be absent from a fresh View, and earlier prompts must remain.
The unsuffixed status still requires the same instance and generation. No registry contract
or release qualification changes.

**Canary compatibility update (2026-12-18):** Upstream
[`cdd6f0de72`](https://github.com/can1357/oh-my-pi/commit/cdd6f0de72) (OMP 19.4.9) made
`/branch` an in-place move again, and
[`fe49390e2d`](https://github.com/can1357/oh-my-pi/commit/fe49390e2d) (OMP 19.7.0) removed the
rewind status line, so the canary failed at `branch-rewind` on Linux from 19.7.0 (#343). The
canary now reads no terminal text: after the picker closes it requires the same instance and
generation, and the prompt sent next must descend from a point before the later fixture prompt
in a fresh View transcript. The new-session rewinds of 19.2.0 through 19.4.8 are no longer
accepted. No registry contract or release qualification changes.

---

**Engineering baseline update (2026-11-07):** Accept published mainline v18.18.0
(`b5a6b2f7e5b6606b6562e678ead83f21738f34a0`, tree `cc847a53faf634167bde0ae8c12cb1d6ef38a412`)
as the host engineering pin, with registry v1 and minimum host `18.1.20` unchanged.
`scripts/upstream-pins.ts` derived every pin from official npm tarballs after verifying registry
integrity; independent measurements reproduced both native tarball and binary hashes. The
published agent requires Bun `>=1.4.4`, so the gateway's Bun `1.4.4` pin is unchanged.
Relative to v18.17.0, the complete `packages/coding-agent/src/collab`,
`packages/collab-web`, and `crates/pi-natives/src/ipc` trees, collaboration commands,
extension UI controller, `modes/types.ts`, `docs/collab.md`, `docs/extensions.md`, and
`packages/wire/src/index.ts` are byte-identical. Discovery files, socket paths, registry
queries, relay framing, and `collab.autoStart` therefore retain the reviewed contract.

Upstream
[`packages/wire/src/shell-trace.ts`](https://github.com/can1357/oh-my-pi/blob/b5a6b2f7e5b6606b6562e678ead83f21738f34a0/packages/wire/src/shell-trace.ts)
now accepts `ShellTraceBytes = string | number[]` for non-UTF-8 run bytes in bash
`details.trace`: argv, assignments, redirection targets, unit source, and diagnostics/history.
The embedded client neither consumes the shell-trace validator nor renders the
trace; it preserves arrays through the unchanged JSON/AES codec and retains its bash command,
text, images, and status badges. The residual gap is shell visualization, a presentation-only
limitation rather than an observed transport failure. Bash results additionally stamp
`details.cwd` / `cdSeparator` and omit traces when `display.shellVisualization` is disabled;
write results can add `details.touchesNoFiles`. The current client ignores these additive
details and still displays the original bash command, including any leading `cd`.
The upstream codec now uses the pure `asStrictBytes` helper instead of its local `asStrict`;
their whole-buffer fast path and copy fallback are equivalent. No codec runtime incompatibility
was found. The host-only update retained v18.12.6 client provenance; the independent client
refresh now advances the embedded source and exact npm wire pin to v18.18.0. It adopts shared
wire envelopes, seven exact pure helpers (including `bytes.ts`), job-intent labels, upstream wait
lists with older-singleton/null/empty adaptation, and exact-width Markdown code spans. Gateway
embedding, View guards, Ask/photo/speech drafts, bounded recovery and transcript anchoring remain
local adaptations. Active and retired patches have named regression proofs in `UPSTREAM.json`;
offline export/trace entrypoints and `omp-stats` remain outside the live bundle. This changes
source provenance, not the host minimum or published qualification claims.

Exact-version canary run
[42337262675](https://github.com/carrythroughsystems/omp-session-gateway/actions/runs/42337262675)
passed on 2026-11-07 for stock OMP 18.18.0 at gateway
`9a3388fd7a96342b1e31989305bf68f6d2958234`: all eleven Linux stages and eight supported
Windows stages, with `new-generation`, `fork`, and `branch-rewind` skipped by design on Windows.
This is Tested evidence only and does not exercise non-UTF-8 shell-trace rendering.
No candidate or qualification is claimed for v18.18.0; published v0.9.1 remains qualified on
v18.17.0, and its release-generated matrix is unchanged.

---

**Engineering baseline update (2026-11-06):** Accept published mainline v18.17.0
(`75e7801e247d4e3263439d4cc08ccad60dc64bdd`, tree `e909b5cab080856f64d6d8629ee61be22866a3e5`)
as the host engineering pin (#559), with registry v1 and minimum host `18.1.20` unchanged.
`scripts/upstream-pins.ts` derived every pin from official npm tarballs after verifying registry
integrity. Relative to v18.16.0, `collab/host.ts`, `collab/registry.ts`, `collab/settings.ts`,
`builtin-collaboration.ts`, `docs/collab.md`, `collab-web` `app.tsx` and `lib/client.ts`, and
`crates/pi-natives/src/ipc/` (`mod.rs`, `unix.rs`, and `windows.rs`) are byte-identical, so the
discovery file format, socket paths, registry v1 query/response and token check, the relay
protocol, and `collab.autoStart` behavior are unchanged.
[can1357/oh-my-pi#17960](https://github.com/can1357/oh-my-pi/pull/17960)
(merge `b0b565c1c0`; `9c31dcdd39`, `8e4f72d2fd`) and
[#17997](https://github.com/can1357/oh-my-pi/pull/17997)
(merge `7ceb801092`; `b94281fc50`) add extension transcript presenters
(`registerTranscriptPresenter`, `ctx.ui.refreshTranscript`) in `extension-ui-controller.ts`,
`modes/types.ts`, and `docs/extensions.md`, and make `collab/guest.ts` claim and release the CLI
guest through `ctx.setCollabGuest()` instead of assigning `ctx.collabGuest`. The gateway reads
and sends none of these TUI, extension, or CLI-guest surfaces; `inputRequired` and the ask
representation are unchanged.
[#16476](https://github.com/can1357/oh-my-pi/pull/16476)
(merge `544cacab86`; `d00abaeca7`, `f9eb7ac058`) adds an extension link browser in
`extension-ui-controller.ts`, `modes/types.ts`, and `docs/extensions.md`; editor-area dialogs and
asks close it before mounting, a terminal-only surface the gateway neither reads nor sends.
[#17961](https://github.com/can1357/oh-my-pi/pull/17961)
(merge `84c92fbbf4`; `ac3305bb7e`) adds `getShortcutConflict` and exposes keybindings to
extensions in `extension-ui-controller.ts` and `docs/extensions.md`, which the gateway neither
reads nor sends.
[#17848](https://github.com/can1357/oh-my-pi/pull/17848)
(merge `ef3293b64f`; `6ccb40f969`, `c9779c5e06`, `4e9af0ca5e`) adds the in-session pin
indicator and `/unpin` through `notifySessionPinChanged` in `builtin-registry.ts` and
`modes/types.ts`; `/collab`, `/join`, and `/leave` are unchanged, so the gateway reads and sends
the same bytes. Direct commits `488cafa0e0` and `fcdda683f1` visualize bash execution from native
run traces through new `packages/wire/src/shell-trace.ts` and `shell-viz.ts` and native
`RunTrace`, `ShellVisualization`, and `runShellMain` exports; `packages/wire/src/index.ts` only
adds the two shell exports and leaves relay envelope helpers and types unchanged. Direct commit
`a55b04a332` adds TSP code heat, wash, folds, and overview in `packages/wire/src/tsp.ts`, a Tern
surface for which the gateway has no reader. Direct commit `adcb8800b6` stops wait peer chatter
and staggered jobs from chaining waits: `packages/coding-agent/src/tools/wait.ts` now returns
`details.waited` as a list of messages instead of one message (`null` still means timed out), and
`packages/collab-web/src/tool-render/tools/irc.tsx` and its test render the list. The embedded
v18.12.6 client parsed `waited` as one message, so v18.17.0 host wait cards degraded to `← anyone`
plus raw result text. PR #559 carries a local irc/wait renderer patch accepting the list from
v18.17.0+ and the single message from older supported hosts. This is an embedded-client rendering
change only: no frame, protocol, relay, or registry change; the client keeps its v18.12.6
provenance and pi-wire 18.12.6 pin, with one more carried local patch recorded in
`packages/collab-client/upstream/UPSTREAM.json`. Direct commit `19ef041ec5` hardens only
`packages/natives/test/ipc.test.ts`; the IPC sources are unchanged. The remaining changes are
version bumps and dependency pinning in root `package.json` and package manifests; there is no
Bun engine or `packageManager` change, and gateway Bun stays `1.4.4`. The gateway's registry and
relay contract is unchanged. `@oh-my-pi/pi-coding-agent` and `@oh-my-pi/pi-wire` move to 18.17.0,
and `@oh-my-pi/collab-web` stays 16.3.6.

Exact-version canary run
[42239663270](https://github.com/carrythroughsystems/omp-session-gateway/actions/runs/42239663270)
passed for stock OMP 18.17.0: all eleven Linux stages and the eight supported Windows stages,
with `new-generation`, `fork`, and `branch-rewind` skipped by design on Windows. This is Tested
evidence only, not qualification.

This is source review and an exact-version canary only: no candidate or qualification is claimed
for v18.17.0, and published v0.9.0 remains qualified on v18.12.5.

---

**Engineering baseline update (2026-11-02):** Accept published mainline v18.16.0
(`650f3a108229ee11bf68ba3377f4e8c3391cd424`, tree `3cccceb37ddce426b454d0abd6ede4e32e02e97f`)
as the host engineering pin (#557), with registry v1 and minimum host `18.1.20` unchanged.
`scripts/upstream-pins.ts` derived every pin. Relative to v18.12.5, `settings.ts`,
`builtin-collaboration.ts`, and `collab-web` `app.tsx` and `lib/client.ts` are byte-identical and
`docs/collab.md` changes only table formatting
(`d846b4a6d9982c95179295963aea271ccb695234`), so the discovery file format, socket paths,
registry v1, the relay protocol, and `collab.autoStart` behavior are unchanged.
[can1357/oh-my-pi#17699](https://github.com/can1357/oh-my-pi/pull/17699)
(merge `144bb8c05525efee9d3b15e52daa5350c7e321e0`) rewrites `registry.ts` discovery-file and
snapshot validation as omptype schemas that accept the same fields and drop undeclared ones, and
leaves the query request, response, and token check unchanged.
[#17704](https://github.com/can1357/oh-my-pi/pull/17704)
(merge `0fb0dbd3433de72db1d5d4574457d60b4b7bcdc8`) moves the relay envelope helpers into
`packages/wire/src/index.ts` with the same `[4B uint32 BE peerId][sealed payload]` layout.
[#16682](https://github.com/can1357/oh-my-pi/pull/16682)
(merge `702d45b015a125e3feeb83cbf64ef1d1f16afe9a`) keeps a dialog-backed pending ask across a
host relay reconnect, so `inputRequired` may stay `true` through that reconnect; the gateway
already reads the field as the host's current boolean.
[#16957](https://github.com/can1357/oh-my-pi/pull/16957)
(`a0676523f916b1009378bd92ed718af807621734`) lets the host supersede queued `message_update`
frames of one streaming message; the embedded v18.12.6 client renders each cumulative
`event.message`, so it shows the same text from fewer updates.
[#16936](https://github.com/can1357/oh-my-pi/pull/16936)
(`735deb7cd65f84c5cc4061b6d18ffff86bc40a61`) rotates the room when a session moves to a sibling
file, which the registry presents as an ordinary session replacement. The remaining changes touch
the CLI guest, `collab-web` export viewer and job view, extension, TUI, and slash-command surfaces,
and the version bumps in `package.json`; the gateway reads and sends none of them.
`@oh-my-pi/pi-wire` 18.16.0 adds the envelope helpers and changes `tsp.ts`, and
`@oh-my-pi/collab-web` stays 16.3.6; the embedded client keeps its v18.12.6 provenance and wire pin.

This is source review only: no canary, candidate, or qualification is claimed for v18.16.0, and
published v0.9.0 remains qualified on v18.12.5.

---

**Engineering baseline update (2026-10-21):** Accept published mainline v18.12.5
(`d5cd750e41fede277f9eb933455da92a0738915e`, tree `1d19bf65af4446fa9bfda4ed0a7d09315b02d9c8`)
as the host engineering pin (#423), with registry v1 and minimum host `18.1.20` unchanged.
`scripts/upstream-pins.ts` derived every pin. Relative to v18.12.3,
`packages/coding-agent/src/collab` (including `host.ts`, `registry.ts`, and `settings.ts`),
`docs/collab.md`, `extension-ui-controller.ts`, `modes/types.ts`, `builtin-registry.ts`,
`builtin-collaboration.ts`, `packages/collab-web`, and `packages/wire/src/index.ts` are
byte-identical, so the discovery file format, socket paths, registry v1, the relay protocol, and
`collab.autoStart` behavior are unchanged.
[can1357/oh-my-pi#16361](https://github.com/can1357/oh-my-pi/pull/16361)
(merge `d1bffdfdcbf9ee36db8e5b4b72d24790dd00689f`; `9e8cdd6a238725e6707ec83f154bd7b12f4d9f4c`)
documents in `docs/extensions.md` that a `ctx.annotations` `{ kind: "pr", ref }` diff source
also accepts a GitLab MR URL or an `mr://` reference, an extension API the gateway neither reads
nor sends. The v18.12.4 and v18.12.5 version bumps
(`0b2352fa888a2fa5e28be197eaab4ef7879e53fe`, `d5cd750e41fede277f9eb933455da92a0738915e`) touch
only `package.json`. `@oh-my-pi/pi-wire` 18.12.5 changes only its package version, and
`@oh-my-pi/collab-web` stays 16.3.6; the embedded client keeps its v18.4.2 provenance and wire pin.

This is source review only: no canary, candidate, or qualification is claimed for v18.12.5, and
published v0.7.7 remains qualified on v18.10.2.

---

**Engineering baseline update (2026-10-19):** Accept published mainline v18.12.3
(`53a0377db6845e0dae606146130766ec92d407fd`, tree `51822a49a4cc7eebabdb1e848c79f8aa873deb40`)
as the host engineering pin (#409), with registry v1 and minimum host `18.1.20` unchanged.
`scripts/upstream-pins.ts` derived every pin. Relative to v18.10.2, `host.ts`, `registry.ts`,
`settings.ts`, `docs/collab.md`, `builtin-registry.ts`, `builtin-collaboration.ts`,
`collab-web` `app.tsx` and `lib/client.ts`, and `packages/wire/src/index.ts` are byte-identical,
so the discovery file format, socket paths, registry v1, the relay protocol, and
`collab.autoStart` behavior are unchanged.
[can1357/oh-my-pi#15680](https://github.com/can1357/oh-my-pi/pull/15680)
(merge `8b161bf5cf7a5d833216574846f319d8d818e3c7`) records the writing omp build as an optional
`runtime` object on session entries and keeps it on the replication placeholder in
`replication-shrink.ts`; the gateway never reads relay entries and the embedded client does not
consume the field. [#15467](https://github.com/can1357/oh-my-pi/pull/15467)
(merge `1ea9a1aa8729e5a402ab884d0eec583347cab165`) changes a CLI guest replica's prompt-cache key
in `guest.ts`. [#12730](https://github.com/can1357/oh-my-pi/pull/12730)
(merge `f73fa983031992cd8964c00a7df53f6f6cd6fd74`) and
`e404beb2c1b1a798afc3578876ce35a7cef3c6a9` change the `collab-web` eval renderer, which the
embedded client does not import. #14250, #15548, #15550, #15552, #15642, #16049,
`1b727a9fcc3e7b9ad87f6a8d5098df15bebea376`, and `a89329f303334fbcbd06b003438739b4f170c53c`
add extension plan-review hooks and rework the TUI approval dialog; #8655, #15036, #15262,
#15631, #15820, and #16234 change other TUI and extension surfaces in `modes/types.ts` and
`docs/extensions.md`; and the version bumps touch only `package.json`. #15820's branch added a
`runActive` snapshot field to `host.ts` and `packages/wire/src/index.ts`
(`4ea618bef687d71a00e5cbc280d3c62b608996fc`) and removed it again
(`7e7cdb1b4fb107be7b577b02e8b2b34300a145fa`). The gateway reads and sends none of these.
`@oh-my-pi/pi-wire` 18.12.3 changes only `tsp.ts`, and `@oh-my-pi/collab-web` stays 16.3.6; the
embedded client keeps its v18.4.2 provenance and wire pin.

This is source review only: no canary, candidate, or qualification is claimed for v18.12.3, and
published v0.7.7 remains qualified on v18.10.2.

---

## ADR-029 — Resume a backgrounded session by relaunching it, never by retaining its capability

**Status:** Accepted

**Date:** 2026-09-22

**Context:** Reported in [#198](https://github.com/alphastorm/omp-session-gateway/issues/198).
Backgrounding an installed PWA fires `pagehide`, which disposes the collaboration client and drops
its capability — correct, and the reason nothing durable holds a secret. The page itself survives
into the bfcache, so restoring it produced an inert shell that had to be handed back to the session
directory. To the user, momentarily switching apps was indistinguishable from the session dying, and
the reporter read it as a websocket that never reconnects. Retaining the capability across the
background would fix the symptom by destroying the property that makes the teardown safe.

**Decision:** Keep the teardown exactly as it is, and make the restore re-run the ordinary launch.
On a bfcache restore of a shell disposed by `pagehide`, rebuild the directory, poll fresh metadata,
and relaunch the same session when it is still listed at the same generation and still offers the
mode that was open. A changed generation, withdrawn access, or absent session falls back to the
directory with the existing stale-launch behaviour rather than opening a successor session behind
the card the user left. The pending request identity is carried back only while it is still the
question waiting; otherwise the resume is a plain reopen.

The page keeps a launch intent — instance, generation, mode, request identity — which is metadata
the directory already publishes, in heap memory the bfcache preserves. No capability is retained,
stored, cached, or placed in history or a URL; the resume acquires one from OMP exactly as the first
launch did. This refines **ADR-028**'s "only after an explicit authorized launch" to include the
automatic relaunch of a session this page's user had already explicitly opened, under unchanged
generation binding, and leaves the gateway's own no-storage rule untouched.

**Consequences:** Returning to a backgrounded session lands back in that session rather than the
directory. Resume costs one additional launch round trip and one fresh relay transport, and cannot
fire while a client is still live, because it is reachable only after disposal. An offline restore
resumes nothing and shows the directory's own failure state. Resume is qualified by the browser lane
only; it carries no iOS claim.

**Observation (2026-09-26):** On a real iPhone 17 Pro with iOS 26.5 in TestingBot's device cloud,
running v0.6.2, backgrounding the Home Screen app for 15 seconds, 2 minutes, and 5 minutes fired only
`visibilitychange`, never `pagehide`, and each return found the page alive and the session connected
in Control. The context above overstates `pagehide`: the bfcache restore serves a page that did enter
the bfcache, while the iPhone keeps the page and its client alive. An e2e test now fails if visibility
alone tears the client down. This was a targeted device check, not a qualification lane.

**Amendment — 2026-10-22:** In-memory resume launch intent includes the originating source binding so `pagehide`/`pageshow` relaunches against the exact host that served the session without retaining a capability ([ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)).

## ADR-030 — Claim support for CI-tested platform families, separately from qualification

**Status:** Accepted

**Date:** 2026-09-24

**Context:** ADR-025 tied every claim to the exact matrix a signed candidate passed on physical
hardware, so the public story read as one Debian host, one Mac, and one Pixel. The web client has no
platform-specific code path: no user-agent sniffing, no install-prompt dependency, and feature
detection for badges, push, and viewport APIs. Users asking whether it works on their computer and
browser found only that matrix, and "Windows OMP remains unqualified and unadvertised" read as
"Windows does not work". Hosted CI now supplies the missing evidence at no cost for a public
repository. `portable-source` runs the checks on Linux, macOS, and Windows. `browser-core` runs the
browser-neutral e2e tests on Chromium, Firefox, WebKit, and iPhone-class WebKit. `canary-windows`
drives stock OMP's Windows named pipe through the gateway's reader, joins View and Control through
the relay, and checks the prompt echo.

**Decision:** Separate three claims, defined in the COMPATIBILITY.md status vocabulary. *Tested*: a
named CI lane is green. *Supported*: a platform family the project keeps working, backed by named
Tested lanes, with bug reports accepted. *Qualified*: the exact combination a signed release passed in
the release matrix, unchanged from ADR-025.

Public surfaces lead with the supported families: Linux, macOS, and Windows hosts; Chrome, Chromium,
and Edge through Chromium; Firefox; Safari and WebKit; Android; iPhone and iPad as a WebKit browser.
The qualified matrix stays in COMPATIBILITY.md and the release ledger. Edge has no separate lane
unless an Edge-specific defect appears.

Tested and supported never transfer into qualified, and emulation is never presented as a
physical-device result. No retry, runtime skip, or `continue-on-error` may keep a supporting lane
green. A host-bound test exclusion names its platform and reason in `scripts/test-portable.ts`.

**Consequences:** "Supported" no longer implies qualified. This replaces ADR-025's consequence that
stable means supported inside one exact matrix; stable still means qualified inside it. A supported
family can regress between qualifications. Its lanes are the tripwire, and a family whose lanes stop
running loses support status. Windows hosts are supported without release qualification until a
persistent signed Windows lane runs (WINDOWS_QUALIFICATION.md). Stable release notes list the
qualified combinations as qualified, not as the limit of support.

## ADR-031 — Qualify a Windows host and Pixel background Web Push in every stable campaign

**Status:** Accepted; amended 2026-09-27 (standard-user fresh install)

**Date:** 2026-09-25

**Context:** ADR-030 made Windows hosts supported but left them out of the qualified matrix until a
persistent signed-artifact lane could reboot a Windows host into an interactive login. Hosted runners
cannot do that. ADR-017 and ADR-019 made the physical Android background matrix release-blocking for
any Web Push claim, and that matrix had never passed. Both lanes own external state the existing
lanes do not: a billed VM and a tailnet node, and a phone's radios, Doze state, notification
permission, and push subscription.

**Decision:** `qualify:stable` gains two resource-owning lanes. Each is paired with a cleanup lane
bound to the attempt it released.

- `windows` provisions a disposable Vultr Windows Server 2025 VM, identified by a campaign label
  and firewalled to the operator's `/32`, and joins it to the tailnet as a tagged node. It runs the
  exact signed candidate and predecessor with stock OMP built at the `UPSTREAM.lock.json` pin
  through install, upgrade, a real reboot with no pre-login listener, automatic start at RDP
  logon, OMP publication and revocation, the physical Pixel, rotation, rollback, restore, and
  uninstall. Its `doctor` evidence follows the Debian tagged-node convention: every host check
  passes, and exactly the identity-derived checks are false.
- `androidPush` drives the Pixel's installed OMP Sessions app against the retained Mac's
  candidate gateway and its own stock-OMP fixture. It covers closed-app delivery at each detail
  level, lock-screen presentation, taps to current Control and View, stale-generation refusal,
  authoritative clear, force-stop, permission revocation, Doze, network transitions, and the
  capability sinks.

Each lane's progress is replaced whole on every checkpoint and carries an attempt epoch. A crashed
attempt may be resumed; a caught failure is always released before another attempt begins. The
campaign passes only when each cleanup lane passed for the epoch its lane recorded. Windows runs
beside the Debian and Mac lanes. Every Pixel action runs under one in-process lease, and an action
that cannot restore the phone blocks every later one. The receipt schema moves to version 2, and
older receipts cannot resume.

**Consequences:** A stable campaign now needs a Vultr API key that accepts the operator's current
egress, the tagged Tailscale join key and API key, and, on the Pixel, Do Not Disturb off plus the
installed app with notification permission for the retained Mac's origin. The Windows claim is start at
interactive logon, not at boot. Force-stop and Doze outcomes are recorded as observed variants,
never as a delivery guarantee. Windows and background Push enter the qualified matrix only from a
passed campaign on the exact signed candidate; development runs stay tested evidence.

**Amendment — 2026-09-27:** Every campaign's Windows qualification had run as the built-in
Administrator, so it could not see that a standard user's install failed twice: the ACL helper
needed `SeSecurityPrivilege` (#293), and the account-less logon trigger needed elevation to register
(#294). After the Administrator journey, the `windows` lane now installs the same candidate fresh as
a local account outside Administrators whose token lacks `SeSecurityPrivilege`, reboots, and requires
automatic start at that account's logon, a full doctor, rotation, and uninstall. Tailscale serves
one Windows user at a time, so the Administrator signs out of it and the account joins as a new
tagged node. Upgrade, rollback, OMP, and the Pixel stay on the Administrator path, because the
predecessor cannot install without elevation. The receipt schema is unchanged; the new observations
carry a `standard` prefix.

**Amendment — 2026-10-01:** `androidPush` adds `triage_verified` and `stale_taps_verified` after
authoritative clear and before force-stop. A second owned fixture supplies ordered asks for
device-local Hold/requeue and Hide/Undo/Show all; the directory must have no unrelated waiting or
hidden sessions. Delayed taps cover resolved, re-armed, replacement-generation, and gone-host
requests. Because authoritative clear removes the original notification, the lane re-presents its
original metadata-only data through the installed app's service-worker registration and taps it
on the physical Pixel. `replayed: true` records this limit: it proves scrub/revalidation and zero
launches for delayed taps, not Web Push delivery ordering or delay. Cleanup owns both fixtures,
their notifications, and removal of their device-local triage records.

The retained-Mac `ompPublication` lane adds `/new`, `/fork` after two synthetic messages, stop
and revocation, `--continue` relaunch, then stop and revocation, after all live-session consumers
settle successfully and the relay tunnel stops. Rotations require same-instance generation + 1,
stale launch rejection without a capability, and working current View/Control launches; resume
requires a new instance at generation 1 with the same label. Evidence is additive under
`ompPublication.evidence.lifecycle` (`newGeneration`, `fork`, `resumed`; booleans/counts only),
and the current receipt schema stays 3. An interrupted step remains non-passed and reruns in full
on resume. At the time, `/branch` rewound in place without changing instance or generation, so
rewind was left to the POSIX canary. The Mac lane still does not cover rewind; the POSIX canary
covers both in-place rewinds and room rotations from OMP 19.2.0. Specialized attention and lifecycle enter the
qualified matrix only from a passed campaign on an exact signed candidate. Development proofs
are required before the campaign and remain tested evidence.

**Amendment — 2026-10-06:** Stable qualification and published-byte smoke share a release-account
host lease in a fixed local SQLite database. EXCLUSIVE locking mode keeps the OS lock across
commits; a committed campaign identity survives a crash, while the OS lock cannot outlive its
process. Only that same campaign may recover its existing receipts after a failure, and success
clears ownership before closing the database. There is no PID or timeout-based live-holder
takeover. The lease covers all effects and cleanup, independently of tag/receipt paths; the
in-process Pixel queue remains responsible for lane ordering. This is not a distributed fence,
and cannot terminate orphaned children or restore devices. One account/host, local storage,
draining older scripts, and existing resource recovery remain operational prerequisites.

## ADR-032 — Qualify iPhone, iPad, and Android browsers on real cloud devices in every stable campaign

**Status:** Accepted

**Date:** 2026-09-26

**Context:** No release had run on a physical Apple device. iPhone and iPad were tested only as
WebKit with iPhone-class emulation (ADR-030), and v0.6.1 shipped the fix for WebKit's subscription
shape (#274) without a real iPhone confirming it. TestingBot's open-source plan offers real iOS and
Android devices over W3C WebDriver at no cost, two sessions at a time. Probes on 2026-09-26 passed
the Pixel lane's collaboration journey and seven-sink sweep on TestingBot's iPhone 16 and 17 Pro
(iOS 26.5), iPad (9th generation, iPadOS 26.6), and Galaxy S26 (Android 16, Chrome). An iPhone
installed the Home Screen app, enabled background alerts with a real tap on the permission prompt,
received an attention alert in 5 to 12 seconds with the app in the background, and tapped it into
Control. TestingBot keeps a WebDriver step log of every session even with recording and logs off.
Its tunnel fetches whatever its devices request from the tunnel host's network position, so run
as shipped it would also reach that host's loopback, LAN, and every tailnet service its login may
open.

**Decision:** `qualify:stable` gains a resource-owning `deviceCloud` lane, paired with a
`deviceCloudCleanup` lane on the ADR-031 contract. Once the retained Mac's candidate gateway is live,
the lane:

- starts its own stock-OMP fixture on the retained Mac, and the pinned TestingBot tunnel (v4.9,
  SHA-256 pinned) on the orchestrator workstation;
- replaces the tunnel's local proxy with its own. The proxy opens CONNECT tunnels only to the
  candidate origin and the sources the candidate's `connect-src` names, read from its response, and
  refuses everything else, plain HTTP included. It never decrypts. The tunnel's own Selenium relay
  and metrics server, which bind every interface and whose relay lends the account to any caller,
  are given port -1 so neither opens; a tunnel listening beyond loopback, or failing to start, is
  stopped before the lane goes on;
- on an iPhone, an iPad, and an Android phone, each the first free model from a pinned list, runs the
  Pixel lane's directory, View, Control, prompt, and return journey and the self-verifying seven-sink
  sweep against the campaign's live OMP session, and requires the candidate archive's app bundle.
  Each device must report itself as the requested kind of device, browser, and OS release;
- on the iPhone, also installs the Home Screen app, enables background alerts with a real tap on the
  iOS prompt, receives an attention alert from the fixture with the app in the background, taps it
  into current Control with a scrubbed address, and turns alerts off;
- fetches every TestingBot test record the attempt created, and fails if one holds either session's
  live View or Control link, or any 16-character segment of one, or kept video or screenshots.

Credentials come from the read-only 1Password service account (`op://Centaur/TestingBot/...`), with
the token only in each `op` child's environment and the identity pinned by `op whoami`, so a campaign
never waits on a prompt. Sessions request no video, screenshots, or logs and are not public. Page
evaluations return only counts, booleans, and fixed names, and a failed one only its error's name,
because TestingBot keeps every command and its result; evidence text comes only from fixed
grammars. The lane holds the Pixel lease from its first effect until it has ended its sessions and
stopped its tunnel and fixture, because its prompts and alert raise Web Push to every subscription
on the candidate gateway; the cleanup lane repeats that release only for an attempt that stopped
before finishing it. The receipt schema moves to version 3, and older receipts cannot resume.

A passed lane qualifies the exact device, OS, and browser versions its receipt names, as qualified
in the browser on a cloud device. Those are what each device reported: an iPhone's or iPad's
release is Safari's version and its model TestingBot's report of the session; a Galaxy's release
and model code are Chrome's client hints, beside the model name requested. The limits are part of
the claim:

- the tunnel runs on the workstation, so Serve saw the workstation's allowlisted login, not a
  phone's own;
- alerts are proven with the device unlocked and the app in the background, not on the lock screen;
- lock, Airplane, Doze, force-stop, and cellular behavior stay Pixel-only.

**Consequences:** A stable campaign now needs the 1Password service-account token, Java for the
tunnel (`openjdk@17`), and TestingBot's open-source plan. A TestingBot outage, or no pinned model free
within ten minutes, fails the lane and holds the release, as a Pixel failure does. Replacing the vendor
means replacing the tunnel launch and the record audit; the journeys are standard WebDriver. iPhone
and iPad enter the qualified matrix only from a passed campaign on the exact signed candidate.

**Amendment — 2026-10-20 (availability and audit):** The ordered iPhone pool is iPhone 17 Pro Max,
iPhone 17 Pro, iPhone 16, iPhone 16 Pro, iPhone Air, then iPhone 17, all on iOS 26 or later. The
iPad pool remains only iPad (9th generation), on iPadOS 26 or later; obsolete catalog iPads are not
fallbacks. Safari reports Apple family and release, not the exact model: iPhone/iPad model
evidence remains the vendor's allocated-session report. The Samsung-only Android pool is Galaxy
S26, S25, S24, then A55, on Android 14 or later. Observed Chrome hardware codes must match the checked-in canonical mapping: S26 SM-S942B or SM-S942U1 (the latter observed on BrowserStack 2026-10-20),
S25 SM-S931B, S24 SM-S921B.
Galaxy A55 remains disabled: the bounded 2026-10-20 public-page probe found no free device, so its observed hardware code awaits proof.
The same bounded probe ended and audited three capability-free sessions: iPhone 16 Pro
(Safari/iOS 26.4), iPhone Air (26.2), and iPhone 17 (Safari 26.0.1, iOS 26.0). This is Tested
allocation evidence, not qualification or proof of their Home Screen journey.

Read-only preflight applies the same model and OS eligibility to the catalog and free inventory.
An otherwise valid catalog with an empty eligible free pool raises a closed availability hold
before any fixture, tunnel, session, or receipt writes. A free snapshot is not a reservation:
runtime admission checks the catalog and allocation polls every 15 seconds for at most ten minutes.
Only validated no-free observations can raise `DeviceCloudAvailabilityHold`; authentication,
malformed catalogs, transport errors, ambiguous writes, identity mismatch, journey, audit and
cleanup failures remain diagnostic. An aggregate is a hold only if every failure leaf is typed
availability. Free admission reports every unavailable target, not only the first. Allocation
holds remain failed schema-3 attempts, with additive `availabilityHold` evidence containing a
closed array of one to three hold leaves. The CLI exits 75 for that all-hold set, never a pass.
The driver supplies a per-phase `OMP_STABLE_OUTCOME_FILE` inside its private job directory;
the CLI atomically writes the closed outcome there. Human stdout/stderr, including earlier
lane output, is never the machine protocol. Missing, malformed or mixed-failure evidence is
diagnostic, not a hold.
The driver accepts exit 75 only with validated, candidate-bound machine evidence; the explicit
operator authorization below is the only same-candidate retry.

Every known session is ended before its retained record is inspected, including partial and
unsuccessful attempts, while both driven OMP generations still exist. All retained records are
attempted even if an individual fetch fails. Audit and release failures are combined with the
original error, so neither can become an availability hold. The audit searches whole live links
and every contiguous 16-character window, including interior and delimiter-crossing windows.
Only counts and verdicts persist, never matches, windows, digests or lengths. Crash cleanup may
release resources without reconstructing an audit; it cannot manufacture successful evidence.
Targets run sequentially and each target's sessions end before the next allocation, so the
three-target journey stays within TestingBot's two-concurrent-session plan. Any release failure,
including failure to persist restoration, is marked `pixelUnrestored`; the existing Pixel-lease
restoration guard also recognizes it inside aggregates and refuses queued device lanes until
cleanup recovery.

Retained vendor JSON first passes one shared strict parser, which rejects duplicate decoded object
keys at every depth before any reference discovery; a parse-site meta-test forbids lenient bypasses.
Auditing then uses bounded raw response bytes **and** canonical JSON so JSON escape forms are
also searched. Plaintext logs are raw-only and never supply further references; malformed
JSON-declared logs fail closed. Auditing includes the test
detail, the documented `/tests/:id/assets` inventory, and every declared log/HAR/performance
reference. Signed log reads forward no account authorization, refuse redirects, and accept only
reviewed HTTPS S3 log origins/buckets; unknown references, missing inventories, excessive surfaces
or an exhausted aggregate byte budget are diagnostic. The 2026-10-20 read-only reinspection of
the three public-page proofs found session-creation data in `steps`, no navigation/evaluation
payload there, empty `logs`, and no declared log/media assets. Current vendor documentation says
[`recordLogs: false` disables logs](https://testingbot.com/support/web-automate/selenium/sensitive-data),
and documents [the retained asset inventory](https://testingbot.com/support/api/tests).
This observed absence does not weaken the audit or
vendor-safe-result requirement or prove unobservable vendor-internal retention.

Device attestation precedes the first capability open. User agents and client hints are parsed
inside the page into fixed families, browser names, validated versions and bounded Samsung codes;
raw reports never become command results. Vendor-safe sink controls and sweeps return booleans,
counts, closed codes and `LEAK_SINKS` names only, including error and residual-state branches.
The application asset is compared with the expected archive asset in-page and returns only a
boolean; no page-controlled pathname becomes a vendor-logged result.
Retained-Mac fixture staging begins inside the attempt's Pixel lease, which still covers audit
and every release step. These changes enable no additional vendor and change no published claims.

**Amendment — 2026-10-20 (BrowserStack fallback):** A fixed vendor policy keeps iPhone on
TestingBot only: its Home Screen installation and background Web Push journey have no documented
BrowserStack iOS Safari equivalent. iPad Safari and Samsung Chrome use TestingBot when its eligible
free pool is nonempty, otherwise immediately select BrowserStack before any session write.
Authentication, malformed inventory, transport, allocation or journey failures never select a
fallback; no write is replayed. BrowserStack catalog entries are eligibility, not free inventory.
Targets remain sequential, not five-way execution despite the Automate Mobile plan's five slots.
The entitlement is refused from `2027-10-20T00:00:00Z` until a reviewed renewal changes its pin.

The shared transport pins each vendor's endpoint and retries GET only. Additive schema-3 progress
owns `{vendor,target,sessionId}` resources and pending allocation intents; equal session IDs at
different vendors remain distinct. An unidentified allocation stays dirty for reconciliation.
Every target names its vendor and tunnel version. All-TestingBot aggregates and historical release
summaries stay compatible; mixed aggregates say `mixed`/`per-target`. Release generation refuses
BrowserStack iPhone evidence and Android evidence without its exact Samsung hardware mapping.

BrowserStack Local 8.9 is pinned by ZIP and binary digest as Darwin x64, with Rosetta 2 on Apple
Silicon. Force-local plus exact host inclusion and force-proxy route browser traffic through the
same loopback CONNECT allowlist; no TLS interception or broader listeners are allowed.
**Accepted single-user-workstation exception:** the lane passes only `--config-file`, never the
BrowserStack key in argv, URLs, receipts or logs. The config is 0600 in the attempt's private 0700
directory and is removed on stop and crash cleanup. Local itself expands it into a child's argv.
This vendor behavior is accepted only on the existing single-user orchestrator, where same-user
processes already can read the service-account token. Use a dedicated BrowserStack team-member
key and rotate it on suspected exposure. Local stdout/stderr are discarded; its log target is a
private FIFO, consumed only for a fixed readiness marker and never persisted.

Both vendors retain the same whole-link and exact-16-window audit over bounded raw and canonical
surfaces. JSON with duplicate decoded keys is refused before reference discovery; plaintext logs
are raw-only and never reference sources. BrowserStack text logs cannot be disabled; origin-only navigation is not a capability:
the supported default relay's links are compact `room.key` strings handed off inside the page.
All known metadata, API logs, declared signed logs and media indicators are inspected before the
retention decision. Disabled video, clean indicators and the observed S3 missing-object 403
(`AccessDenied`/`s3:ListBucket`) mean no retained media observed; a media URL serving a body fails.
Deletion is defense in depth, not a substitute for auditing: DELETE `status:ok`, 404 on session
JSON and every log API, and verified absence of every declared signed artifact are required for
removal. No lingering-clean-text exception remains. References, including initially-404 artifacts,
persist only in private 0600 recovery progress until verified absent; public evidence/logs contain
no URLs. Fresh cleanup re-audits against unchanged session generations, or deletes for confidentiality
while explicitly counting `unauditedRecordsDeleted` if links cannot be reconstructed. Link/media
hits and unverifiable required surfaces remain incidents even after deletion. Unverified cleanup
blocks the Pixel lease. Only whole JSON string values that are well-formed absolute HTTP(S) URLs
are references: one case-insensitive `://`, their hostname exactly once, and no comma.
Keys are never references; any other key/value containing `://` or a pinned artifact/dashboard/documentation
hostname fails closed. Every retained JSON body must pass a census: each pinned artifact/dashboard hostname's raw
and canonical counts independently equal its accepted reference occurrences, including duplicates,
or fail with `unaccounted BrowserStack artifact reference`. No delimiter extraction, repair or
pending-reference list remains; dashboard presentations remain count-only and other
origins/placements fail closed.
The census also checks canonical text percent-decoded to a four-pass-bounded fixpoint and one
decoded `://` per reference.
The 2026-10-20 BrowserStack probes pin top-level `browser_url`, `public_url`, `logs` and `video_url`
to their exact record-bound dashboard forms and permit only the three observed
`insights.summary.time_breakdown` components' `optimize_url` documentation `/docs/` links, never fetching
either host or counting documentation links in the artifact census.
A reference before finalized build identification persists an `unbound retained reference`
incident immediately: deletion and absence checks still proceed from later clean metadata, but
restoration stays blocked after a crash or successful deletion until operator incident handling.
Any artifact object (origin plus pathname) first declared after the audit atomically checkpoints its inventory and a
`post-audit retained reference` incident before deletion/absence verification continues, never late
auditing, including in fresh cleanup; keys use value media classification and `data:`/media-pattern
keys fail closed.
Post-audit schema/census/body-validation failure atomically persists a `post-audit unvalidated
record` incident and individually validated pinned-origin whole-value URLs recoverable from strict
JSON before continuing DELETE and bounded absence verification, without malformed-JSON heuristics
or restoration approval; checkpoint failure remains fatal.
Missing inventory still requires record/all-log absence verification before the restoration-blocking
error, and artifact XML/text errors receive raw capability/hostname scans with JSON parsing only
for JSON Content-Type, preserving 404 and the reviewed media-403 absence rule without false incidents.
Duplicate/media-classification checks and monotonic audit/deletion/absence milestones remain.
Rotating signed queries update only the latest private URL for a storage object's origin/path
identity (including normalized crash checkpoints without incident clearing), text-log media keys
include nonempty containers and media-prefixed strings, long raw image-signature runs count
anywhere while boolean/plain-string capability echoes stay excluded, and closed installed-shell
diagnostics distinguish successful incident removal from unverified removal.
Any BrowserStack record-audit failure persists an incident independently of typed diagnostic causes,
artifact queries require all six reviewed `X-Amz-*` keys exactly once with only `response-content-type`
optional, and differing top-level/nested WebDriver ids are unidentified even without a capabilities object.
Finalized session metadata requires the exact pinned `video_url` presentation before media
exemption, while text media-key detection accepts unquoted or either-quoted keys with `:`/`=`
and nonempty containers or media-prefixed strings without classifying quoted placeholders as media.
Running and finalized session reads share media classification without a running video exemption,
and all bodies outside declared image/video receive bounded leading-byte image/video detection
before decoding and text scans, preserving incidents across later clean records without reading declared media.
Retained text is audited as UTF-8 only; any other or repeated declared charset, or a decoded NUL
that would interleave UTF-16/32 text past the window scan, fails closed as an unreviewed encoding.
Every non-media retained-surface body, before or after the audit and whatever its HTTP status,
is scanned raw before rejection, with strict canonical scanning and discovery for declared JSON.
Rejected DELETE and signed-artifact bodies and transient 5xx bodies before GET retry are included;
a capability hit persists an incident before the original status/format error or retry proceeds.
Media bodies remain unread and report media; plan/catalog/Local-download transport is unchanged.
Release preserves the fixture and workspace until records and tunnels are verified released.
Local preparation precedes ownership intent; PID/birth lineage plus canonical executable/cwd,
not argv names, establishes process ownership and permits a proved not-started cleanup.
[Release setup and the sourced contract matrix](RELEASE.md#browserstack-device-cloud-fallback)
record the public-page probes; those are Tested evidence, not a signed-candidate qualification.

**Amendment — 2026-10-20 (same-receipt availability resumption):** After live consumers settle,
an availability-only cloud failure still stops the relay tunnel and completes the actual OMP
publication lifecycle before the hold is reported. Lifecycle, process cleanup, final Mac cleanup
and Windows failures are combined with the hold and remain diagnostic. The campaign is eligible
only after every other qualification lane, publication lifecycle and epoch-bound cleanup passed
and no recorded resources remain dirty.

`--resume-device-cloud` explicitly reopens only that failed cloud attempt on the same schema-3
receipt. Candidate, predecessor, orchestrator commit and Mac host must match; ordinary, foreign,
incomplete and dirty receipts are refused before admission or receipt mutation. A new isolated
OMP session and candidate gateway are reconstructed and their launch readiness rechecked, while
the already-passed publication lifecycle evidence and attempt count are preserved. All three
cloud targets rerun with a new epoch, not only the formerly busy target. Artifact identity,
signatures and checksums are reverified and final Mac cleanup reopens; Debian, macOS lifecycle,
Android, Push, Windows and relay qualification evidence are not repeated. The release-host lease
is unchanged: the exact campaign reacquires its retained durable owner, never a new owner.
Before resumed admission or setup, the existing hold eligibility is durably consumed by removing
`availabilityHold`. Only a newly validated all-hold failure, after the whole campaign settles,
can restore the closed set. Setup, teardown, protected-file and other ordinary failures leave the
receipt ineligible and exit 1 even though its already-passed publication proof remains intact.
A fresh free-admission hold during explicit resume is receipt-scoped: existing clean progress and
all other passed proof remain required, while its latest hold leaves describe the new preflight.

## ADR-033 — Retain a macOS virtual machine as the campaign Mac

**Status:** Proposed; founder-selected design, amending ADR-030 only for the retained Mac.

**Date:** 2026-10-02

**Context:** The retained Mac now shares a physical host with the release worker and the planned
campaign operator. The Mac persistence lane reboots its SSH target while other campaign lanes run
concurrently. Rebooting that physical host interrupts the operator, release jobs, device connection,
and tunnels; resuming only the Mac lane would not preserve those other owners. ADR-030 distinguishes
tested, supported, and qualified evidence, and forbids presenting emulation as a physical-device
result. Moving the retained Mac into a VM therefore needs an explicit change to the qualified
environment, not a relabeling of the existing bare-metal result.

**Decision:** Use one persistent Apple-silicon macOS guest on the retained physical Mac, managed by
[Tart](https://github.com/openai/tart) through Apple Virtualization.framework. The guest is the
retained Mac; the operator and unrelated workers remain on the physical host. Initially allocate
four virtual CPUs and 8 GiB of memory. Use an official base image matching the host macOS major
when available, and record the selected image and the guest OS and model instead of inheriting the
physical host identity.
The staged image is `ghcr.io/cirruslabs/macos-golden-gate-base:latest`, resolved on 2026-10-02 to
`sha256:9a2f20d179d6418a128dcb76c593588ea85a263dbfa286e757db63f3d949af7c`.

The lane contract is unchanged: SSH to a standard guest qualification account, install the exact
signed candidate, run the existing identity and lifecycle checks, request a guest reboot, wait for
the same guest to return, and uninstall the gateway and fixtures during cleanup. The guest has its
own user-owned, TUN-mode Tailscale node and Serve origin. Its account has the pinned Bun, stock OMP,
command-line prerequisites, SSH key, automatic console login, and only the five exact passwordless
sudo commands documented in RELEASE.md. Tailscale runs as a guest LaunchDaemon, not a GUI client.
No operator/provider credentials belong in the guest. Cleanup retains the VM and its node; it must
not reboot the physical host or restore a disk snapshot to manufacture a clean lifecycle result.

A passed signed-candidate campaign in this guest still exercises a real macOS kernel, launchd,
loginwindow, per-user LaunchAgent, native addon, filesystem, TUN interface, and guest reboot.
Automatic login proves return at **console login**, not gateway startup before login. A bootstrap
SSH/reboot probe is only setup evidence, not proof that the gateway LaunchAgent or full campaign
passed. The guest does not exercise the physical Mac firmware, FileVault unlock, Secure Boot paths,
power loss, physical sleep/wake, or physical device drivers. A guest success does not qualify a
bare-metal model, and no physical-phone or cloud-device requirement changes.

`OMP_STABLE_MAC_MODEL` must equal the guest
`sysctl -n hw.model`, never the physical Mac model. Admission continues to compare the exact model.
The next passed campaign must name its Mac row as a **Virtualization.framework guest**, with that
model and measured macOS version in both RELEASE_STATUS.md and COMPATIBILITY.md. Keep the existing
bare-metal rows and receipts unchanged until there is new signed-candidate evidence; do not transfer
their pass counts to the guest. Complete any old target-bound cleanup before starting a new campaign
with the guest target.

VM process supervision is separate from guest service persistence. A detached Tart process survives
an SSH disconnect but is not host-boot supervision. Prefer a KeepAlive LaunchAgent in the operator
account once the founder approves its console-login policy and transfers VM ownership.
[Tart documents](https://tart.run/faq/#headless-machines) that macOS 15 and later require the VM
owner's login keychain to exist and be unlocked. Unattended host-boot recovery therefore needs
automatic console login for that owner, or a separately reviewed noninteractive keychain-unlock
design. A root-installed LaunchDaemon alone does not establish that prerequisite. Do not put an
unlock password in a plist or wrapper; enabling automatic login for an operator holding credentials
is a founder security decision, not a consequence of accepting virtualized qualification.

The base image ships public credentials. Before admitting the guest to the tailnet, the founder
must rotate the guest administrator password, qualification-account password, and automatic-login
credential together. Bootstrap may stop at an unconsumed Tailscale login URL; it must not admit a
node with public credentials. Guest SSH becomes key-only after the key has been proven.

**Bootstrap observation, 2026-10-02:** The pinned image reports macOS 27.0 (build 26A428),
`hw.model=VirtualMac2,1`, `arm64`, four virtual CPUs, 8 GiB RAM, and a 50,000,000,000-byte
virtual disk (46.566 GiB). Use `OMP_STABLE_MAC_MODEL=VirtualMac2,1` for this guest. Its private
Tart NAT address is reachable only through the physical host; it is not a tailnet address.
The standard qualification account now has proven key-only SSH, the five exact sudo grants
(with only the certificate hostname adapted), checksum-verified Bun 1.4.0, and stock OMP 18.4.8.
The image already provided administrator-owned Homebrew and Command Line Tools. The existing
automatic-login credential was authenticated against both guest accounts before reuse.
Homebrew Tailscale 1.102.5 runs as the guest `sh.brew.tailscale` LaunchDaemon. Its enrollment
command printed a login URL and was interrupted without authorizing it; the guest remains
`NeedsLogin`, with no tailnet address. Unauthenticated enrollment preferences did not survive
the reboot, so repeat the hostname-bearing enrollment command and operator grant after rotation.

The qualification account invoked its allowed `sudo -n /sbin/shutdown -r now` over SSH through
the physical host. SSH became unavailable, then answered with a new guest boot identity
**11.39 seconds** after the reboot request (one-second polling with bounded SSH connection
attempts). The original Tart process remained running with the same PID, and the physical host
boot identity was unchanged: no Tart restart or host reboot was needed. Afterward the account
owned the console, its GUI launchd domain existed, Finder and Dock ran, and the Tailscale daemon
had restarted. This proves guest reboot and automatic-console-login mechanics only; it does not
prove tailnet reachability, gateway persistence, a full campaign, or host-boot VM supervision.

**Admission observation, later on 2026-10-02:** After credential rotation the guest joined the
tailnet as a user-owned node with its own Serve-capable name; direct key-only SSH and the five
sudo grants were proven from both the workstation and the operator account. `sysadminctl
-autologin set` cannot complete from SSH on this macOS (it records the user but leaves the
automatic-login credential stale, so the next boot stops at the login window); automatic login
for both the physical operator account and the guest qualification account was configured with a
founder-run script that verifies the password and writes the credential file directly. VM
ownership moved to the operator account with a KeepAlive Aqua LaunchAgent; a physical-host reboot
returned the operator console, started the guest unattended, and the guest rejoined the tailnet
within about two minutes, satisfying the keychain prerequisite above. A guest reboot then produced
the three verdicts the strengthened Mac lane requires. The standalone host lanes installed the
current stable release in the guest (doctor 18/18, identity lane clean), the OMP Sessions WebAPK
was installed for the guest origin, and the stable preflight reported `preflight-passed` from the
operator account with `OMP_STABLE_MAC_MODEL=VirtualMac2,1`. The only code change needed was the
Push lane's handset-model pin (#350). No campaign has run against the guest yet; the ledger rows
above remain bare-metal until a signed candidate passes with the guest named.

Tart 2.40.1 is maintained by OpenAI and distributed under the Fair Source
[Functional Source License 1.1, Apache-2.0 future license](https://github.com/openai/tart/blob/main/LICENSE)
(`FSL-1.1-ALv2`), not an unrestricted open-source license at publication. Its permitted purposes
explicitly include internal use; competing commercial virtualization offerings are restricted. Each
version becomes additionally available under Apache-2.0 on its second anniversary. This internal
qualification use does not bundle Tart into the gateway or change the gateway license.

**Consequences:** Guest reboot no longer interrupts sibling lanes or physical-host workers. Host
outage still interrupts all guests and the operator; this is isolation of campaign reboots, not high
availability. The retained guest consumes host memory and disk and must not be run concurrently by
two owners. Qualification now distinguishes physical and virtual Mac environments explicitly, while
ADR-030's supported platform families and evidence vocabulary otherwise remain unchanged. The new
target remains unqualified until a full signed-candidate campaign passes on it.

## ADR-034 — Request-started releases with one founder promotion decision

**Status:** Accepted — 2026-10-07

**Decision:** A green manually dispatched stock-OMP canary opens or reuses the exact bot-authored
tracking issue. Its title, not its body, selects the upstream version. Carrythrough supplies a
draft source PR restricted to the seven ORDER_SCOPE paths; the Studio release driver lands it
only with the complete required-check set and a pinned squash merge. Equal-baseline requests
are fixes-only releases and need no source order.

The release machine account signs tags and makes all automated writes with an isolated gh config.
Deterministic generators own release-specific text and version edits; workflows are no longer
per-release editing surfaces. The driver qualifies the signed candidate and checks the generated
approve tree locally. Only a merge by the founder with that exact tree permits stable signing.
Published-byte verification, rebuilt-digest equality, smoke with rebuilt stock OMP, and a recorded
PR complete the release. Slack receives read-only status, never a write token or approval control.

**Recovery:** Atomic state, a comment outbox and deterministic external identities reconcile
crashes without repeating accepted PR/tag/comment writes. Detached long steps retain the existing
release-host lease. A failed campaign stops without retry; a new green request after a main fix
uses the next prealpha only after the old owner is recovered. No automatic rollback, tag rewrite,
default-branch push, lease stealing or discarded failed receipt is permitted.

**Consequences:** One founder approve-PR merge replaces repetitive manual release mechanics, not
qualification gates. The bot, Studio account and integrated main code remain trusted release
authorities; required checks and founder/tree equality constrain unintended promotion. The driver
is cooperative single-host automation, not protection from a compromised operator or GitHub admin.

**Amendment — 2026-10-09:** Request upstream refreshes weekly on Mondays at 15:17 UTC, resolving
npm `latest` to an exact version. Scheduled runs skip successfully when the lock already equals
or exceeds that version or any open, non-PR, bot-authored `Upstream tracking: vX.Y.Z` issue exists,
and re-check that open-request guard immediately before filing after the canary. Manual dispatch
and equal-baseline fixes-only requests are unchanged. A separate issue-read-only post-canary gate
skips the unchanged filing job on a late duplicate, so the driver cannot renew that request. Issue-write jobs
still execute no repository or upstream code; the existing promotion and qualification gates remain.

See [Unattended release driver](RELEASE.md#unattended-release-driver) for installation and the
kill switch.

**Amendment — 2026-10-20 (explicit infrastructure retry):** A validated candidate-bound
`infrastructure-hold` job observation enters `infrastructure-held`, distinct from routine
promotion-policy holds and from `diagnostic-required`. It remains idle indefinitely, even if a
later observation passes, main moves, a new request arrives, or free inventory changes.
`retry-device-cloud --candidate <exact-tag> --job-attempt <current-attempt>` authorizes one worker
only after checking the held selection, immutable completed job, no pending intent/outbox,
no active candidate worker or stable publication, unchanged source/control-policy/Mac-host binding
from the completed worker's immutable specification (not the operator CLI environment),
eligible receipt (or effects-free preflight hold), and absent/exact-owned release-host lease.
It allocates nothing; the next tick launches the authorized job.
Both preflight- and receipt-scoped hold payloads persist that exact binding. Recomputed scope must
match: a preflight payload cannot authorize an eligible existing receipt as an effects-free start.

`campaignAttempt` defaults to zero. Original job identities stay unchanged at zero; each retry
has a new ordinal in its directory, tmux session, worktree and published campaign branch.
Completed results, start claims, logs, exit files and held-receipt snapshots are not overwritten.
An immutable specification is only launch preparation, not a start claim. If tmux fails after it
is written, replay launches into the same directory with the same host and source/policy binding
only when both the worker claim and tmux session are absent; it does not consume another ordinal.
Allocation holds archive the sanitized failed receipt in their completed job directory before
the working receipt advances. Ordinary and missing-worker failures retain the existing
diagnostic/new-request/next-prealpha policy. This exception never makes infrastructure a
qualification pass and grants no automatic retries or lease takeover.

**Amendment — 2026-11-06 (failed-campaign settlement from owner proof):** Lanes type the failures
they observe. A device-cloud journey failure on a recorded session is `journey_failed` at its
target's `*_verified` step, a retained-record audit verdict is `audit_failed` at `records_audited`,
and the Windows physical client's navigation or page-load failure is `navigation_failed` at
`pixel_verified`; none may carry `operation: unknown`. An untyped error stays
`unclassified_failure` with unknown disposition at the phase its lane last checkpointed while it
owned effects.

Containment may settle an `unknown` failure, or a `confirmed` failure of a lane owning outside
resources (Windows, device cloud, background Push, readiness), only from that lane's own cleanup,
passed for the same epoch with a residue sweep: zero `omp-winqual-` instances, firewall groups and
tailnet nodes, plus a verified Pixel baseline once Windows held the Pixel; every recorded cloud
session ended and audited and zero active vendor sessions for the attempt; a verified Pixel
baseline after background Push; an owner-bound `restored` readiness record. Absent, failed,
inconclusive or epoch-mismatched proof leaves the mutation unresolved, and sweeps never change a
cleanup verdict. The installed driver re-derives this proof before its existing bounded
self-clear, which keeps every other condition: no live probe, retry, waiver, gate change, lease
takeover or new authority path. A foreign owner, live worker or receipt digest mismatch still
refuses. Failed campaigns whose owners prove no residue no longer wait on a maintainer; receipts
written before the sweeps, and any unproven residue, keep the maintainer stop. Confirmed failures of
those lanes now also need the sweep before retirement; retry eligibility is unchanged because it
admits only effect-free infrastructure and collateral failures.

## ADR-035 — Advisory Percy review of capability-free serialized fixtures

**Status:** Accepted

**Date:** 2026-10-20

**Context:** BrowserStack's open-source sponsorship includes Percy Professional, Automate Mobile
and Live until 2027-10-20. Visual rendering, functional browser behavior and signed-candidate
qualification are different evidence. Percy uploads serialized DOM and resources, not only pixels;
even the fixture's synthetic capability-shaped canaries must not cross that boundary.

**Decision:** Add a bounded, test-time, advisory Percy lane over six authored synthetic states at
390×844, 810×1080 and 1280×800 (18 unique snapshots). No production source, runtime dependency,
external runtime asset or qualified-platform claim changes. Extract the deterministic README
fixture without changing its defaults. Use the installed `@percy/dom` serializer with the SDK's
options, then scan its HTML and every serialized resource using closure-owned exact/segment/escape
canary checks and the capability/identifier scanners. Recheck the exact SDK POST in memory. A hit
or SDK warning refuses the POST before submission, without repeating source data in diagnostics.
Keep Percy JavaScript rendering off and discovery restricted to the fixture host and installed Chromium.

CLI diagnostics are classified on every line of both streams. Percy uploads redacted CLI logs
with every build; disabling CI-log collection does not disable CLI-log upload. Upload mode must
first exercise the identical 18 states against the installed native-Node testing host, without
a real token or vendor effects, then scan the exact redacted non-`ci` logger records that form
`clilogs`, including metadata. A private pipe supplies one ephemeral synthetic authority, and its
retained fixture guard plus both leak scanners must accept the real run and reject a planted
SDK-log canary. The audit is bounded to five minutes and never calls `sendBuildLogs`; ordinary
and README fixture defaults remain random and unchanged. Local mode does not start the audit.

Local validation invokes no Percy and supplies no token. Upload mode requires credentials, a
healthy server, all 18 submissions and a finalized build; it cannot silently no-op or fall back.
CI always validates locally on fixed GitHub-hosted Ubuntu. Only same-repository PRs, main pushes
and GitHub-hosted manual dispatches may upload; forks and every gateway-ci dispatch are explicitly
local-only and receive no Percy secret. The token belongs only to the upload step. Failures are
visible but the status is advisory, never a required merge or release gate.

Vendor roles stay distinct: **Percy** is advisory visual review; **TestingBot** is the release
`deviceCloud` vendor; **Automate** is the `deviceCloud` fallback under the separate ADR-032
amendment; **Live** is manual review of capability-free fixtures only, never a production gateway.
This decision does not implement or change device-cloud routing, tunnels, receipts or qualification.

**Consequences:** Maintainers choose Percy renderers and approve intentional baseline changes;
no automatic approval is allowed. First-service acceptance requires an observed 18-snapshot build
and a deliberate CSS perturbation producing a reviewable diff. Local proofs alone do not establish
an upload. No traces, recordings, raw SDK diagnostics or Percy output are committed or uploaded as
CI artifacts. Closed-set reconstructed diagnostic codes and numeric validation summaries may be
retained for seven days; raw CLI streams remain prohibited. Review capture-tool pins with baselines. Review sponsorship renewal on 2027-09-20,
before expiry on 2027-10-20; if uploads end, update credentials, CI expectations and attribution
together. Operational setup and exact scope are in [BrowserStack](BROWSERSTACK.md).

---

## ADR-036 — Federated dashboard origins through browser-direct CORS

**Status:** Accepted; exact creation routes and dashboard creation trust added by ADR-043; fleet notification grant routes and the coordinator's fleet pushes added by [ADR-048](#adr-048--fleet-notifications-through-the-home-gateway-as-coordinator)

**Date:** 2026-10-22

**Context:** An operator running OMP across multiple workstations on the same tailnet wants one installed **OMP Sessions** PWA to list and open sessions across those hosts without switching apps or copying links. A server-side gateway proxy or fleet aggregator is incompatible with the Tailscale Serve trust model: each gateway authenticates the caller from the local Serve identity headers on its loopback listener and cannot impersonate the user's tailnet identity to another node or trust a forwarded `Tailscale-User-Login` header.

**Decision:** Support opt-in browser-direct federation across at most 8 total sources (`local` plus up to 7 configured `fleet.targets` on the dashboard gateway, and up to 8 `http.trustedDashboardOrigins` on each target gateway):

- The hosting gateway serves `GET /api/v1/client-config` (`Cache-Control: no-store`, same-origin only; `403` when an `Origin` header is present and differs from `http.publicOrigin`; `404` on older gateways) returning `{ version: 1, local, targets, speech }` projected from named fields only.
- A target gateway admits cross-origin requests only when the request `Origin` header is an exact match in `http.trustedDashboardOrigins` (canonical `URL.origin` spelling; `https:` in `tailscale-serve` mode, loopback `http://127.0.0.1:<port>` or `http://[::1]:<port>` allowed only in `dev-localhost` mode; never `*`, `null`, or `http.publicOrigin`).
- Exact-origin admission is an explicit browser trust decision distinct from Tailscale authentication: a remote gateway that lists an origin in `http.trustedDashboardOrigins` trusts JavaScript served by that dashboard origin to read its session metadata and request View or Control capabilities using the viewer's own authorized Tailscale identity; when that target opts into ADR-043 creation, it also trusts those dashboards to create processes from its administrator-approved profiles. Normal target-gateway authorization (loopback peer, TUN-mode Serve check, second-hop refusal, `auth.allowedLogins`, rate limits, and generation/freshness revalidation) still runs on every request.
- The cross-origin surface is restricted to `GET /api/v1/sessions`, `POST /api/v1/sessions/:instanceId/launch`, `GET /api/v1/session-creation-options`, `POST /api/v1/session-creations`, `GET /api/v1/session-creations/:operationId` (exact lowercase UUIDv4), and `OPTIONS` preflight on those exact paths. `/api/v1/events`, `/api/v1/push/*`, `/api/v1/client-config`, `/api/v1/health`, and static assets never receive CORS headers. Admitted responses add `Access-Control-Allow-Origin: <exact origin>` and `Vary: Origin` (never `Access-Control-Allow-Credentials`), including problem responses (`400`/`403`/`404`/`409`/`413`/`415`/`429`/`500`/`503`) so the browser can distinguish `403` authorization denial from network/CORS failure. Cross-origin launch and creation POSTs require `Origin` in `http.trustedDashboardOrigins`, `Sec-Fetch-Site` absent or in `{same-site, cross-site}` (`none` and `same-origin` rejected on the cross-origin path), and exact `Content-Type: application/json`; same-origin launch, creation, and push mutations retain `requestHasValidMutationContext`. Preflights are authenticated, route/method/header-specific, and consume no mutation tokens.
- Document HTML responses extend `Content-Security-Policy` `connect-src` with each configured `fleet.targets[].origin` (never `http.trustedDashboardOrigins`).
- The PWA keeps snapshot + SSE for `local` and polls each remote target's `GET /api/v1/sessions` every 10 seconds while visible (`mode: "cors"`, `credentials: "omit"`, `cache: "no-store"`, `redirect: "error"`), keys sessions in page memory by `SourceKey = id + "\0" + origin` (never sent on the wire), passes a source-bound `probeGateway` callback into the embedded client, and stores source-qualified triage records (`sourceId`, `sourceOrigin`) under `omp.sessions.held-asks.v2` and `omp.sessions.dismissed.v2`. Web Push, notifications, and app badges stay scoped to the home gateway only (one PWA per host for background alerts; no fleet push).
- Rolling back with `omp-gateway rollback` to a retained runtime older than `FLEET_CONFIG_SINCE_VERSION` (`0.8.0`) while `http.trustedDashboardOrigins`, `fleet`, or `speech` is authored writes the full authored document to `<configDir>/config.pre-rollback.json` (mode `0600`, atomic; refusing rollback if that file already exists) and rewrites `config.json` without those three keys before starting the older target. Upgrades and reinstalls preserve the keys verbatim.

**Consequences:** When `fleet.targets` and `http.trustedDashboardOrigins` are empty, the default single-host boundary and traffic profile are unchanged. Cold start of the installed PWA depends on the home gateway; if the home gateway is down while a remote host is up, the operator can open the remote gateway's Tailscale Serve origin directly. Removing an origin from `http.trustedDashboardOrigins` immediately blocks further cross-origin API requests from that dashboard (and a readable `403` disposes an active shell from that source in the dashboard), but neither kills a process already started through creation nor revokes an already issued OMP capability on the relay until the OMP host stops collaboration or rotates the generation.

---

## ADR-037 — Speech input: keyboard dictation baseline and opt-in browser speech recognition

**Status:** Accepted

**Date:** 2026-10-22

**Context:** Reported in [#380](https://github.com/carrythroughsystems/omp-session-gateway/issues/380). Users steering a session or answering a request in **Control** want voice input without weakening capability isolation, introducing a speech-to-text backend, or risking accidental submission of an unreviewed transcription. Unlike the Photo flow (where `<input type="file" capture="environment">` opens the OS camera sheet without script access, allowing `Permissions-Policy: camera=()`), in-page Web Speech API recognition (`SpeechRecognition` / `webkitSpeechRecognition`) requires document-level `Permissions-Policy: microphone=(self)` in browsers that gate speech recognition on the `microphone` policy feature. HTTP headers apply to the hosting document as a whole and cannot distinguish read-only **View** from writable **Control**.

**Decision:** Document OS keyboard dictation as the default zero-configuration path, and provide an opt-in in-page Web Speech recognizer gated by `speech.browserRecognition` (default `false`):

- When `speech.browserRecognition` is `false` (default), every response keeps `Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), bluetooth=()`, and no in-page microphone button is shown. OS keyboard dictation works under `microphone=()` because the operating system's keyboard handles audio capture outside page script and inserts text into the standard composer `<textarea>`.
- When `speech.browserRecognition` is `true`, only document HTML responses switch `Permissions-Policy` to `microphone=(self)` (keeping `camera=()` and all other directives unchanged); API, SSE, problem, and static asset responses keep `microphone=()`.
- Because document headers cannot distinguish **View** and **Control** components in the single-page app, **Control-only enforcement lives in the collaboration client**: the speech control renders and can start only when `browserRecognitionEnabled` is `true`, the client is in writable **Control** with a healthy connection, and `SpeechRecognition` or `webkitSpeechRecognition` is available. Switching or downgrading to **View**, losing connection health, hiding the page, or unmounting the shell aborts active recognition immediately.
- Speech recognition is a two-step draft flow: recognized text accumulates in a review panel until the user explicitly taps **Use text** to copy it into the composer, and **Use text** never submits the prompt (**Send** remains a separate explicit action).
- In a federated session ([ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)), the hosting home document's `speech.browserRecognition` setting and `Permissions-Policy` header are authoritative.

**Consequences:** No speech-to-text server, third-party script, API key, or audio persistence is added to the gateway or client, and no audio or unsubmitted draft crosses the gateway or the encrypted OMP relay before the user taps **Send**. When the opt-in in-page recognizer is used, the browser or OS speech implementation may transmit captured audio to its vendor speech service outside the encrypted OMP relay and before any prompt is sent; the UI shows an explicit disclosure before starting recognition, and no on-device recognition claim is made.

---

## ADR-038 — Tern is an execution environment, not an integration

**Status:** Accepted; only the blanket creation prohibition is superseded by [ADR-043](#adr-043--opt-in-tern-creation-with-omp-native-adoption)

**Date:** 2026-10-22

**Context:** Operators run interactive `omp` processes inside Tern panes, tabs, and windows (locally or on remote workstations) and expect those sessions to appear in **OMP Sessions**. Upstream `pi-wire` also ships a Tern Surface Protocol (`tsp.ts`) module. Adding a Tern-specific discovery adapter, calling a Tern API, or scraping terminal panes would duplicate mainline OMP's local registry and couple the gateway to terminal multiplexer internals.

**Decision:** Keep Tern an execution environment for stock OMP, not a discovery adapter or general control surface; ADR-043 permits only opt-in new-tab creation and inspect-metadata adoption:

- Session identity remains OMP's `instanceId` and `generation`, published to `~/.omp/run/collab-hosts` (or `~/.<PI_CONFIG_DIR>/run/collab-hosts`) whenever `collab.autoStart` is `view` or `control` ([ADR-028](#adr-028--consume-mainline-omp-discovery-and-resolve-capabilities-only-at-launch)).
- The gateway has no Tern discovery adapter or general Tern control API, reads no `tsp.ts` frames, and performs no terminal or pane scraping. Only ADR-043 may consume losslessly parsed local block/pane IDs and an `omp_session_file` basename for creation correlation, and whether the created local block's command has exited; these never replace gateway session identity, and no session file is opened.
- Multiple Tern windows or panes mirroring the same `omp` process share one OMP discovery entry and appear as one session row.
- A remote Tern pane running `omp` on another host is discovered by the gateway running as that user on that execution host (and accessed either on that host's PWA or via browser-direct federation under [ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)), never through local terminal inspection on the viewing machine.
- Launching **View** or **Control** from **OMP Sessions** always opens OMP's collaboration client in the browser; it never focuses, attaches to, or sends keystrokes to a native Tern pane.
- Without an authored `tern` section, `omp-gateway install`, `doctor`, discovery polling, and existing session launches have no Tern dependency; configured creation failures do not disable discovery or existing launches.

**Consequences:** Tern-hosted OMP continues through unchanged OMP-native discovery and launch; only explicitly configured creation uses the bounded ADR-043 CLI boundary. Native handoff remains out of scope: Android Tern 0.9.5 is upstream-blocked by its missing browser-invocable intent filter ([tern-sdk #143](https://github.com/stencil-hq/tern-sdk/issues/143)); desktop handoff is deferred. Support and qualification claims for Tern-hosted sessions follow the standard Tested / Supported / Qualified vocabulary ([ADR-030](#adr-030--claim-support-for-ci-tested-platform-families-separately-from-qualification)).

## ADR-039 — Session identity tiles with a self-hosted Nerd Font symbol subset

**Status:** Accepted; the light tile and the system-font rule for ordinary text are superseded by [ADR-049](#adr-049--signal-a-monochrome-system-in-which-color-is-state)

**Date:** 2026-10-24

**Context:** From OMP 18.8.1 a generated session title has the card form `<icon> <CODE>: <title>`, where `<icon>` is a Nerd Font Private Use Area glyph. Phones and Chrome on macOS have no font covering that range, so **OMP Sessions** rendered a tofu box before every title, while the operator's terminal (Tern, with a Nerd-patched face) drew the icon. The directory also packed host, uptime, state, project, and model into one no-wrap mono line, which truncated every field on a 412px phone. `BRANDING.md` required system font stacks only, a privacy rule written against remote webfont requests.

**Decision:**

- Vendor a Private Use Area-only subset of **Symbols Nerd Font Mono** (Nerd Fonts v3.5.1, MIT, with the icon-set attributions) under `apps/web/src/fonts/nerd-symbols/`, regenerated by `scripts/vendor-nerd-symbols.ts` from the SHA-256-pinned release archive. The build hashes each chunk into `/assets/` and appends one `@font-face` per chunk with its `unicode-range`, so a page downloads only the chunks whose glyphs it renders; the service worker caches those chunks on first use and never precaches them. No remote font request exists; `default-src 'self'` is unchanged. Ordinary text stays on system font stacks.
- Lift a title's leading icon into a session tile, as Tern does: a light tile holding the icon or a monogram, with the session state as a corner badge. Spoken names, the document title, and push notification bodies strip Private Use Area runs because those surfaces cannot load the font.
- Replace the single truncating detail line with a line of whole facts that wraps between facts, shows hosts only while several are in view, and omits a project that the title already names.

**Consequences:** Titles match what the operator sees in the terminal on every device; first paint of a title with an icon costs one 17–70 KB chunk, then nothing. The repository carries 1.3 MB of font chunks whose provenance, checksum, and licenses are recorded in `THIRD_PARTY_NOTICES.md`, `licenses/fonts/nerd-fonts/`, and the release SBOM. The transcript rendered by the pinned collaboration client keeps its own font stacks and is unchanged by this decision.

## ADR-040 — Motion on user transitions and genuine state changes

**Status:** Accepted (supersedes the "list re-renders animate nothing" rule of [ADR-027](#adr-027--ship-the-couch-flow-visual-system-with-a-settings-sheet-and-a-precached-client) and the corresponding `BRANDING.md` motion rule)

**Date:** 2026-10-24

**Context:** ADR-027 forbade motion on list re-renders because the directory rebuilds every row on every SSE upsert, and an entrance animation attached to a row class would replay during routine metadata refreshes. The product bar has moved: OMP Sessions is a consumer-grade companion held to Family's standard of simplicity, fluidity, and delight, Android-first on the Pixel 10 Pro, with Material motion and the same anatomy on desktop. Static swaps between the directory and a session, and rows that jump when a session changes group, read as "digital whiplash" against that bar.

**Decision:**

- Motion runs only on user-initiated transitions and genuine state changes, never on routine refreshes. `render()` computes a structural signature (ordered groups, each session's source, instance, generation, tile state, and ask request) before touching the DOM; a render whose signature is unchanged — a `lastSeenAt` or uptime tick — commits without a transition. The first populated render and the first render after returning from a session settle in place.
- Same-document View Transitions carry the motion. Three typed transitions: `forward` (directory → session: the directory column slides out, the shell slides in, and the tapped row's tile morphs into the header tile), `back` (the reverse, the header tile returning to its row), and `list` (rows slide between groups, entering rows rise in, leaving rows fade out, the heading cross-fades between `Sessions` and `Needs you`, and the Hide/Undo toast rises). Rows receive opaque inline transition names only for the duration of a list transition; the tapped tile receives its name only for the navigation. Material 3 emphasized curves, 200–400 ms, no overshoot; a pressed tile settles to 0.94.
- The update callback is the single DOM commit with or without motion, so an unsupported browser, a hidden page, an open dialog, or `prefers-reduced-motion` (Android's "Remove animations") produces exactly the same DOM without any animation. Renders that arrive while a navigation transition runs wait for it to finish, because a rebuilt list would destroy the travelling tile and skip the transition.
- A row keeps its tile, title, and facts while its session opens; only text-only actions swap their label to `Opening…`.
- Shell-to-shell launches (Control upgrade, Next), bfcache resumes, disposal, and authorization withdrawal restore or replace the shell without motion.

**Consequences:** The directory and the session read as one continuous space; a request that arrives moves its row into the queue instead of teleporting. A refresh builds the next list off-document and keeps the live rows when their markup already matches, preserving focus and presses without masking changes made by launch actions. The visual lane keeps reduced motion and its zero-running-animations guard; the browser lane runs with motion live and `apps/web/e2e/motion.e2e.ts` proves which changes animate and which do not. Later layers (the tray system, first-run guidance, the all-clear moment) build on the same gate and tokens.

---

## ADR-041 — One native tray system

**Status:** Accepted; supersedes ADR-027's Settings-sheet presentation and the Hide/Undo toast
presentation in ADR-026/ADR-040. Notification, local-routing and capability semantics are unchanged.
The floating presentation and tone are restated by
[ADR-049](#adr-049--signal-a-monochrome-system-in-which-color-is-state).

**Date:** 2026-10-24

**Context:** Settings, Troubleshooting, local Undo and hero alternates used unrelated secondary
surfaces. Opening a request displaced the directory before the operator could answer a small Ask.
Family's gradual-revelation rules call for one focused topic/action, a concise title and leading
Close/Back control, context-aware theme, and visibly different heights between successive panels.

**Decision:**

- One `#tray` native dialog and plain DOM module own a stack of at most three panels. Modal flows
  use `showModal()`, body scroll lock, native focus containment/return, and heading focus on swaps.
  `cancel` pops a child or closes the root; no tray `pushState` competes with Android close requests.
  Root backdrop coordinates cover browsers without `closedby`. Grip-only captured-pointer dragging
  starts after 4px and dismisses past the smaller of 96px or 25% of tray height.
- Measure panel heights in pixels and transition with ADR-040's emphasized medium token; if adjacent
  panels are within 24px, enlarge the incoming panel. Outgoing content is inert and aria-hidden
  during its short fade/0.96 scale. Safe areas, 48px controls, contained scrolling and visual-viewport
  sizing apply on phone and desktop. Reduced motion opens, closes, swaps and promotes instantly.
  Class-driven exit retains modality until transition end or a timeout calls native `close()`.
- Background alerts owns the existing seven-state toggle, enabled-only Alert detail row and build
  footer; the child radios apply immediately and return. Reuse the same notification elements.
  Troubleshooting is one content panel. Hero Options opens This request with immediate Hold and
  View transcript choices, not another confirmation.
- Hide opens the same host through non-modal `show()`, `role=status` and polite live announcement.
  A compact tile, two-line copy and filled Undo row replaces modal header/grip anatomy; no countdown.
  Its five-second timer pauses for hover/focus. Generation-bound Undo and persistent Show all keep
  the existing bounded device-local records; a superseding tray cancels the old timer.
- Open request on the hero, Then and held rows opens compact metadata/Connecting immediately and
  runs the ordinary validated launch. Mount the existing pinned client and shell inside a roughly
  72%-visual-viewport tray. The tray's single header contains Close, session tile/title, connection
  dot and icon-only Expand. Hide the inner shell bar and flatten its frame only while in the tray;
  promotion restores the shell bar and moves the same connection indicator back into it.
  Expand or tapping its title grows to full viewport with the long token,
  then reparents the same shell into the body and pushes `/client/` with the directory entry's
  restore state beneath it, exactly like a full launch, so system back returns to the directory.
  No second React root, capability or relay socket; no draft loss. Full-screen working View retains ADR-040.
- Close restores the cached directory and disposes synchronously. Presentation is carried with
  the validated attempt, live shell and memory-only bfcache intent. Pagehide/cancellation invalidate
  late mounts and promotions. Resume revalidates and reacquires rather than retaining a capability.
  A successor inherits its live predecessor's presentation at mount; panel replacement cancels
  old growth callbacks and restores that panel's own layout. Cancelling an unmounted request
  immediately dismisses its compact modal without overriding the caller's directory status.
  Resume relinquishes foreground ownership if a launch, shell, tray or selection change intervenes
  during refresh. Request close returns focus by source/instance to its request action (preserved
  across refreshed row nodes), or to the directory heading when that action is no longer available.
  No document view transition runs while a tray is open.

**Consequences:** Secondary surfaces share anatomy, motion and accessibility. Request handling can
stay in context, with deliberate expansion for longer work. The module never owns bearer secrets;
CSP, protocol, client embed contract, local record formats and dependencies remain unchanged.
Browser tests exercise root/socket/draft identity, native cancel, nested focus/inertness, transient
timing, recovery and capability sinks; the 18-state visual harness serializes the same native host.

---

## ADR-042 — First-run trays and one all-clear arrival

**Status:** Accepted; the mark and its colors are restated by [ADR-049](#adr-049--signal-a-monochrome-system-in-which-color-is-state)

**Date:** 2026-10-24

**Context:** A fresh device needs to understand the connection, optional background alerts, and
the difference between watching and controlling without learning a new navigation surface.
Answering the last request deserves one quiet acknowledgement, not decoration on every refresh.
ADR-040 already owns motion gating and tokens; ADR-041 already owns native tray anatomy.

**Decision:**

- Introduce three neutral trays on the existing host: **Connected**, **Background alerts**,
  **View or Control**. Connected reuses the 32px masthead mark and current host/session facts,
  plus the capability-on-explicit-action promise. Alerts moves the existing `#alerts-panel`,
  never duplicates the toggle or notification state machine. Not now advances without enabling.
  The final step explains View's read-only boundary and Control's explicit-tap launch.
- Start only after the first authoritative directory render on a visible `/` entry with no
  active tray or launch. Never start on `/client/`, while loading, or over another surface.
  Next/Done and leading Skip/Back controls have 48px targets. Distinct content heights, grip,
  neutral tone, native close requests and heading focus use ADR-041 unchanged. Resume preloads
  detached Back destinations; native Back/Esc pops, or skips at Connected, without history entries.
  If consecutive platform requests become non-cancelable, the host preserves the popped stack
  and restores native modality after the browser's forced close instead of skipping the flow.
- Persist only `{ version: 1, step: "alerts" | "modes" | "done", updatedAt: ISO }` at
  `omp.sessions.first-run.v1`, bounded to 128 characters and containing no identifiers.
  Missing starts Connected; Back to Connected removes the record. Done and skip both write done.
  Corrupt, oversized, unsupported or inaccessible records count as done. Storage failure never
  blocks use; the current document still remembers that it started the flow.
- Only a same-scope signature change from a nonempty waiting/held queue to zero attention, with
  complete host coverage and ADR-040's `motionAllowed()` gate, marks `.all-clear-summary` with
  `data-arrived="true"` inside the list transition. The emerald ring expands from zero to 2.5×
  and fades over the long token; the title rises 4px and fades over medium; copy follows 60ms
  later, all with emphasized deceleration. No fresh-load, scope-change or routine-refresh
  arrival. Returning from a session compares the cached signature, so only clearance while away
  arrives; cached rows lose prior arrival markers before detaching.
- The session shell mirrors this acknowledgement once when its triage bar switches to
  **Answered — all clear**: a leading inline SVG check draws with stroke-dashoffset over medium.
  Neither effect loops. Reduced motion is instant; fresh visual states have no running arrivals.

**Consequences:** New users get a short, resumable explanation without new permission behavior,
navigation machinery, assets or telemetry. The only new persisted state is a bounded step and
timestamp. Capabilities remain memory-only; CSP, daemon, protocol, pinned client and fonts do not
change. Unit/browser tests cover record bounds, native close/resume, the real alerts control,
scope/signature arrival gates and capability sinks. Existing visual zero-animation guards stay
unchanged.

---

## ADR-043 — Opt-in Tern creation with OMP-native adoption

**Status:** Accepted; narrowly supersedes [ADR-038](#adr-038--tern-is-an-execution-environment-not-an-integration)'s blanket creation prohibition and extends [ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors)'s exact CORS surface. OMP identity, terminal-independent discovery, mirroring, and the no-native-handoff boundary remain unchanged.

**Date:** 2026-10-24

**Context:** Operators want to start a new interactive `omp` session in Tern from **OMP Sessions** on their phone or browser, see join and reconnect progress on large transcripts, and optionally prepare a first-task draft while the session starts — without terminal scraping or command injection. Probes of Tern `0.9.5` established three constraints:

1. **Desktop CLI correlation:** On macOS (`tern 0.9.5`, build `2863c37`), `tern new tab --json --keep-open --cwd <dir> -- <argv…>` opens a tab in the first window's shown session and prints `{"block": <uint64>}`; `tern inspect --json` returns `sessions[].tabs[].blocks[]` and `panes[]` where a block's `id` equals its pane's `pane` (observed `317827580031` on both), and `omp_session_file` is the absolute OMP session JSONL path whose basename (`<ISO-timestamp>_<sessionId>.jsonl`) contains the `<sessionId>` token that OMP publishes in `OmpHostSnapshot.sessionId`. Remote-host panes carry a host tag at bit 56 or above, so numeric IDs must be decoded losslessly without `Number` conversion and remote-tagged IDs rejected for local adoption.
2. **Native handoff blocker:** On Android 17 (Pixel 10 Pro, `so.stencil.tern` `0.9.5`, `versionCode 905`), `dumpsys package` and `pm get-app-links` show only `MAIN` + `LAUNCHER` on `StencilActivity` — no `VIEW` or `BROWSABLE` intent filter, URL scheme, or App Links ([tern-sdk #143](https://github.com/stencil-hq/tern-sdk/issues/143)) — while desktop `tern://` registers a pairing-link viewer without documented session-routing semantics. Same-device native **Open in Tern** handoff is therefore upstream-blocked on Android and deferred on desktop.
3. **Operational safety and trust:** A tab receipt does not prove that OMP published a controllable collaboration host, and an interrupted HTTP request or daemon restart during spawn has an uncertain outcome that must never auto-retry into a duplicate process. Cross-origin creation also grants trusted dashboard origins a stronger privilege than listing sessions or launching an existing room.

**Decision:** Permit one opt-in creation adapter on the execution host where OMP runs, governed by these invariants:

- **Opt-in host configuration (`config.json` → `tern`):** Absent by default (`not_configured`); an authored `"tern": {}` is preserved verbatim and reports `configuration_unavailable`. Runs only on the execution host as the OMP OS user. Bounded to 32 KiB (within the 64 KiB config limit), 1–16 `projects`, 1–8 canonical `realpath` `workingCopies` per project, and 1–8 `profiles` (IDs match `^[a-z][a-z0-9-]{0,31}$` without reserving `local`; labels use fleet normalization: NFC, control/bidi characters stripped, trimmed, 1–64 code points). Each profile defines an absolute executable in `argv[0]` (1–32 literal strings, at most 4,096 bytes for `argv[0]`, 1,024 bytes per remaining argument, and 8 KiB total) and an explicit `env` map (1–16 entries matching `^[A-Z_][A-Z0-9_]{0,63}$`, at most 1,024 bytes per value and 8 KiB total, with required absolute `HOME` and non-empty all-absolute `PATH`) that forms the entire Tern CLI child environment without merging `process.env`. Unknown keys and partial objects missing `executable`, `projects`, or `profiles` fail closed. The browser sends only configured `projectId`, `workingCopyId`, and `profileId` — never executables, paths, arguments, environment variables, or task text.
- **Bounded Tern CLI boundary (`apps/gateway/src/tern-cli.ts`):** Without `tern.window`, invokes only `[executable, "new", "tab", "--json", "--keep-open", "--cwd", path, "--", ...profile.argv]` (8 KiB / 10 s) and `[executable, "inspect", "--json"]` (1 MiB / 5 s); the window amendment below adds only an explicit selector, and the keep-awake amendment one `keep-awake` call for the created block. Runs without a shell, one subprocess at a time, killing and reaping the child on timeout, overflow, or cancellation.
  The lossless tokenizer allows inspection nesting to depth 512 (root depth 0) and bounds unused
  strings only by the 1 MiB document size. The unchanged 50,000-value cap can still reject very
  large windows; `omp_session_file` keeps its separate 4,096 UTF-8 byte cap. Receipt and ledger
  tokenization keep the 8,192-byte string and depth-32 limits.
  The tokenizer parses unsigned 64-bit integer lexemes via `BigInt` into decimal strings without `Number` conversion, rejects remote host tags at bit 56 or above, requires an exact 1:1 match between the returned `block`, `sessions[].tabs[].blocks[].id`, and `panes[].pane`, and extracts only the basename of `omp_session_file` in memory without opening, stating, or reading the JSONL file. Never fall back to focus, order, cwd, title, program, or PID; never read `tsp.ts` frames or terminal content; never invoke `tern events`, focus, attach, or inject keystrokes.
- **OMP-native adoption (`apps/gateway/src/omp-registry.ts`, `tern-creation.ts`):** OMP retains session identity (`instanceId`, `generation`), discovery ownership, collaboration controller, wire protocol, and relay. Before spawning, the service captures baseline instance IDs, session IDs, and local block IDs within a 10-second preflight budget. After a confirmed new block, it subscribes to stripped poller observation batches (`subscribeObservations`) and requests a discovery round started after the spawn (`refreshForAdoption`). Adoption requires a post-spawn discovery round, excludes baseline instance and session IDs, requires snapshot and publication timestamps no earlier than `launching`, matches a complete maximal `[A-Za-z0-9-]+` `sessionId` token in the `omp_session_file` basename (minus `.jsonl`), requires a single unique `instanceId`/`generation` binding, and verifies `registry.authorizeLaunch(instanceId, generation, "control")` before persisting `ready`.
- **HTTP, CORS, and rate-limit contract:** Expose only authenticated `GET /api/v1/session-creation-options` (64 KiB), `POST /api/v1/session-creations` (4 KiB request, 2 KiB receipt), and `GET /api/v1/session-creations/:operationId` (exact lowercase UUIDv4, 2 KiB), plus their authenticated `OPTIONS` preflights under `corsRouteMethod`. Same-origin POSTs require `requestHasValidMutationContext`; cross-origin POSTs require `requestHasTrustedDashboardContext` with exact `Content-Type: application/json`. Options carry a per-daemon-lifetime UUIDv4 `revision` and choice IDs/labels only; status and problem bodies never echo paths, argv, env, or raw CLI output. A third per-identity limiter key (`creation`, 20/min, total key capacity `Math.max(3, identityCapacity * 3)`) charges only genuinely new admissions after idempotency lookup. All responses are `no-store`, and `client-config` v1 is unchanged.
- **Durable ledger, state machine, and crash recovery (`<stateDir>/session-creations.json`):** Version 1, private mode (`0600` / owner ACL), at most 64 records, 512 KiB, 24-hour retention from acceptance, one nonterminal operation globally (`429 creation_busy`, no queue), and a 110-second total deadline. Every state transition (`accepted → launching → awaiting_omp → ready | started_unavailable | failed | outcome_unknown`) is written, fsynced, atomically published, and directory-synced before exposure or `Bun.spawn`. Idempotency and status ownership are scoped to normalized authorized identity (lowercased, trimmed NFC Tailscale login) + `clientOperationId` (not `Origin`): identical replay returns `200` with current state; changed payload (including `revision`) returns `409 operation_conflict`; unknown, expired, or other-identity operations return `404`. Startup and shutdown classify nonterminal records conservatively (`accepted → failed/interrupted`, `launching → outcome_unknown/interrupted`, `awaiting_omp → started_unavailable/interrupted`) and never resume execution or automatically re-spawn. Corrupt or unwritable ledgers fail closed (`503 ledger_unavailable`) without overwriting the file or impairing existing session discovery and launch.
- **Browser wizard, watching lifecycle, and volatile first-task draft:** **New session** runs in the native tray via `replace()` with an optional `TrayPanel.onBack` callback (invoked by the leading Back control and native cancel before popping the stack): Host (skipped with one source) → Project → Working copy (skipped when one) → Profile → **Create session** review (**Create and open Control** + optional **First task** textarea bounded to 8,000 Unicode code points / 32 KiB) → **Starting session** progress. The browser polls status serially at 1-second intervals for at most 120 seconds. Closing, backgrounding, scope change, competing launch/tray, or authorization loss stops browser watching without cancelling the daemon operation; one paused in-memory intent supports manual **Check creation** (status `GET` or identical `POST` replay when the acknowledgement was lost, never a new UUID). On `ready`, the app refreshes that source, verifies the exact `instanceId`, `generation`, and Control, closes the wizard, and runs the ordinary full-screen `launch()`. The volatile draft holder bound to `{source, instanceId, generation}` is drained once by `CollabEmbedOptions.takeInitialPromptDraft()` into an empty ordinary Composer only in live writable Control with a healthy relay, no active Ask, and no photo draft or pending send — never auto-sent and never persisted. `localStorage` key `omp.sessions.creation-prefs.v1` (at most 8 source-qualified records, 16 KiB) stores only choice IDs and `updatedAt`.
- **Embedded snapshot progress:** `CollabEmbedState.loading: { received: number; total: number } | null` forwards snapshot counters only (`null` when no client exists or loading finishes). `renderConnectionState` displays `Joining session… 43%` before first live and `Reconnecting… 43%` after an earlier live connection, flooring and clamping to 0–100%, omitting the percentage for zero/invalid totals, preserving forbidden/ended/outage priority, and updating the DOM only when the copy changes.

**Consequences:**

- **Trust change:** Enabling `tern` on a target host grants every origin in `http.trustedDashboardOrigins` permission to start approved OMP profiles under the caller's allowlisted Tailscale identity. Removing a dashboard origin blocks further cross-origin API requests immediately, but does not stop an accepted creation, kill a running OMP process, or revoke an already-issued relay capability.
- **Limitations:** Without `tern.window`, `tern new tab` retains the CLI's default window selection (normally the first window); the amendment below permits a configured window slot, not a stable window identity. `tern new tab` opens its tab in the Tern session the selected window shows, and under Tern remoting a window can show a remote host's session. A creation there would start the command on that host and, because the gateway refuses remote-tagged block IDs for local adoption, end `outcome_unknown`. Creation into a remote session was not probed ([2026-11-24 Tern 0.9.33 observation](COMPATIBILITY.md#tern-0933-creation-re-baseline-observation)), and no guard refuses such a window ([#671](https://github.com/carrythroughsystems/omp-session-gateway/issues/671) tracks one); operators must keep the selected window on a local session during creation. `profile.env` must not carry `TERN_PANE`, `TERN_WINDOW_KEY`, `TERN_DAEMON_SOCKET`, or `TERN_CONFIG_DIR`, and the gateway does not reject them: `TERN_PANE` and `TERN_WINDOW_KEY` choose the window when no `--window` is given, so without `tern.window` they replace Tern's default window, and `TERN_DAEMON_SOCKET` and `TERN_CONFIG_DIR` choose Tern's session daemon and state directory, which a `tern.window` slot does not override. Creation passes `--keep-open`. On Tern `0.9.33` a block whose program exits non-zero stays in its tab even without the flag; the flag also keeps a block whose program exits with status `0`, so the tab of an OMP session that was quit stays until the operator closes it. Creation never passes `--end-on-success`, with which a status-`0` exit ends the whole Tern session holding the tab (the session the selected window shows), not just the tab. `profile.env` supplies only the Tern CLI child's environment and is not assumed to cross Tern's GUI-server RPC boundary into the pane; the Tern pane's OMP environment must already publish into the directory configured in `omp.discoveryDir` with `collab.autoStart = control`. Absent `tern` preserves zero Tern dependency (18 base `doctor` checks); when `tern` is authored, `doctor` adds `ternAvailable` to verify runtime paths, window-scoped `inspect --json` when configured, and ledger readability without starting OMP. Native **Open in Tern** handoff remains out of scope: Android Tern `0.9.5` is upstream-blocked ([tern-sdk #143](https://github.com/stencil-hq/tern-sdk/issues/143)) and desktop handoff is deferred. Existing Tested / Supported / Qualified claims and upstream pins remain unchanged.
- **Upgrade and rollback:** `omp-gateway install` preserves authored `tern` verbatim. Every managed `rollback` or `rollback --to` conservatively disables creation via `projectPreTernConfig` (composed with `projectPreFleetConfig` for targets `< 0.8.0`), saving the full authored config to private `<configDir>/config.pre-rollback.json` first (refusing overwrite if that backup exists) while preserving `<stateDir>/session-creations.json` and leaving running Tern tabs and OMP processes untouched. Re-enabling creation requires explicit operator restoration on a compatible runtime. See [Operations](OPERATIONS.md#opt-in-tern-session-creation), [Protocol](PROTOCOL.md#session-creation-state-machine), and [Upgrade and rollback](UPGRADE_ROLLBACK.md#tern-creation-on-every-managed-rollback).

### 2026-11-07 amendment — administrator-selected Tern window slots

Read-only probes of the installed macOS Tern `0.9.12` (`e498b49`) on both execution
hosts confirmed the version. Installed help accepts `--window KEY` on every command.
On the two-window MacBook, `inspect --json --window KEY` scopes **both** `sessions[]`
and `panes[]`; `clients[].window` reports the slot. Unknown keys make `inspect` and
`ls` exit `1` with no stdout, rather than falling back. Inspection of three existing
OMP panes in the first window reconfirmed exact block/pane ID equality and nonempty
`omp_session_file` metadata; the sanitized fixture retains this structure, not private
values. These are read-only compatibility observations, not an effectful two-window
creation smoke or release qualification.

- `tern` accepts exactly `executable`, `projects`, `profiles`, and optional `window`.
  The selector is a string matching `^(?:|[2-9]|[1-9][0-9]{1,2})$`: `""` selects the
  first window; `"2"` through `"999"` select the corresponding slots. Absence preserves
  existing argv byte-for-byte, with no `--window` added.
- When present, create argv is `[executable, "new", "tab", "--window", KEY, "--json",
  "--keep-open", "--cwd", path, "--", ...profile.argv]`. Every availability, baseline,
  adoption, and doctor inspect uses `[executable, "inspect", "--json", "--window", KEY]`.
  The key, including `""`, is one literal argv element. No shell or inherited selector
  supplies the binding.
- The pre-spawn baseline proves that the selected slot exists at that instant. Failure
  takes the existing `failed/preflight_failed` path without spawning; an availability
  failure remains `tern_unavailable`. Once spawn begins, nonzero exit or ambiguity stays
  `outcome_unknown`; no retry, selector removal, or fallback is permitted. If the window
  closes after a confirmed block, failed inspections lead to `started_unavailable` at the
  existing deadline, never a respawn. Browser cancellation remains watch-only.
- Slots are **not stable identities**: closing or reconnecting windows can reassign them,
  including between baseline and spawn. The gateway cannot detect that reassignment.
  Operators must verify the intended slot and keep its window stable during creation.
  No browser picker, window management, plugin, focus, input, or native handoff is added.
- Install/upgrade preserves `tern.window` verbatim. Managed rollback still removes `tern`
  wholesale; the retained `v0.9.1` parser rejects `window` before projection and accepts the
  Tern-free projected document. Restoring a selector requires a window-capable runtime.
  Window keys, paths, and CLI output never enter gateway logs or diagnostics.

### 2026-11-24 amendment — detect an exited creation command

On macOS, Tern `0.9.33` (`3a79092`) reported `exited: null` on a running block in
`sessions[].tabs[].blocks[]` and an integer after the command ended: `0` for success,
`1` for failure, and `127` for a missing executable. `live` remained true on kept-open
blocks after exit. Creation retains `--keep-open`, so the operator can read the tab.

Only adoption asks for the exit fact, and only for the local block ID from its tab
receipt. When exactly one block matches, an integer `exited` lexeme means the command
ended. The adapter does not interpret, retain, log, or send the exit status value.
It does not consult `exited` on any other block or on any pane. An absent, null, or
unrecognized field is not evidence of exit: adoption continues as before, including
its normal timeout, rather than failing creations if Tern changes this field.

An observed exit ends adoption as `started_unavailable` / `command_exited` **before**
the gateway tries to match an OMP host in that iteration. The latest OMP observation
can be one poll round older than this inspection; a host that published and whose
command has since exited must not be handed to the browser as `ready`.

- A v0.12.0 PWA rejects the unknown status error and shows **Stopped watching** with
  “The host response was lost.” It already has the operation ID: **Check creation**
  retries only the status GET and pauses again on the same response, never replaying
  the create POST. Check the kept-open tab or use an updated PWA.
- A v0.12.x runtime rejects a ledger containing `command_exited` before it can prune
  expired records. Creation stays `ledger_unavailable`; with `tern` configured,
  `doctor` reports `ternAvailable: false`. Managed rollback disables creation but
  keeps the ledger. Before re-enabling creation on the older runtime, follow
  [Tern creation on every managed rollback](UPGRADE_ROLLBACK.md#tern-creation-on-every-managed-rollback).

### 2026-12-29 amendment — keep created tabs awake

Tern `1.0.6` turned **Hibernate idle panes** on by default on macOS and Linux. After 60 idle
minutes in a hidden or unfocused pane, Tern stops a program it can resume, such as OMP, and starts
it again only when someone returns to that pane in Tern. The stopped OMP process no longer
publishes, so its session leaves the directory, and the gateway has no way to wake it
([observation](COMPATIBILITY.md#tern-107-hibernation-observation)).

- After committing the created block's ID (`awaiting_omp`), the gateway runs
  `[executable, "keep-awake", block, "on"]` once (8 KiB / 5 s). With `tern.window` set, the argv is
  `[executable, "keep-awake", "--window", KEY, block, "on"]`. This sets Tern's own per-pane
  exemption from idle hibernation.
- The only target is the local block ID from the gateway's own receipt. The gateway never exempts
  another block, never removes an exemption, never hibernates or wakes a pane, and never changes a
  Tern setting. Sessions started by hand in Tern keep following the operator's setting.
- A refusal or timeout does not change the creation's state. The daemon logs
  `tern.keep_awake_refused` without fields. A `tern` that predates the command refuses it, so
  `tern.executable` must be the build that is running.
- An exempt OMP process keeps its memory until it exits, its tab is closed, or an operator runs
  `tern keep-awake BLOCK off`. An explicit `tern hibernate` still stops it.

## ADR-044 — Bounded automatic infrastructure recovery on the same candidate

**Status:** Accepted — 2026-10-25. Supersedes ADR-034's manual-only retry rule for new-format
campaigns; historical device-cloud holds retain their explicit manual recovery contract.

**Decision:** The stable driver automatically schedules at most two retries of evidence-backed,
fully contained infrastructure failures. `campaignAttempt` is the sole budget: 0, 1, 2. A
persisted `retry-pending` plan waits 60 seconds then 120 seconds before launching its reserved
next ordinal; executed-attempt state advances only at job creation/reconciliation, not scheduling.
Closed root/collateral classifications, agreeing observed exit/result/receipt/outcome evidence,
current cleanup and reconciled allocation outcomes are required. Unknown, mixed, product,
harness, collateral-only, dirty and exhausted failures enter `diagnostic-required`; a raw timeout
or exit 143 never establishes infrastructure attribution.

Every attempt binds the same candidate tag, source/archive digest, predecessor, orchestrator,
authority policy and retained Mac. Completed job/result/exit/original-outcome/log bytes and an
immutable exact receipt snapshot bind the next plan. Receiptless preflight retries require an
explicit digest-bound effect-free predecessor outcome, never a fresh unbound attempt 1 or 2.
Standalone read-only preflight is restricted to attempt 0; both forms of retry consume their
predecessor authority before renewed admission within the campaign command.
For receipt retries, shared orchestrator eligibility determines a nonempty exact set of failed or
pending lanes; passed qualification proofs remain unchanged, failed resource owners use fresh
epochs, readiness repeats, and the old authorization is durably consumed before admission.
Automatic retries retain the exact release-host owner and reacquire its OS lock; they never clear,
replace or steal the lease. A live/foreign worker or owner and any approval/publication block
advancement. The spec-only failed-launch path reuses its ordinal; a worker start claim forbids
relaunch regardless of tmux availability.

The existing intent and announcement outbox reconcile scheduling, launch and comments after
crashes. Public comments expose only closed classes/reasons/lane names and numeric attempt,
timing and delay data, not raw errors, addresses, notification metadata or provider responses.
The `retry-device-cloud` command remains legacy-only and cannot reset or bypass this budget.
Only retiring the candidate through the existing successful-request/source-fix path resets it.

**Consequences:** Infrastructure interruptions need not burn a new prealpha, without weakening
product assertions, deadlines, signing/provenance, approval, publication or smoke gates. Receipt
schema 3 remains additive and old receipts remain readable, but missing new evidence is
non-retryable. Rollout requires a drained reviewed driver re-pin and a new candidate containing
the execution/outcome implementation; rollback must first drain new-format work. Offline tests
are not claims of a successful real-rig retry or qualification.

---

## ADR-045 — CI-only browser retries with closed flake evidence

**Status:** Accepted

**Date:** 2026-10-25

**Context:** Prepare PRs encountered unrelated browser harness races and an unreproduced Firefox
navigation timeout. Bounded CI retries must not hide persistent regressions, weaken timing/product
assertions, or turn unrestricted Playwright diagnostics into capability-bearing artifacts.

**Decision:**

- Both non-visual Playwright configurations retry once only when `CI` is exactly `"true"` or
  `"1"`; all other values retain zero retries. Workers, projects, assertions and deadlines stay
  unchanged. A retry pass is reported as flaky; exhausted retries still fail.
- Alongside the line reporter, retain only a closed, versioned report of run/attempt, actual
  tested SHA, lane/project, repository location, location/project-derived identity, expected
  status, attempt ordinal/status/duration and independently derived final outcome. Never copy titles, errors, output, attachments,
  source excerpts, URLs or fixture values. Disable automatic trace/video/screenshot capture.
  Required reporting failure cannot produce a green CI run; existing test failure exits survive.
- Both browser jobs always summarize counts/locations and upload only that JSON for 14 days.
  Weekly/manual maintenance evaluates the preceding seven days: at most 1% flaky logical
  executions per lane/project and no test/project flaky more than twice. Retries count as one
  execution; skipped cases do not dilute it. Validate GitHub run/attempt and tested-subject
  binding, identify the cohort by the workflow-revision reporter marker, and fail coverage on
  missing or invalid reporter-enabled evidence rather than inventing zero flakes. Format/marker
  2 begins this closed outcome/coverage contract; version-1 revisions remain historical pre-v2
  evidence, while unknown future versions fail closed. Empty/all-unexecuted reports are not coverage.
  A cancelled job or selective rerun without that browser job owes no new report. Fleet dispatch
  targets may differ from workflow head only when the workflow pins/verifies the target and
  attempt-specific validation steps succeeded; retain that exact target in the report.
- E2e readiness observes application state, not response `.finished`, request-finished events
  or `networkidle`. `waitForResponse()` is reserved for explicit HTTP-contract assertions.
  Startup-retry tests install/freeze their clock before navigation; intentional post-navigation
  lifecycle advances remain in place.
- Every prepare PR executes its own exact-subject required checks, including version-only bumps.
  Reuse dependency/browser caches, never main's green outcomes.

**Consequences:** Browser flakiness becomes visible and bounded without altering product behavior
or signed-release gates. Maintenance is not a substitute for required PR checks or exact physical
qualification. Clean and retried browser evidence remain distinct under ADR-030; no historical
or emulated result acquires a new qualification claim.

---

## ADR-046 — Bun 1.4.4 toolchain and release runtime floor

**Status:** Accepted; amends only the Bun prerequisite in ADR-028.
The Bun pin is amended by [ADR-050](#adr-050--bun-145-toolchain-and-release-runtime-floor).

**Date:** 2026-10-30

**Context:** Stock OMP `>=18.13.3` requires `engines.bun >=1.4.4` and exits at startup under an
older runtime. The scheduled upstream canary has been red since 2026-10-28
([#343](https://github.com/carrythroughsystems/omp-session-gateway/issues/343)).
Bun 1.4.4, released 2026-10-22, is also the patched version for:

- [GHSA-663w-cv8g-jj2p](https://github.com/oven-sh/bun/security/advisories/GHSA-663w-cv8g-jj2p),
  **CVE-2026-111497**: an out-of-bounds write in the bundled brotli decoder.
- [GHSA-cf8x-9m69-3gg3](https://github.com/oven-sh/bun/security/advisories/GHSA-cf8x-9m69-3gg3):
  HTTP/3 QPACK amplification causing memory exhaustion and CPU stalls.
- [GHSA-26q8-h657-pf84](https://github.com/oven-sh/bun/security/advisories/GHSA-26q8-h657-pf84):
  trust in compromised eMudhra/emSign intermediates. **CVE-2026-91403** is the cross-ecosystem
  identifier for that compromise, not a Bun-assigned CVE.

In the default gateway topology, untrusted brotli decoding and HTTP/3 QPACK are not reachable:
the loopback HTTP/1.1 listener does not enable HTTP/3, doctor fetches its own health/origin or
uses a relay-health HEAD, and Web Push's `node:https` transport does not auto-decompress.
The compromised trust store is reachable in principle through outbound Web Push and doctor's
HTTPS checks. A network-path attacker with a compromised intermediate could impersonate those
servers, but encrypted, VAPID-signed push payloads bound the impact to endpoint metadata,
delivery disruption and forged service status (including subscription pruning); doctor's result
is diagnostic, not authorization. Operator-time dependency downloads also consume the trust store.

**Decision:** Pin the repository toolchain and Bun types to **1.4.4**, with `package.json`
`packageManager` as the runtime source of truth. Derive release-driver checks, persistent Bun
paths and release archive metadata from that pin; next archives declare **Bun `>=1.4.4`**.
Check every workflow's `setup-bun` version and explicit Bun-version assertion against the pin.
This moves Bun only, not the exact OMP baseline or the vendored client's provenance.

**Consequences:**

- The next release must requalify every lane under Bun 1.4.4. Published **v0.9.0** retains its
  Bun **1.4.0** qualification; its receipt, generated claim blocks and historical evidence are
  unchanged. CI and realpath regression tests are not a substitute for that release qualification.
- Prepare the Studio `gwops` checksum-verified lane toolchain and regenerate the installed driver
  plist from its template while drained. Satisfy retained-Mac, Linux and Windows runtimes from the
  current lock/pins before admitting the next campaign; the published-byte smoke creates the
  persistent `~/.local/lib/omp-session-gateway/bun/v1.4.4/bun`.
- `install` writes the service definition with the Bun executable running that command. Installing
  under Bun 1.4.4 therefore re-points the service to that persistent Bun path.
- `rollback` changes the gateway payload, not Bun: it keeps the Bun running the rollback command,
  so a retained predecessor then runs on 1.4.4. It does not restore the predecessor's old Bun or
  transfer its earlier qualification to this runtime.

---

## ADR-047 — Publication records follow main without changing release authority

**Status:** Accepted

**Date:** 2026-10-30

**Context:** v0.9.0's record conflicted with site edits after approval, while the pinned driver's
control comparison rejected legitimate newer controls on main. Its preparation date also
misdated a smoke completed three days later.

**Decision:** Generate record PRs on current main. Regenerate a BEHIND or conflicting record as
one bot-authored, bot-signed commit, replacing only the owned branch with an old-head force lease,
not an update-branch merge. Use GitHub's `mergeable: false` or `mergeable_state: dirty` as conflict
evidence; unknown mergeability waits. Replacement heads need fresh strict checks and the existing
stale-merge-intent re-plan. Record authority requires the generated record path allowlist and
unchanged controls between the PR merge base and head; prepare/approve retain the pinned-checkout
comparison. Treat current main as data: run the installed generator in-process without installing
or executing the record checkout's code. Before reading content, require every release input to be
a regular file at its exact canonical checkout path, including consumed changelog fragments; reject
a symlinked `changelog.d` and limit writes/deletions to verified paths.
Adopt a pushed branch without a checkout until regeneration
is required. The smoke worker writes `completedAt`; finish-smoke requires and persists that exact
timestamp as `smokedAt`, whose UTC date records completion rather than the next tick's observation.

**Consequences:** Main can move after approval and stable signing without preventing the final
record of immutable release evidence. A record cannot change controls, install new driver policy,
or expand qualification. Source-keyed detached worktrees retain crash checkpoints without
rewriting previous worktrees. No legacy date fallback is needed: the installed driver is closed
and the state parser permits historical closed states without a smoke timestamp.
Current CI checks historical generator fixtures and live claim coherence, not live generated-byte
equality against main's generator. New marker/schema or coherence requirements may still reject an
older installed renderer. Preserve the gates and reconcile manually under the pinned policy, rather
than executing main's code or upgrading the driver during a pending release.

---

## ADR-048 — Fleet notifications through the home gateway as coordinator

**Status:** Accepted; narrowly supersedes the home-only Web Push scoping in the 2026-10-22
amendment of [ADR-017](#adr-017--deliver-actionable-attention-through-metadata-only-web-push) and
in [ADR-036](#adr-036--federated-dashboard-origins-through-browser-direct-cors), and extends
ADR-036's exact CORS surface with three grant routes. Browser-direct View, Control, and creation,
the capability rules, and Push v2 are unchanged.

**Date:** 2026-11-07

**Context:** One installed **OMP Sessions** PWA lists and opens sessions on up to 8 sources
browser-direct (ADR-036), but background alerts reach it only for the gateway that served it.
Operators want one opt-in that alerts for selected hosts, including on a locked phone where the
platform permits. Each gateway authenticates the browser from its own Tailscale Serve identity; a
trusted dashboard origin grants no machine permission, and no daemon may present the user's identity
to another. A Web Push subscription is bound to one VAPID application-server key, so one
subscription cannot receive pushes signed by several hosts' keys. Capabilities and session content
never enter push. Operators commonly pair an always-on desktop with laptops that sleep.

**Decision:**

- **Transport.** The gateway serving the installed PWA (the *home*) is that installation's sole
  notification coordinator. It keeps its one VAPID key, `push-state.json`, and existing
  subscriptions, and it sends every push. For each remote source an owner enables, the coordinator
  pulls bounded attention metadata from that source over one authenticated machine stream. The
  coordinator never proxies View, Control, launch, or creation; those stay browser-direct.
- **Opt-in on both sides.** On the coordinator, `notifications.sources` lists the `fleet.targets`
  ids eligible for fleet alerts. On a source, `notifications.coordinators` lists `{ id, origin }`
  peers; each origin must also be in `http.trustedDashboardOrigins`. Neither side alone grants
  anything, and a trusted dashboard origin alone still grants no machine access.
- **Grants.** One grant per owner and source, created browser-direct in three steps:
  1. The page asks its home (same-origin, owner-authenticated) to create a pending grant. The home
     generates a UUIDv4 `grantId` and a 256-bit secret, stores both privately, and returns `grantId`
     and `verifier = base64url(SHA-256("omp-fleet-grant-v1" ‖ 0x00 ‖ grantId ‖ 0x00 ‖ secret))`.
  2. The page posts `{ grantId, verifier }` to the source cross-origin. The source authenticates the
     owner from its own Serve identity, requires the exact request `Origin` to be a configured
     coordinator, and stores `{ grantId, coordinator, owner, verifier, expiresAt }` with a 30-day
     expiry. The secret never leaves the coordinator; the source holds only the verifier.
  3. The page activates the grant at home. The coordinator verifies it by opening the feed and
     waiting up to 5 seconds for the first snapshot: a rejected credential answers
     `409 grant_rejected` and an unreachable source `503 source_unreachable`, and only a verified
     grant is kept. A grant needs at least one stored push subscription of the same owner. A
     grant is bound to the source origin it was created for; changing that target's configured
     origin invalidates it.

  While a device has the source selected, the page renews the grant at the source (cross-origin,
  owner-authenticated) whenever the coordinator reports expiry within 10 days; renewal is also the
  direct authorization check when another device of the same owner enables the source. The
  coordinator's status lists each source's state, this device's selection, the owner's `grantId`,
  and the reported expiry, so any device of the owner can renew or revoke after a reload. An expired
  grant stops the feed until renewed. Revocation by the owner (both sides), the source
  administrator (removing the coordinator, its trusted origin, or the login), the coordinator
  administrator (removing the source), or expiry closes live feeds at once; deleting the record is
  the persisted revocation. A source answers revocation with `204` whether or not the grant exists,
  so the route reveals nothing.
- **Feed.** `GET /api/v1/notification-feed` on the source is the only route a grant credential
  reaches. It never receives CORS headers and refuses any request carrying `Origin` or a
  `Sec-Fetch-*` header. It requires the loopback-peer, Serve-only topology with no second-hop
  evidence, ignores Tailscale identity headers, and authenticates only
  `Authorization: Bearer <grantId>.<secret>` against the stored verifier in constant time. Each
  connection, and each event, rechecks that the coordinator is still configured and trusted, the
  owner is still allowlisted, and the grant is unexpired. The response is Server-Sent Events: a
  `snapshot` first (owner digest, grant expiry, sessions), then `upsert`, `remove`, and `stop`
  events, with heartbeats and a bounded queue whose overflow closes the stream; a reconnect starts
  from a fresh snapshot. A source sends its snapshot only after its own discovery has completed a
  round, so a restarting source never presents an empty directory as authoritative; until then the
  stream carries heartbeats only. The owner digest is
  `base64url(SHA-256("omp-fleet-owner-v1" ‖ 0x00 ‖ coordinatorOrigin ‖ 0x00 ‖ login))`, so it cannot
  correlate an owner across coordinators. The projection is explicit: `instanceId`, `generation`,
  and a `requestId` only for a Control-capable waiting session. Titles, working directories,
  models, timestamps, previews, option counts, and capabilities are never projected. Stops are
  live-only and never appear in a snapshot, so a reconnect cannot invent one.
- **Fan-out.** A *fleet recipient* is an existing push subscription that opted into fleet delivery
  with a selection of remote sources. A remote event reaches a recipient only when the recipient's
  owner equals the grant owner (checked against the feed's owner digest), that owner is still
  allowlisted at the coordinator, the recipient selected the source, and the grant is active.
  Local sessions keep reaching every subscribed recipient.
- **Envelope.** Fleet recipients receive Push v3 for every message, local and remote; legacy
  recipients keep strict Push v2 byte-for-byte. v3 has `attention`, `activity_stop`, and `clear`
  (now carrying `generation`). Every v3 message carries `seq: { epoch, n }` and
  `badge: { count, complete }`. `epoch` is persisted by the coordinator and advances at every start
  to `max(previous + 1, current Unix time in seconds)`, so even a recreated state file yields a newer
  epoch; `n` is one coordinator-wide counter within the epoch, so a recipient that is re-created or
  re-enrolled never restarts below what its device already saw. A remote message names its source by
  *binding*, the first 22 characters of
  `base64url(SHA-256("omp-fleet-binding-v1" ‖ 0x00 ‖ id ‖ 0x00 ‖ origin))`; a local
  message omits it. A binding is an identifier, not an authenticator, and changing a source's origin
  changes it. A remote alert's body is exactly the source's configured label, ` · `, and the session
  suffix: the coordinator checks every payload against its configuration before sending, and the
  worker's parser, which has no configuration, rejects any body not shaped as a label and that suffix.
- **Ordering.** The coordinator's receipt order defines `n`; no cross-host wall clock orders
  anything. The worker keeps bounded, durable IndexedDB state: request tombstones retained for 30
  minutes (longer than the 5-minute push TTL), per-session watermarks within an epoch, the highest
  epoch seen, the badge's `seq`, and a count of pushes received. It drops a message from an older
  epoch; a `clear` records a tombstone and closes only its exact source, instance, and request; an
  `attention` is dropped when its request is tombstoned or its session has a newer applied message;
  a stop is dropped when its session has a newer applied message or a displayed attention; a badge
  applies only with a newer `seq`. An attention that replaces a stop, or an older request whose
  clear has not arrived, alerts again; a duplicate does not. The coordinator persists, per recipient,
  the identifiers of asks it has alerted and not yet cleared (binding, instance, generation, request;
  at most 256). After a coordinator restart, once each selected source has reported or 30 seconds
  pass, it sends exact clears for outstanding asks that are resolved, belong to a source that is now
  unauthorized, removed, re-pointed, or deselected, and attentions for asks it has not alerted;
  a stale source keeps its outstanding asks. After a source reconnect it diffs the new snapshot the
  same way. Neither path emits a stop; the amendment below defines the once-only local re-alert
  when the home gateway's memory-only registry is reconstructed. Opening the app reconciles from fresh
  snapshots of each source, but the page first captures the worker's push count: only alerts whose
  session received no push since then may be closed, and the reconciled badge applies only if no
  push arrived at all (the 2026-11-09 amendment below moves its count into the worker). These rules
  live in one pure reducer in `packages/protocol` with shared test vectors, used by the worker and
  the qualification harness.
- **Coverage and badges.** Each selected source is `current`, `stale`, `unauthorized`,
  `unsupported`, or `pending`; unselected sources are excluded. *Notifications enabled* (permission
  and subscription) is reported separately from *All selected hosts covered* (every selected
  source current). The badge counts known pending Control-capable asks, including a stale source's
  last-known asks as the worker knows them (2026-11-09 amendment); a zero count with incomplete
  coverage shows the platform's badge flag instead of clearing. Fleet "All clear" needs every
  selected source current and an empty reconciled set. A stale source keeps its last-known alerts.
  When a grant becomes unauthorized or its source leaves the configuration, the coordinator clears
  that source's alerts for the owner's devices and reports the source as unauthorized, never as
  empty.
  A source answering 404 (`unsupported`) has its alerts cleared like a removed source.
- **Detail.** The coordinator applies detail before transport. In v3, Private shows fixed titles and
  no body. Session and Preview show, for a remote session, the target's configured label and a
  six-character opaque session suffix, never a title, working-directory label, preview, or path,
  which the feed cannot carry anyway. A local session keeps the existing Push v2 Session detail
  prefixed with `fleet.label`, because the coordinator observes it directly; Preview falls back to
  Session for every fleet alert.
- **Taps.** Attention notification data carries version, type, the optional binding, `instanceId`,
  and `requestId`; stop data carries `generation` in place of the request. A remote route adds
  `&source=<binding>`. The page
  recomputes bindings from its client configuration; an unmatched binding shows the expired notice
  and issues no capability. Otherwise the page fetches a fresh snapshot from that exact source,
  checks generation, request, `inputRequired`, and access, and uses that source's ordinary launch
  broker. A stop tap opens View only.
- **Bounds.** At most 7 remote sources, 8 subscriptions, one feed per active grant, 32 grants at a
  coordinator, 16 grants at a source, 256 queued feed events, 256 outstanding asks per recipient (at
  capacity a further attention is not sent, so every sent alert stays clearable; the badge still
  counts it),
  2,048 records per worker map (a flood of more distinct cleared requests within 30 minutes evicts
  the oldest tombstones), a badge count up to 8,000, 8 concurrent push sends, and 256 queued
  deliveries, where overflow drops attention and stops but never a clear. Feed
  reconnects back off from 1 second to 5 minutes with ±20 % jitter; an authorization or unsupported
  answer backs off for 5 minutes. Coordinator pulls ignore proxy environment variables, so the
  credential only travels to the configured origin, and support archives exclude both state files.
- **Persistence.** The coordinator's `<stateDir>/fleet-notifications.json` holds the epoch,
  grants with their secrets, and per recipient (keyed by the SHA-256 of its endpoint) the selected
  sources and the outstanding ask identifiers above; the source's
  `<stateDir>/notification-grants.json` holds verifiers. Both are private, atomic, versioned, and
  fail closed when corrupt. Neither holds titles, paths, previews, or capabilities.
  `push-state.json`, its VAPID key, the memory-only session registry, and capability handling are
  unchanged.
- **Versioning, migration, and rollback.** An existing subscription stays Push v2 home-only until
  the page confirms that the active worker supports v3 and the user enables remote sources. Fleet
  APIs are new routes, so an older gateway answers 404 and the page shows the source as
  unsupported. A v3 worker in fleet mode still renders Push v2 messages as local alerts (tombstone
  checked, badge count ignored), so a rollback keeps local alerts; the page returns the worker to
  legacy mode once the coordinator stops offering fleet. Rolling back to a runtime older than
  0.10.0 removes `notifications` from the active configuration through the existing private
  pre-rollback backup and keeps both state files for a later re-upgrade.

**Rejected alternatives:**

- *Direct per-host subscriptions* (one service-worker registration per source at the PWA origin,
  each subscribed with its host's own key, each host pushing directly). It removes the grant
  credential and the coordinator dependency, but an installed iPhone Home Screen app with several
  push-subscribed registrations is unproven on the available rigs; proving it needs a new billed
  device-cloud journey on a custom candidate build. Every release would also requalify several
  worker lifecycles in the Pixel and iPhone lanes, and the shared badge would need cross-worker
  locking among several writers. Bounded result (2026-11-07): the packet's Android spike was not
  run, with the founder's approval, because an Android-only result could not select this
  alternative while the iPhone half stays unprovable within a bounded spike.
- *Source-initiated forwarding.* It still needs snapshot reconciliation and adds source-side
  retry, queue, and restart state. One pulled stream provides both the snapshot and live events.
- A mesh, leader election, automatic coordinator failover, and VAPID key sharing are out of scope.

**Consequences:**

- Fleet alerts depend on the coordinator. While the home is asleep or down, no fleet alert is sent,
  and a sleeping phone cannot learn that; the next foreground reconciliation shows stale coverage.
  Install the PWA from an always-on gateway and list laptops as its sources. To move the home,
  install from the new origin, enable alerts there, and disable alerts in the old installation,
  which would otherwise keep sending its own local alerts.
- A source that names a coordinator trusts it with the session identifiers and ask states of
  enrolled owners. The credential reaches no other route. Revocation stops new sends at once;
  pushes already accepted by a push service cannot be recalled.
- WebKit may count clears, which display nothing, against its silent-push allowance, as it already
  could for Push v2 clears. Delivery stays best effort; a lost clear leaves its alert until the
  next reconciliation or a newer request replaces it.
- An unchanged request cleared after deauthorization or an unsupported source cannot re-alert within
  its 30-minute worker tombstone, even after access recovers.
- If an authorization clear fails and the coordinator restarts while its source is unreachable, the
  alert may remain until the source becomes reachable, is deselected, or its grant expires.
- A foreground reconciliation's badge holds only until the next push. A push generated before the
  page's snapshots but delivered after them, or an older reconciliation from a second window, can
  show its older count until the next push or reconciliation; alerts themselves are unaffected.

### 2026-11-08 amendment — once-only local re-alert after a home restart

**Founder decision:** [#605](https://github.com/carrythroughsystems/omp-session-gateway/issues/605).
Document the observed behavior rather than persist the session registry or infer continuity from
OMP's boolean `inputRequired`. OMP exposes no durable ask identity; while the gateway is down an
old ask can resolve and a genuinely new ask can appear on the same session and generation.

After a home-gateway (coordinator) restart, exact clears still remove asks resolved meanwhile.
Each still-pending local ask receives a fresh request ID. Its old request is exactly cleared and
one new alert replaces it: never two concurrent alerts for the session, and no further re-alert
on the next reconciliation. Still-pending asks from remote sources that did not restart keep their
request identity and are not repeated. A new local identity must not be silently mapped back to the
old one, which could suppress a genuinely new ask. Source restarts have the same local-registry
identity limitation on that source.

This clarifies the restart contract without changing product bytes, durable state schemas,
capability boundaries, or the memory-only registry invariant. The physical Push lane proves the
resolved-remote exact clear and local replacement-once; deterministic coordinator tests separately
prove a still-pending remote request is not repeated across a home restart.

### 2026-11-08 amendment — pace pushes to one subscription

**Founder decision (2026-11-08).** Mitigate an observed loss rather than wait for its cause. On the
physical Android Push rig (Pixel, Chrome WebAPK), the home coordinator sent a local and a remote
attention to one subscription about 25 ms apart. GcmService acknowledged and broadcast both to
Chrome at high priority, but the service worker reduced only one; the other never entered its
reducer. That was 1 miss in 8 development runs with the diagnostics armed (3 in 11 overall). Whether
Chrome or the worker dropped it is unknown.

`PushService` now sends to one subscription endpoint one push at a time, in call order, each
starting at least `PUSH_ENDPOINT_SPACING_MS` (1 s) after the previous send to that endpoint settled.
This covers Push v2 and v3 alike. The wait happens before a send slot is taken. When its turn comes,
a waiting push is rechecked: fleet sends against owner, selection, grant and expiry; Push v2 sends
against the live subscription record (so an unsubscribe, eviction or renewal during the wait wins)
and, for an activity stop, against its registry marker. A skipped push never reached the push
service and releases the subscription without a gap. While pacing is on, the coordinator launches
one delivery per endpoint at a time and serves other queued endpoints first, so a burst to one
device does not occupy its eight-delivery window. Wire bytes, sequences, retries and capability
boundaries are unchanged.

Consequences: a burst to one device drains about one push per second. A coordinator restart's exact
clears, or a flood bounded by the 256-entry queue, can take that many seconds to reach one phone.
Push v2 keeps each session's pushes in order across devices, so a backlog on one device can hold
back that session's next push to another; with more than eight busy fleet endpoints, a ninth waits
for a window entry. Ordinary asks and clears are seconds apart, so they rarely wait. If the loss
persists with pacing, the physical lane's held-observer counts (push entry versus reduction)
identify which side drops it.

### 2026-11-09 amendment — the worker counts an unreachable source's asks

**Founder decision (2026-11-09):** fix
[#598](https://github.com/carrythroughsystems/omp-session-gateway/issues/598) and the fresh-open
count in one package. The page used to count a source it could not refresh from its own retained
snapshot. That view could predate a clear the phone had already received, so an answered ask was
counted again while its host was unreachable; a freshly opened app had no view at all and showed
the plain marker instead of that host's count.

The worker now keeps one pending ask per source session in its durable state, bounded at 2,048
request keys (oldest dropped first). A Push v3 attention that passes the epoch and per-session order
checks records its request unless it is tombstoned; every exact clear, v3 or v2, removes its
request; Push v2 attentions and stops leave the map alone. A reconcile replaces a fresh source's
entries, except an ask an attention recorded after `asOf`, and never records a tombstoned request;
an ignored duplicate push records nothing, so it never shields a snapshot's ask. The page posts
`counted` (local plus selected `current` or `stale` bindings) and `complete` instead of a count. If
no push arrived since `asOf`, the worker sets the badge to the known asks of `counted` sources. The
page keeps no ask state.

The map is valid only while its `asksReceived` equals the worker's `received`. An older worker
carries both fields through its spreads but advances `received` on every push, so after a downgrade
during which any push arrived the map reads as empty until pushes and fresh snapshots rebuild it. A
record saved before the map existed reads the same way.

Consequences: receipt order still decides between a snapshot and a later push, so a delayed older
attention takes its session's entry until its successor clear or attention arrives, as its alert
does. A lost push leaves the count stale until that source's next fresh snapshot, as a lost clear
leaves its alert. After a downgrade with reconciles but no push, an older worker's reconcile can
leave a resolved ask in the map until that source's next fresh snapshot. A failed IndexedDB write
keeps the existing in-memory fallback. Push bytes, the coordinator, and capability boundaries are
unchanged.

---

## ADR-049 — Signal: a monochrome system in which color is state

**Status:** Accepted; supersedes the visual system of
[ADR-027](#adr-027--ship-the-couch-flow-visual-system-with-a-settings-sheet-and-a-precached-client)
(palette, masthead, bordered cards), the light session tile and the "ordinary text stays on system
font stacks" rule of
[ADR-039](#adr-039--session-identity-tiles-with-a-self-hosted-nerd-font-symbol-subset), the
edge-attached tray presentation of [ADR-041](#adr-041--one-native-tray-system), and the 32px
first-run mark of [ADR-042](#adr-042--first-run-trays-and-one-all-clear-arrival). Tray behavior,
motion gating, first-run sequencing, the all-clear arrival, and every capability, notification,
and protocol rule are unchanged.

**Date:** 2026-11-09

**Context:** **OMP Sessions** answers one question on a phone — does anything need you? — but it
read as an infrastructure dashboard. The masthead spent a third of the screen on a tracked
uppercase eyebrow and a second row of tools; every object was a bordered box; white monogram tiles
outshone the request they sat beside; emerald meant live, link, focus, selected, primary, and
brand at once, so it meant nothing; text glyphs stood in for icons and changed shape with the
platform font; and the mark read as two letters. The identity was dark-only and its text face was
whatever the device supplied. The founder chose the "Signal" direction, the "Portal" mark, a
theme that follows the system, and one coherent change across the PWA, icons, site, artwork, and
media (2026-11-09).

**Decision:**

- **Color is state.** The chassis is monochrome. Green means live, amber means your turn, red
  means denied; `docs/BRANDING.md` lists exactly what each may touch. Neutral primary actions,
  focus, links, selection, and switches are ink. Faults that ask nothing of the operator —
  offline, tailnet, desktop, gateway, reconnecting, a failed non-authorization launch — lose their
  amber and carry no color: the page loses its green instead. Only a denial is red. No state
  depends on hue alone: filled is active, a ring is at rest, a dashed tile is a cached row.
- **The theme is the system's.** One stylesheet declares dark tokens and overrides them under
  `prefers-color-scheme: light`; there is no toggle and no stored preference. The pinned client
  writes its resolved theme to `data-theme` on the root, so the light block yields to
  `data-theme="dark"` and the two can never disagree where that attribute is pinned. The document
  declares both schemes and two `theme-color` values; the manifest keeps its one dark splash
  color. README media and the visual lane are pinned to dark; the browser lanes pin dark and
  `apps/web/e2e/theme.e2e.ts` proves light and a scheme change without reload.
- **Type is Geist.** `scripts/vendor-geist.ts` subsets the upright, italic, and mono variable
  faces from the SHA-256-pinned upstream release (OFL-1.1, no reserved font name) into
  `apps/web/src/fonts/geist/` with a manifest of digests. The build emits content-hashed files
  and `@font-face` rules; the two upright faces (58 KB) join the precached shell and are
  preloaded, the italic is cached on first use, and `font-display: swap` keeps text visible. A
  tray is sized in script, so it re-measures when a face arrives late. Mono is reserved for
  identifiers. The site and the exported artwork load the same vendored files, which retires
  Space Grotesk, JetBrains Mono, and the artwork's Google Fonts request. No remote font request
  exists anywhere; `default-src 'self'` is unchanged.
- **The mark is "Portal"**, an arch with a live dot inside it. Every raster icon, the artwork,
  and a new monochrome notification badge (`badge-96.png`, white on transparent, because Android
  draws the badge as a status-bar silhouette) render from committed sources through
  `bun run media:brand` on a virtual origin with no network, and `assets/artwork.json` records
  source, input, and output digests for the coherence test.
- **Structure.** One toolbar row replaces the eyebrow and tool row. One elevated card holds the
  request that needs you; every other session is a plain row. Trays float inside every edge with
  no border. Session tiles are neutral so the state badge is the only color on a row. Icons are
  drawn by `apps/web/src/icons.ts`. Labels are sentence case.
- **The embedded client is themed from outside.** No vendored file changes. The gateway sets the
  client's `--gateway-*` palette and the tokens embedded mode leaves on standalone values on its
  own shell element, inserts the client stylesheet ahead of its own so its rules win every tie
  against the client's global reset, and gives the request card one measure at every width. The
  client's text face becomes Geist; its mono stack stays its own, because tool output needs
  box-drawing and block glyphs at one advance width that a latin subset cannot supply. Gateway
  token names are disjoint from the client's.

**Consequences:** State is legible at a glance and without color vision; the request that needs
the operator is the only elevated, colored object on the page. The light scheme is new surface
area that every later change must consider, and the visual lane's dark baseline does not cover it.
First paint costs two preloaded font files once, then nothing; a device that cannot fetch them
renders the system fallback. The stylesheet relies on `:has()` for two refinements (the mark's
dot and the first-run primary action), which degrade to the default presentation. The Percy
baseline, README media, site, and social card all change together with this decision. The
collaboration client's transcript rendering, the tray module's behavior, the motion gate, and
every security invariant are untouched.

---

## ADR-050 — Bun 1.4.5 toolchain and release runtime floor

**Status:** Accepted; amends the Bun pin in
[ADR-046](#adr-046--bun-144-toolchain-and-release-runtime-floor)

**Date:** 2026-11-24

**Context:** The founder chose to keep the release runtime on Bun's latest stable release,
[Bun 1.4.5](https://bun.com/blog/bun-v1.4.5), published 2026-11-19. Bun describes it as a security
release that updates lsquic, c-ares, SQLite, llhttp and BoringSSL, with fixes for HTTP/3, TLS and
DNS. The affected surfaces it lists include HTTP/1.1, `Bun.serve`, `fetch`, `node:https` and
`node:zlib`, which the gateway uses; HTTP/3 is not enabled on the loopback listener. The notes name
no advisory identifiers, and no defect observed in 1.4.4 prompted the move.

**Decision:** Pin the development and release toolchains, Bun types, CI setups and version checks,
and qualification runtimes to **1.4.5**. `package.json` `packageManager` remains the source of truth
for the release builder and driver. Update the generated locks, upstream and Windows qualification
pins (including the Windows archive digest), and Studio LaunchAgent template. The engineering OMP
baseline and embedded client provenance do not change.

**Consequences:**

- The v0.13.0 archive's `engines.bun` and `release-info.json` runtime declare **Bun `>=1.4.5`**,
  so installing it needs Bun 1.4.5 or newer. Qualify every lane on the exact 1.4.5 pin before
  promotion. Published v0.12.0 keeps its Bun 1.4.4 qualification.
- Before the next campaign, checksum-verify the Studio lane toolchain, regenerate the installed
  release-driver plist while drained, and seed `~/.local/lib/omp-session-gateway/bun/v1.4.5/bun`.
  Prepare the retained Mac, Linux provisioner and Windows guest from the new pins
  ([host preparation](RELEASE.md#bun-145-host-preparation-before-the-next-campaign)).
- `install` records the exact Bun executable running it, so re-run `install` under the intended
  persistent Bun to move an existing service. `rollback` selects a retained gateway payload and
  uses the Bun running the rollback command, not the predecessor's original Bun.
