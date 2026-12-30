# Compatibility and support policy

This policy tells administrators and evaluators which platforms, browsers, Oh My Pi (OMP) versions, and deployment paths OMP Session Gateway supports and qualifies, and what each status term means.

## Platforms and browsers

The gateway runs on the computer (host) that runs OMP; open **OMP Sessions** from a modern browser, or install it as an app where your platform supports web-app installation.

<!-- release-generate:platforms:start -->
| Surface | Status | Tested by | Qualified on hardware |
|---|---|---|---|
| Linux host | Supported | `portable-source (ubuntu-24.04)`, `implementation-checks`, `linux-arm64-source-checkout` (aarch64), daily `canary` against stock OMP | Run 52685874972 succeeded (https://github.com/carrythroughsystems/omp-session-gateway/actions/runs/52685874972); OS/kernel versions and migration counts are not exported. |
| macOS host | Supported | `portable-source (macos-latest)` | VirtualMac2,1, macOS 27.0 arm64; doctor 18/18, rollback 23/23; native addon 059b43ffad8dc632d6130c13a991f3633bbceaf34c3019c08e9a63316679d662. |
| Windows host | Supported | `portable-source (windows-latest)`, `windows-service-lifecycle`, daily `canary-windows` against stock OMP | Windows x86-64 build 26100; 4 CPUs, 8186 MiB; Administrator upgrade/rollback from v0.15.0 and fresh standard-account lifecycle; interactive logon, not unattended boot. |
| Chrome and Chromium | Supported | `browser-core` desktop Chromium; `browser-notifications` full suite at Pixel sizes | Pixel 8 Pro, Android 17, Chrome 159.0.8154.112; TestingBot, tunnel 4.9: Galaxy S26 (16.0.0, chrome 145.0.7632.159) |
| Edge and other Chromium-based browsers | Supported through Chromium | `browser-core` desktop Chromium; the client has no Edge-specific code path | None |
| Firefox | Supported | `browser-core` desktop Firefox | None |
| Safari and WebKit | Supported | `browser-core` desktop WebKit | TestingBot, tunnel 4.9: iPhone 17 Pro Max (26.6, safari 26.6.1); TestingBot, tunnel 4.9: iPad (9th generation) (26.6, safari 26.6) |
| Android | Supported | `browser-notifications` at measured Pixel sizes | Pixel 8 Pro, Android 17, Chrome 159.0.8154.112; TestingBot, tunnel 4.9: Galaxy S26 (16.0.0, chrome 145.0.7632.159) |
| iPhone and iPad | Tested as a browser | `browser-core` WebKit with iPhone-class emulation | TestingBot, tunnel 4.9: iPhone 17 Pro Max (26.6, safari 26.6.1); TestingBot, tunnel 4.9: iPad (9th generation) (26.6, safari 26.6) |
<!-- release-generate:platforms:end -->

### What the words mean

See [Status vocabulary](#status-vocabulary) for the definitions of **Tested**, **Supported**, and **Qualified**. Browser **Tested** lanes allow one retry only in CI and enforce a weekly flake budget; see [Browser retries, evidence, and harness readiness](TEST_PLAN.md#browser-retries-evidence-and-harness-readiness).

- Installing as an app: Chromium browsers install **OMP Sessions** from the browser menu on desktop and Android, Safari installs it with Add to Home Screen on iPhone and iPad and Add to Dock on macOS, and desktop Firefox runs it in a tab.
- **Background alerts** (Web Push) are **Qualified** in full on a physical Pixel with Chrome on Android, where force-stop and forced Doze outcomes are observed variants rather than delivery guarantees.
  On iPhone and iPad (iOS and iPadOS 16.4+), Safari offers Web Push to a Home Screen app; a cloud iPhone qualifies enabling alerts, background delivery, and the tap into **Control**, without a lock-screen claim ([ADR-032](DECISIONS.md#adr-032--qualify-iphone-ipad-and-android-browsers-on-real-cloud-devices-in-every-stable-campaign)).
- **Alerts from other hosts** (fleet notifications, where the home gateway serving the installed app sends alerts for selected remote hosts; [ADR-048](DECISIONS.md#adr-048--fleet-notifications-through-the-home-gateway-as-coordinator)) are **Qualified** in the physical Pixel background-Push lane across twelve fleet phases using an attached DevTools observer, without a process-cold wake claim when Chrome is not awake ([Release status](RELEASE_STATUS.md)).
  On other platforms, fleet notifications are **Tested** in `implementation-checks`, `browser-notifications`, and `browser-core`.
- **Browser versions.** The app uses CSS `color-mix()`, `:has()`, and dynamic viewport units; browsers older than Chrome and Edge 111, Firefox 121, and Safari 16.2 render incorrectly.
- **Windows.** The scheduled task starts `omp-gatewayd` (the gateway daemon) at interactive logon, not at unattended boot.
- **Terminal environments.** Tern is a terminal environment where stock OMP runs, not a separate gateway integration ([ADR-038](DECISIONS.md#adr-038--tern-is-an-execution-environment-not-an-integration)). Sessions in Tern use the same `collab.autoStart` setting and `~/.omp/run/collab-hosts` registry ([Running OMP inside Tern](OMP_INTEGRATION.md#running-omp-inside-tern)), so the table has no Tern row.
  Opt-in session creation in Tern has been **Smoke-tested** end to end only on Apple silicon macOS and is **Tested** on Linux and Windows by unit suites in `implementation-checks` ([Tern session creation](OPERATIONS.md#9-tern-session-creation)).

## Current claim

<!-- release-generate:release:start -->
Stable v0.16.0 is published as immutable GitHub Latest. [Release v0.16.0](https://github.com/carrythroughsystems/omp-session-gateway/releases/tag/v0.16.0). Signed candidate v0.16.0-prealpha.3; source 0e084225ba0d9077d226b90b33621bfb4f6adc82; archive SHA-256 13ae8c5f9c03fa068f971caf05e3ac70a653919888fb82069096170e0a4a8514. Published v0.15.0 remains the predecessor. Stock OMP v19.9.0 (b07ddb6ca52430f54152e66b4212a3b8d524171b), Bun 1.4.5. All thirteen lanes passed; attempt counts and measured evidence are in the [release ledger](RELEASE_STATUS.md). The separate published-byte smoke passed; it does not expand the candidate matrix.
<!-- release-generate:release:end -->

Mac host qualification runs in a Virtualization.framework guest (`VirtualMac2,1`), which does not exercise bare-metal firmware, FileVault unlock, physical sleep/wake, or startup before login ([ADR-033](DECISIONS.md#adr-033--retain-a-macos-virtual-machine-as-the-campaign-mac)).

Qualified attention and lifecycle scope covers the Mac-guest new-generation, fork, and resume transitions and the Pixel Push triage and stale-tap scenarios recorded in the release ledger, not arbitrary attention or lifecycle behavior on every platform; see [Attention specification](ATTENTION_SPEC.md) and [Lifecycle, branch, and resume](LIFECYCLE_BRANCH_RESUME.md).

Stock mainline OMP `>= 18.1.20` ([PR #11908](https://github.com/can1357/oh-my-pi/pull/11908), commit `4999b98bd5`) is the minimum supported OMP version: set `collab.autoStart` ([Operator settings](OMP_INTEGRATION.md#1-operator-settings)) and start participating sessions with plain `omp`.

The engineering host baseline is `v19.9.0` in [`UPSTREAM.lock.json`](../UPSTREAM.lock.json). The embedded browser client independently pins `v19.9.0` source (`@oh-my-pi/collab-web` `16.3.6`, `@oh-my-pi/pi-wire` `19.9.0`) in [`packages/collab-client`](../packages/collab-client/README.md). The qualified host baseline is in the matrix below.

Under registry v1, the gateway validates only the fields it reads and ignores unknown additive fields ([ADR-028](DECISIONS.md#adr-028--consume-mainline-omp-discovery-and-resolve-capabilities-only-at-launch)); a registry major bump or a changed type on a consumed field requires a gateway update.

Upstream reviews across OMP releases through `v19.9.0` verified that registry v1, the discovery file format and native IPC query contract, `COLLAB_PROTO` 3, the relay envelope layout, and `collab.autoStart` match this contract ([Baseline review record](UPSTREAM_STRATEGY.md#baseline-review-record)). The embedded client preserves non-UTF-8 byte arrays in bash `details.trace` without rendering shell trace visualizations, and adapts single-message `wait` results from pre-`v18.17.0` OMP hosts.

The [POSIX canary](LIFECYCLE_BRANCH_RESUME.md#daily-upstream-canary) checks the in-place rewinds of current OMP (from 19.4.9) by the ancestry of the next prompt, since OMP 19.7.0 no longer prints a rewind status. OMP 19.2.0 through 19.4.8 rewound into a new session; the canary no longer accepts that.

The daily canary, which installs npm `latest`, passed every Linux stage and every supported Windows stage on 19.0.0, 19.0.1 and 19.1.0, and the pull-request canary passed the same stages on 19.1.1, with `new-generation`, `fork` and `branch-rewind` the stages Windows skips by design. A release request still runs the canary pinned to its exact version; these runs are **Tested** evidence, not release qualification.

From OMP `v19.2.0` through `v19.4.8`, a successful rewind created a new session and rotated the collaboration generation instead of keeping the room open; `v19.4.9` returned to in-place rewinds. The canary's Linux `branch-rewind` failures since `v19.2.1` and Windows `publish` timeouts since `v19.4.2` were harness artifacts fixed in #703; the pull-request canary at `108371f8` (run 47678502596) installed 19.4.6 and passed all eleven Linux stages and every supported Windows stage, with `new-generation`, `fork` and `branch-rewind` the stages Windows skips by design. This source refresh does not qualify the new baseline on any platform.

The `v19.8.2` [daily canary run 50323146772](https://github.com/carrythroughsystems/omp-session-gateway/actions/runs/50323146772) passed its Windows lane and failed at Linux `branch-rewind` with the status-line harness. With the ancestry check from #729, the pull-request canary ([run 50344874067](https://github.com/carrythroughsystems/omp-session-gateway/actions/runs/50344874067)) installed 19.8.2 and passed all eleven Linux stages and every supported Windows stage. The optional registry `inputKind` field and optional relay fields do not require a host upgrade at the `18.1.20` floor; the embedded client still omits the transcript-rewrite request fields ([OMP integration](OMP_INTEGRATION.md#additive-activity-compatibility)).

On 2026-12-29, the exact-version [Upstream OMP canary (run 52658640886)](https://github.com/carrythroughsystems/omp-session-gateway/actions/runs/52658640886) passed its Linux and Windows lanes on OMP `19.9.0`. This is **Tested** evidence, not release qualification.

<!-- release-generate:qualification:start -->
| Surface | Current contract | Qualification |
|---|---|---|
| Exact qualified source | v19.9.0, b07ddb6ca52430f54152e66b4212a3b8d524171b; Bun 1.4.5 | Stock OMP; mainline >=18.1.20 required |
| artifacts | Signed candidate v0.16.0-prealpha.3 | Signed tag, checksums, GitHub attestations 3/3 and Sigstore bundles 3/3; v0.15.0 verified the same way. |
| debian | Signed candidate v0.16.0-prealpha.3 | Run 52685874972 succeeded (https://github.com/carrythroughsystems/omp-session-gateway/actions/runs/52685874972); OS/kernel versions and migration counts are not exported. |
| macos | Signed candidate v0.16.0-prealpha.3 | VirtualMac2,1, macOS 27.0 arm64; doctor 18/18, rollback 23/23; native addon 059b43ffad8dc632d6130c13a991f3633bbceaf34c3019c08e9a63316679d662. |
| ompPublication | Signed candidate v0.16.0-prealpha.3 | Stock OMP v19.9.0; generation 1; publication, View/Control, new-generation/fork/resume and revocation. |
| android | Signed candidate v0.16.0-prealpha.3 | Pixel 8 Pro, Android 17 build CP4A.261205.008.B2, Chrome 159.0.8154.112; same-page unlock 6777 ms, Airplane 8545 ms, Doze 112 ms; 7/7 detectable; clean. |
| androidPush | Signed candidate v0.16.0-prealpha.3 | Android 17, Chrome 159.0.8154.112, installed WebAPK; force-stop delivered_while_force_stopped, Doze delivered_after_doze_exit; outcomes are observed variants, not delivery guarantees. |
| androidPushCleanup | Signed candidate v0.16.0-prealpha.3 | Device, browser and fixture restored. |
| deviceCloud | Signed candidate v0.16.0-prealpha.3 | TestingBot, tunnel 4.9: iPhone 17 Pro Max (26.6, safari 26.6.1); TestingBot, tunnel 4.9: iPad (9th generation) (26.6, safari 26.6); TestingBot, tunnel 4.9: Galaxy S26 (16.0.0, chrome 145.0.7632.159). Home Screen alerts were proven only on the TestingBot iPhone and do not qualify lock-screen presentation. |
| deviceCloudCleanup | Signed candidate v0.16.0-prealpha.3 | Restored. |
| relay | Signed candidate v0.16.0-prealpha.3 | 1,800 seconds, 2026-12-30T05:31:13.007Z–2026-12-30T06:01:13.016Z; 10 transitions, final phase live. Eight-hour endurance is not claimed. |
| cleanup | Signed candidate v0.16.0-prealpha.3 | Zero gateway processes, listeners and live OMP hosts. |
| windows | Signed candidate v0.16.0-prealpha.3 | Windows x86-64 build 26100; 4 CPUs, 8186 MiB; Administrator upgrade/rollback from v0.15.0 and fresh standard-account lifecycle; interactive logon, not unattended boot. |
| windowsCleanup | Signed candidate v0.16.0-prealpha.3 | Zero instances and firewalls; tailnet node deleted and access vault removed. |
<!-- release-generate:qualification:end -->

The gateway reads OMP discovery files, polls metadata snapshots, and resolves capabilities (**View** or **Control** links) per launch without storing them. Satisfying the `>= 18.1.20` minimum version is an integration contract, not proof that an untested OMP version or platform is qualified; no earlier release receipt transfers to a new candidate. Each release records a 30-minute relay check rather than an eight-hour endurance claim.

In CI, `linux-arm64-source-checkout` stages the Linux arm64 native package at the `UPSTREAM.lock.json` version and runs upstream's three registry suites to gate discovery and queries only ([Linux qualification](LINUX_QUALIFICATION.md)). On Windows, `windows-service-lifecycle` gates gateway contracts, ACLs, and scheduled-task lifecycle, while `canary-windows` exercises stock OMP discovery over named pipes ([Windows qualification](WINDOWS_QUALIFICATION.md)).

The source toolchain and the next qualification campaign pin Bun `1.4.5`. The v0.13.0 archives declare Bun `>=1.4.5`, but the published v0.12.0 qualification above remains unchanged. The new candidate must requalify all thirteen lanes under the new pin.

## Versioned interfaces

Four compatibility surfaces version independently:

| Surface | Current version | Current behavior |
|---|---|---|
| OMP discovery and query | 1, mainline OMP `>= 18.1.20` | Validates consumed discovery and reply fields, ignores unknown additive v1 fields, polls snapshots, and resolves links per launch. |
| Gateway HTTP API | `/api/v1` | Metadata-only list and SSE, `GET /api/v1/client-config`, generation-bound launch (`409 mode_unavailable`), machine-only `GET /api/v1/notification-feed` (`version: 1`), and opt-in CORS on [the cross-origin routes](PROTOCOL.md#cross-origin-access). |
| Web Push and fleet notifications | Push `2` and `3`; fleet HTTP `1` | Push `version: 2` for local alerts, and Push `version: 3` with `version: 1` coordinator and grant bodies for [fleet notifications](PROTOCOL.md#fleet-notifications). |
| Embedded OMP browser client | Provenance pin in [`packages/collab-client`](../packages/collab-client/README.md) | Same-page in-memory capability bootstrap; arbitrary client and wire combinations are unsupported. |

Unknown major protocol versions fail closed. Satisfying the host minimum does not replace the pinned browser-client provenance or release qualification.

## Deployment dependency matrix

These deployment rules govern every gateway installation ([Installation and operations](OPERATIONS.md); no Tailscale client version range is qualified):

| Dependency or mode | Current state | Compatibility statement |
|---|---|---|
| Tailscale Serve over tailnet HTTPS | Required | Only supported remote path; Tailscale must run in TUN mode so loopback and Serve identity checks hold ([Security §4](SECURITY.md#4-network-exposure)). |
| User-owned Tailscale source identity | Required in `tailscale-serve` mode | Caller's `Tailscale-User-Login` from Serve must match an exact entry in `auth.allowedLogins`. |
| Tagged Tailscale source device | Unsupported | Serve omits user identity headers for tagged source nodes, so `tailscale-serve` authentication fails closed with `403`. |
| Any other forwarder onto the gateway's loopback port | Unsupported | Reverse proxies, tunnels, container publishes, or SSH port forwards to `127.0.0.1:<port>` bypass Serve header overwriting ([Security §4](SECURITY.md#4-network-exposure)). |
| Existing OMP encrypted relay | Required | Only supported collaboration relay path; relay availability and connection metadata are inherited from OMP's default relay ([Security §5](SECURITY.md#5-relay-exposure)). |
| Self-hosted or proxied relay | Unsupported | **Deferred** until dedicated long-lived WebSocket endurance and separate security qualification pass. |
| `dev-localhost` HTTP mode | Development only | Loopback-only local development mode; never a remote, LAN, or production deployment path. |
| Tailscale Funnel or public reverse tunnel | Unsupported | Public ingress must remain disabled (`doctor` checks `funnelDisabled`). |

The HTTP identity boundary assumes a single-user workstation. Any untrusted local process or separate OS account that can connect to the gateway's loopback port can forge Tailscale Serve identity headers and is outside the support boundary, even though OMP IPC discovery remains current-user and token protected; shared shell hosts and mutually untrusted local accounts are unsupported.

WebAuthn gating of **Control**, a Trusted Web Activity, native Android applications, and server-side multi-host proxying are **Deferred**.

## Status vocabulary

Compatibility statements use seven status terms:

| Term | Meaning |
|---|---|
| **Tested** | A named CI lane runs it and stays green on every change or on its stated schedule, proving that lane's scope on hosted runners or browser engines rather than a physical device or signed release. |
| **Supported** | A platform family the project keeps working and accepts bug reports against, naming its **Tested** lanes and known limits; support never implies qualification. |
| **Qualified** | The complete applicable release matrix passed on the named version, OS, browser, and deployment path. |
| **Implemented** | The code path exists and has repository-level automated test coverage. |
| **Smoke-tested** | A named scenario passed in one recorded environment, without claiming platform support. |
| **Deferred** | Outside the release target by design. |
| **Unsupported** | Refused or unsafe as a deployment path. |

An implemented or smoke-tested path does not become **Qualified** until every applicable security, installation, lifecycle, and cleanup check passes; blank version ranges never imply support.

**Tested** and **Supported** never imply **Qualified**, because a green hosted or emulated lane is not a physical-device or signed-release result, and a platform family whose lanes stop running loses **Supported** status ([ADR-030](DECISIONS.md#adr-030--claim-support-for-ci-tested-platform-families-separately-from-qualification)).

The advisory [Percy visual lane](BROWSERSTACK.md#percy-scope) renders 21 synthetic DOM snapshots across three CSS viewports. Visual snapshots are neither functional browser tests nor release qualification, even when a renderer is branded Safari, Edge, iPhone, or Android, and add no **Tested**, **Supported**, or **Qualified** claims.

Cloud-device rows ([ADR-032](DECISIONS.md#adr-032--qualify-iphone-ipad-and-android-browsers-on-real-cloud-devices-in-every-stable-campaign)) are **Qualified** in the browser on a real cloud device: the campaign's `deviceCloud` lane passed on the named device, OS, and browser version in the vendor named for that target, as reported by the device.

In those runs, Tailscale Serve saw the test runner's allowlisted login rather than a user-owned phone's, Home Screen alerts were proven only on a TestingBot iPhone with the device unlocked and the app in the background, and lock, Airplane, Doze, force-stop, and cellular recovery are **Qualified** only on the physical Pixel.

Wider model pools, availability holds, and capability-free allocation probes are **Tested** release-tooling evidence only and add no **Qualified** devices or versions; see [BrowserStack device-cloud fallback](RELEASE.md#browserstack-device-cloud-fallback).

## Protocol evolution

Gateway, registry, and browser-API contracts evolve under strict major-version rules:

- Reject unknown major protocol versions.
- Add optional fields within a major only when older peers safely ignore them.
- Never reinterpret a field's security meaning in place.
- Serve one browser API major version at a time.
- Record protocol versions in diagnostics without capability values.
- Document upgrade order and rollback behavior whenever a gateway or OMP host contract changes.

Every published release identifies the exact OMP and `collab-web` source, build command, Bun version, dependency lockfile hash, local patches, license notices, and shipped asset hashes.

## Upstream refresh procedure

Maintainers follow these steps under Bun `1.4.5` when proposing an OMP baseline refresh:

1. Inspect the upstream release tag and collaboration-related source changes.
2. Run `bun scripts/upstream-pins.ts <version> --write` to write the exact tag, commit, tree, package versions, observation date, and integrity-verified Darwin arm64 and Windows x64 native pins into `UPSTREAM.lock.json` and `scripts/windows-qualification-pins.json`, and record the review notes in `UPSTREAM.lock.json` (the script refuses unsatisfied Bun ranges and missing tracked paths).
3. Verify the mainline discovery and query contract and minimum host version without creating a downstream OMP patch or fallback transport.
4. If refreshing the embedded client, update `packages/collab-client` and verify its provenance and license notices ([Source drift report and refresh](../packages/collab-client/README.md#source-drift-report-and-refresh)).
5. Run discovery, query, protocol, link-parsing, **View**, and **Control** checks ([Test plan](TEST_PLAN.md)).
6. Run the [upstream canary](LIFECYCLE_BRANCH_RESUME.md#daily-upstream-canary) (`prepare`, `publish`, `snapshot`, `stale-generation`, `view`, `control`, `new-generation`, `fork`, `branch-rewind`, `continue`, and `unregister`; Windows skips `new-generation`, `fork`, and `branch-rewind`) and `bun scripts/omp-lifecycle-development.ts --omp <absolute path to stock OMP dist/cli.js>` on the macOS guest before the campaign, keeping relay-replacement, fatal-failure, and shutdown checks.
7. Run the capability-leak suite and browser and Android acceptance checks ([Test plan](TEST_PLAN.md)).
8. Qualify every advertised host installer and deployment path.
9. Update this document, [`RELEASE_STATUS.md`](RELEASE_STATUS.md), and `CHANGELOG.md`.

Do not mark an OMP version or platform **Qualified** solely because it satisfies the `>= 18.1.20` minimum; record exact CI and qualification evidence for each advertised combination.

## Historical records

Everything under the headings below is dated historical evidence and is kept as written; it does not describe current support or transfer qualification to later releases.

## Exact OMP baseline

**Fork-era evidence:** the table and pin-refresh records below are immutable published-release
history, not the mainline support matrix above. Any local patch path or lock reference here means
the file at that historical tag; it no longer describes the shipping prerequisite.

Published releases and unreleased development targets use separate immutable upstream revisions:

| Gateway line | OMP source | Nearest release baseline | OMP package baselines | Collab client | Registry protocol | Claim |
|---|---|---|---|---|---:|---|
| `0.3.0`, qualified stable v0.3.0 | `can1357/oh-my-pi@daf07999c2fee9b22edc7bf8fea1fb6272e0df5e` | `v18.1.14` | coding-agent `18.1.14`; wire `18.1.14` | collab-web `16.3.6` from the same source commit, with gateway patches | 1 | Fresh signed v0.3.0-prealpha.3 matrix and endurance; exact patched tree `17f84676442ee103564d01755ed1f76bbc51820e` |
| `0.3.0`, published as `v0.3.0-prealpha.2` | `can1357/oh-my-pi@9350b7990d26ebf69a604edc82d8558ef04adf30` | `v17.4.1` | coding-agent `17.4.1`; wire `17.4.1` | collab-web `16.3.6` from the same source commit, with photo composer patches | 1 | Published engineering prerelease; exact local smoke only |
| `0.1.0`, published as `v0.1.0-alpha.1` | `can1357/oh-my-pi@858f7dd91fff9b84cf8a2c6a6bb85aa0e6d03a55` | `v17.3.8` | coding-agent `17.3.8`; wire `17.3.8` | collab-web `16.3.6` from the same source commit | 1 | Exact-commit alpha qualification only |
| `0.1.0`, published as `v0.1.0-beta.1` | `can1357/oh-my-pi@9350b7990d26ebf69a604edc82d8558ef04adf30` | `v17.4.1` | coding-agent `17.4.1`; wire `17.4.1` | collab-web `16.3.6` from the same source commit | 1 | Exact-commit beta qualification through the versioned patched-binary route |
| `0.1.0`, published as `v0.1.0` | `can1357/oh-my-pi@9350b7990d26ebf69a604edc82d8558ef04adf30` | `v17.4.1` | coding-agent `17.4.1`; wire `17.4.1` | collab-web `16.3.6` from the same source commit | 1 | Exact-commit stable qualification with patch tree `a5cfc80fcc0df1ca6e430c125371bcae43d5e5f7` through the versioned patched-binary route |
| `0.2.0`, published as `v0.2.0` | `can1357/oh-my-pi@9350b7990d26ebf69a604edc82d8558ef04adf30` | `v17.4.1` | coding-agent `17.4.1`; wire `17.4.1` | collab-web `16.3.6` from the same source commit | 1 | Exact-commit stable qualification with patch tree `a5cfc80fcc0df1ca6e430c125371bcae43d5e5f7` through the versioned patched-binary route |
| `0.2.1`, published as `v0.2.1` | `can1357/oh-my-pi@9350b7990d26ebf69a604edc82d8558ef04adf30` | `v17.4.1` | coding-agent `17.4.1`; wire `17.4.1` | collab-web `16.3.6` from the same source commit | 1 | Exact-commit stable qualification with unchanged patch tree `a5cfc80fcc0df1ca6e430c125371bcae43d5e5f7`; UI/version point release only |

v17.3.8 remains the immutable alpha baseline; the older beta and stable lines retain exact v17.4.1.
Stable v0.3.0 independently qualifies the exact patched v18.1.14 pin in `UPSTREAM.lock.json`.
No loose semver range, stock binary, or arbitrary fork is supported.

**Pin refreshed 2026-08-21, from `v17.3.8` to `v17.4.1`.** The maintained
`gateway-collaboration` series already targeted the new exact base. The carried health-probe commit
applied cleanly, and the v17.4.1 QR-command fixture was adapted to exercise manual publication
recovery. Upstream collab-web, wire, and relay host/client implementation bytes are unchanged;
package metadata and the out-of-path session-close ordering changed. Earlier platform evidence did
not transfer automatically: `.20` repeated the beta lanes, and stable candidate `.23` repeated the
complete signed-artifact, Debian, macOS, physical Pixel, exact patched-OMP publication/revocation,
relay, leak, and cleanup gates. The command-complete `omp-gateway-patched` route is the qualified
stable prerequisite; upstreaming and paired OMP packaging remain non-gates.

**Pin refreshed 2026-08-19, from `v17.0.6` / `89d6a8f6d14286f32f09ec9c8aa8af7b3451d2d6`.** The
previous mbox did not apply at this commit (`interactive-mode.ts`, `agent-session.ts`,
`session-manager.ts`, and `builtin-registry.ts` all conflicted), so the shipped patch was
regenerated against `v17.3.8`. The refresh itself carried source-level evidence only: it re-ran the
documented patch suite and the repository suite, and it re-ran no native host, Tailscale, relay,
Android, browser, or signed-artifact qualification. Any platform row whose evidence predates
2026-08-19 is therefore **NOT RUN** for this pin until re-executed, and an unchanged row is never
coverage of `v17.3.8`.

Historical v0.2.1 qualification used candidate `v0.2.1-prealpha.2`. On 2026-08-28 it passed the
complete Debian signed-artifact lifecycle including the published `v0.2.0` predecessor
migration; the complete macOS install, persistence, rollback, and cleanup sequence; exact v17.4.1
patched-OMP publication/revocation; physical Pixel same-page lock, Airplane, and forced-Doze
recovery; the seven-sink capability sweep; and the bounded relay smoke. The protected
28,800-second long-window result transferred within that unchanged historical relay/client/wire
baseline only; it does not transfer to v0.3.0. The current candidate repeated endurance independently.
Issue #65 stays open for other process-wide Chrome failures, not as a
qualification exception for the transitions the candidate actually passed.

The fork-era source paths, versions, observation dates, and upstream findings remain in each
release tag’s `UPSTREAM.lock.json`. Those historical integrations required:

- the apply-ready OMP controller/auto-start/registry patch in
  [the fork-era patch directory](https://github.com/alphastorm/omp-session-gateway/tree/v0.3.0/patches/oh-my-pi);
- the pinned collab-web source integration described by
  [`packages/collab-client/upstream/UPSTREAM.json`](../packages/collab-client/upstream/UPSTREAM.json);
- the reviewed in-memory client bootstrap, because upstream collab-web writes a
  capability to `location.hash`; and
- exact Bun `1.4.0` for the v0.3.0 qualified build/runtime. Archives declare Bun `>=1.4.0`, but
  no broader version range is qualified. Historical v0.2.1 remains specific to Bun `1.3.14`.

## Host and client matrix

**Fork-era evidence only:** every result and support label in this historical matrix belongs to
the named patched-OMP artifacts. It does not qualify the mainline prerequisite.

The following describes code, evidence, and each row's support boundary. Debian 13 x86-64, macOS
26.6.1 arm64, and Chrome 152.0.7977.75 on the Android 17 Pixel have exact `v0.3.0-prealpha.3`
qualification. Historical evidence never substitutes for this result.
Windows passes persistent source acceptance through reboot-to-interactive-login and the complete
gateway/OMP path, but remains unadvertised until signed Windows gateway and patched-OMP artifacts
repeat it. This Windows-only gap does not block the narrower stable matrix. Desktop Chromium is
smoke only.

| Platform | Implemented path | Recorded evidence | Qualification | Support claim |
|---|---|---|---|---|
| Linux host | User-only Unix-domain socket; systemd user service | Signed `v0.3.0-prealpha.3` passed the complete Debian 13 x86-64 lifecycle in [run 34258230589](https://github.com/alphastorm/omp-session-gateway/actions/runs/34258230589): install/readiness, permissions, rotation, diagnostics, v0.2.1 upgrade/rollback, identity denial, persistence, refusal-safe uninstall, cleanup, and disposable-host teardown. Exact patched OMP v18.1.14 built and published. | Qualified with TUN-mode Tailscale Serve; no other Linux release, architecture, or init-system claim. | Stable v0.3.0: Debian 13 x86-64 only |
| macOS host | User-only Unix-domain socket; LaunchAgent | Signed `v0.3.0-prealpha.3` on Mac14,3 / macOS 26.6.1 arm64 passed exact archive/native-addon checks, private install, doctor 17/17, rotation/persistence, control-plane restart, v0.2.1 rollback 20/20, identity/exposure, exact patched OMP v18.1.14 build/publication/revocation, uninstall, Serve reset, and zero-process/listener cleanup. | Qualified only for macOS 26.6.1 arm64 on Mac14,3 with TUN-mode Tailscale Serve; interactive-login startup. | Stable v0.3.0: named macOS combination only |
| Windows host | Current-user named pipe and Scheduled Task with `LogonTrigger` + `InteractiveToken`; paired OMP publisher uses nonce-bound mutual HMAC before releasing capabilities | Hosted run `29791906104` passed publisher mutual authentication, ACLs, cross-user denial, service lifecycle, rotation, and uninstall. A persistent Windows Server 2025 source lane on 2026-08-21 then passed exact-source install in 77,498 ms, reboot with task installed but no pre-login listener, automatic first-RDP-login startup without `/Run`, config/token continuity, rotation, active upgrade, history-selected rollback, TUN-mode Serve, `doctor` 17/17, and clean uninstall. Exact patched OMP `v17.4.1` built on the host, auto-published View and Control, returned `200 no-store` launches, denied a mismatched generation `409`, and revoked within 374 ms after forced exit. | **PARTIAL for release.** The persistent source lane accepts #90 and the reboot/login contract, but its gateway archive and OMP binary were unsigned. A Windows-only hang in the complete `read-only.test.ts` fixture also remains to be dispositioned; the publisher suite passed 13/13 and production publication/revocation passed. Repeat the entire lane with paired signed artifacts. | None; Windows remains unadvertised. If later promoted, the promise is “starts at interactive login,” not unattended boot. |
| Android client | Installable HTTPS PWA through Tailscale Serve | Pixel 10 Pro / Android 17 build CP2A.260805.005 / Chrome 152.0.7977.75 loaded signed candidate asset `/assets/app.32115375c6b5.js`. View/read-only, Control, and prompt acknowledgement passed. Same-page lock (9,451 ms), Airplane (8,481 ms), and forced Doze (8,799 ms) recovered without a reload; all seven forbidden capability sinks were detectable and clean. | Qualified only for the named device/OS/browser. Issue #65 remains a process-wide Chrome limitation outside the proven transitions. | Stable v0.3.0: named Pixel combination only |
| Desktop Chromium | Development/smoke client | Serve access as the current node's allowed identity, loopback-backend identity rejection, three real OMP cards, View/Control/interrupt, SSE, URL scrub, browser-store/cache checks, process removal, foreground/online reconnect, and live `/new` generation revocation (`409` for the stale generation) passed | Not a release target, and never a substitute for physical Android qualification: emulating a device's viewport and pixel ratio is not a result from that device. The denied-identity evidence in this document comes from a tagged droplet and the physical Pixel, not from desktop Chromium. | Smoke only |

At those fork-era releases, no other Linux init system, macOS deployment mode, Windows service
mechanism, iOS browser, Firefox, Safari, or Chromium derivative had a compatibility claim. Current
platform and browser support is in [Platforms and browsers](#platforms-and-browsers).

## Fork-era published-release history

Everything in this section records the named historical gateway artifacts, not current source.
Their patch prerequisites and activation commands apply only to their matching release tags.

**Published qualified stable:** `v0.3.0` (immutable GitHub Latest), exact patched OMP `v18.1.14`, Bun `1.4.0`.<br>
**Signed candidate:** `v0.3.0-prealpha.3`, independently qualified and approved.<br>
**Rollback predecessor:** published stable `v0.2.1`, retaining its own exact patched OMP v17.4.1.<br>
**Advertised combinations:** Debian 13 (trixie) x86-64 and macOS 26.6.1 arm64 (`Mac14,3`) hosts,
with Chrome `152.0.7977.75` on Android 17 (Pixel 10 Pro). Nothing else is advertised.

Fresh signed-artifact provenance, Debian/macOS/Pixel qualification, 49-file runtime equivalence,
and 28,800-second default-relay endurance passed. Historical qualification does not transfer.

Tailscale Serve over tailnet HTTPS is the only supported remote path. Funnel must remain disabled
and Tailscale must run its TUN-mode client; userspace-networking tailscaled does not establish the
required loopback/identity boundary and is refused
([#98](https://github.com/alphastorm/omp-session-gateway/issues/98)). Stable v0.3.0 requires
OMP v18.1.14 at `daf07999c2fee9b22edc7bf8fea1fb6272e0df5e`, patched tree
`17f84676442ee103564d01755ed1f76bbc51820e`, and the versioned `omp-gateway-patched` activation
route. Stock OMP is unsupported. Older releases retain the immutable baselines recorded below.
Upstreaming and paired packaging are not gates for this exact matrix under ADR-024 and ADR-025.

The stable support claim comes from one exact signed-candidate qualification, not row counts or
transferred labels. Candidate `v0.3.0-prealpha.3` at source
`2c89d8280059a2bb638901d413df44b35593ddd4` passed the complete matrix through one resumable
receipt:

- release run [`34254684458`](https://github.com/alphastorm/omp-session-gateway/actions/runs/34254684458)
  verified the signed tag, six assets, checksums, three GitHub attestations, three Sigstore bundles,
  and archive SHA-256 `05c8a8f4001612d7e10c52139bf5b7aa53dca42e64fa2c262592cf6c4d932ec5`;
- Debian run [`34258230589`](https://github.com/alphastorm/omp-session-gateway/actions/runs/34258230589)
  passed the complete disposable Debian 13 lifecycle and the published `v0.2.1` predecessor pair;
- `Mac14,3` / macOS 26.6.1 arm64 passed `doctor` 17/17, rollback 20/20 against published `v0.2.1`,
  persistence, exact artifact checks, patched-OMP publication/revocation, uninstall, and cleanup;
- the physical Pixel passed same-page lock, Airplane, and forced-Doze recovery with a clean
  seven-sink capability sweep after explicit ADB authorization;
- exact patched OMP v18.1.14 published and revoked generation-1 View and Control with `200 no-store`;
- the default relay finished a 60-second smoke and a fresh 28,800-second endurance run live; and
- final cleanup measured zero gateway/OMP processes and zero gateway listeners.

Windows source/lifecycle checks pass, but Windows remains unadvertised and outside this stable
matrix. No prior release evidence substitutes for a v0.3.0 candidate lane. Supplemental physical
camera delivery on Chrome `152.0.7977.82` and endurance on `Mac16,5` / macOS 26.6.2 are named
smokes/scenarios, not additional supported host/browser combinations.

Known limits remain part of the claim. Exact candidate `v0.3.0-prealpha.3` recovered same-page automatically
after the qualified lock, Airplane, and forced-Doze transitions. Chrome for Android can still wedge
its process-wide network state after some abrupt transitions while Android remains healthy. Native
EventSource reconnection and the bounded snapshot fallback recover the proven cases; after 45
uninterrupted visible seconds the loaded shell exposes force-stop/reopen help. JavaScript does not
claim it can restart Chrome's network service
([#65](https://github.com/alphastorm/omp-session-gateway/issues/65)). Preview detail currently falls
back to Session detail. Background Web Push remains outside the stable core claim. Portal Tunnel,
self-hosted/proxied relays, Funnel, userspace networking, shared mutually untrusted local accounts,
and every unnamed platform/browser/version remain unsupported.

A signed artifact proves origin, not fitness. Candidate history for the 0.1 point release is
explicit, and the 0.2 campaign adds its own row:

| Candidate | Build | Disposition | Verification |
|---|---|---|---|
| `v0.1.0-prealpha.18` | `0.1.0-3a9bb1cccc6e` | **Failed qualification; retained as evidence.** Repeated explicit rollback reached systemd's start-rate limit and repair could not restart. | Six signed/attested assets verified; macOS/Pixel/relay sublanes passed; Debian full lane failed at W2. |
| `v0.1.0-prealpha.19` | `0.1.0-28d89a99565d` | **Qualified replacement.** Clears the systemd start-rate counter only before an explicit operator-requested install/rollback start. | Archive SHA-256 `f6e01c4b96b5630fccbb3c79f0a0dae1677e316990d869db6e300ce96605a762`; checksums, three GitHub attestations, and three Cosign bundles verified; exact Debian/macOS/Pixel evidence above. |
| `v0.1.0-prealpha.20` | `0.1.0-848c968923f1` | **Qualified and promoted to `v0.1.0-beta.1`.** Uses the accepted exact v17.4.1 patch route; upstreaming and paired packaging are not gates. | Archive SHA-256 `ba789f7a7f6799a53dab205e26cf6f3ebbaa39c2e26655315c1a809075b09ed2`; checksums, signed tag, all attestations/Cosign bundles, byte-identical rebuild, Debian/macOS/Pixel lanes, exact Linux/macOS patched-OMP operation, and bounded beta relay smoke passed. |
| `v0.1.0-prealpha.21` | `0.1.0-a98c526c40a3` | **Rejected.** Final qualification passed artifact, Debian, macOS, and relay lanes but failed the physical Android lane; cleanup passed. | Archive SHA-256 `cb7da13531875b879c3ab1c2451b58683199263877a74475f539258dfdcba33c`; Debian run `32565941928`; receipt `v0.1.0-prealpha.21.failed-32565941928-187994c`. |
| `v0.1.0-prealpha.22` | `0.1.0-489b58e4b862` | **Rejected.** Lock and Doze did not recover, Airplane recovery took 170,210 ms, and no outage status rendered; cleanup passed. | Archive SHA-256 `194958b5b7affce27163145ca90b5cc14c6952ebb0bbf15b43878c351c6c69db`; release run `32579082734` attempt 2; Debian run `32579748768`. |
| `v0.1.0-prealpha.23` | `0.1.0-434cddc44333` | **Qualified and approved for `v0.1.0`.** Native EventSource reconnection plus bounded snapshot fallback passed explicit no-reload recovery. | Archive SHA-256 `f98bad0ce2ae20d3892e560069b2fbfc4ab6d084a403b6aa57e41c628c25ce98`; signed tag/assets/attestations/bundles, exact rebuild, Debian/macOS/Pixel/patched-OMP/relay lanes, seven-sink sweep, and cleanup all passed exactly once. |
| `v0.2.0-prealpha.1` | `0.2.0-db88afb2ca18` | **Qualified and approved for `v0.2.0`.** Couch-flow visual pass, Settings sheet, transcript windowing, and shell-precached collab client; cross-version `v0.1.0` rollback pair. | Archive SHA-256 `149fc1b88a22b9cb1781bcb6219f2c1e41cafc867cb4eefe0a1e04b07eceeea2`; signed tag/assets/attestations/bundles, Debian run `33156664373` incl. `v0.1.0` migration, macOS `doctor` 17/17 and rollback 20/20, Pixel lock/Airplane/Doze recovery with a clean seven-sink sweep, patched-OMP publication/revocation, 60s relay smoke, and cleanup all passed exactly once. |
| `v0.2.1-prealpha.1` | `0.2.1-3ea58e234b6d` | **Rejected before qualification.** Build, attest, and signing passed; draft validation still expected 0.2.0 asset names and deleted the draft. | Signed diagnostic tag and transparency records retained; no GitHub release survived and no host/client qualification ran. |
| `v0.2.1-prealpha.2` | `0.2.1-f09e3566c238` | **Qualified and approved for `v0.2.1`.** Final phone hierarchy, coherent product versioning, predecessor-bound receipts, and stable runtime equivalence gate. | Archive SHA-256 `9fd5e49b9819ab4dfc82f978fcd9e8382b83d5b821bb341c6b6e6979ff42c7fa`; release run `33206359784`, Debian `33207184350`, macOS `doctor` 17/17 and rollback 20/20 from v0.2.0, physical Pixel recovery/leak sweep, patched-OMP publication/revocation, 60s relay smoke, and cleanup passed. |
| `v0.3.0-prealpha.1` | `0.3.0-1a8a3212e195` | **Published pre-alpha; locally smoke-tested, not qualified.** Phone photo chooser/composer using existing OMP v3 image prompts. | Archive SHA-256 `60750b2b5f21d4e99dbd1a4d05230f4aa3f4d79b15c113d08aa68042a54c5fed`; release run `33281549543`; checksums, six immutable assets, three attestations, and three bundles verified; local Darwin install/doctor 17/17 and real patched-host desktop plus measured Pixel-viewport sends passed. No physical Android run. |
| `v0.3.0-prealpha.2` | `0.3.0-d259ea06c7fe` | **Published pre-alpha direct-camera follow-up; locally smoke-tested, not qualified.** Explicit Take photo and Choose existing paths. | Archive SHA-256 `ca05549aecdf0d2e01f2b5d6820729222e29b38e92aa4ee1582c009e195c6fff`; release run `33283594409`; provenance and six assets verified; local Darwin install/doctor 17/17 and real patched-host Pixel-viewport camera-input JPEG plus library-input PNG sends passed. Native Android camera launch not exercised. |
| `v0.3.0-prealpha.3` | `0.3.0-17a8de62547e` | **Qualified for stable v0.3.0.** Exact patched OMP v18.1.14, Bun 1.4.0, phone photos, native MathML, reconnect tail recovery, and configuration preservation. | Archive SHA-256 `05c8a8f4001612d7e10c52139bf5b7aa53dca42e64fa2c262592cf6c4d932ec5`; release run 34254684458, Debian run 34258230589, Mac doctor 17/17 and rollback 20/20 from v0.2.1, physical Pixel recovery/isolation, OMP publication/revocation, fresh 28,800-second endurance, cleanup, and 49-file runtime equivalence passed. |

[`RELEASE_STATUS.md`](RELEASE_STATUS.md) is the source of truth for evidence and release decisions.
This document defines the supported boundary. Where they disagree, the ledger is authoritative.

## v0.5.0 compatibility correction

Published v0.4.2 rejects the additive `busy` field emitted by OMP 18.2.9 and can hide live sessions
(#219). The v0.5.0 parser fix accepts validated booleans and preserves absent/null as unknown.
Mixed current/legacy host discovery and View/Control are covered by real local IPC regression tests.
This does not advance the pinned baseline, native/client versions, or exact qualification matrix.

v0.5.0 stop alerts use the presence of valid activity metadata, not an OMP version guess.
Older hosts keep ordinary directory/ask behavior with unknown activity. Push state and v2
attention/clear remain compatible; older workers cannot interpret stops until activation and
the browser may substitute a generic background-update notification. Open or refresh the PWA
after upgrading before relying on stop alerts.
This does not qualify physical background delivery or imply successful task completion.

## Fork-era deployment evidence

Measured results below retain their original fork-era scope and do not transfer to mainline releases:

| Dependency or mode | Current state | Compatibility statement |
|---|---|---|
| Tailscale Serve over tailnet HTTPS | Required production architecture. Advertised evidence includes macOS-hosted Serve on macOS 26.5.2/26.6.1 arm64; supplemental Windows Server 2025 source acceptance used Authenticode-valid Tailscale `1.102.3`, TUN mode, and passed `doctor` 17/17. No Tailscale version range is qualified. | The signed-candidate identity matrix is closed for the advertised hosts: tagged/no-user identity denied, real non-allowlisted identity denied, real allowlisted identity admitted, forged headers ignored, direct backend addresses refused, and Funnel disabled. Mainline campaigns from v0.6.0 also qualify the signed-artifact Windows Server 2025 path through Serve. Direct loopback spoofing remains outside the explicitly single-user v1 trust boundary, and the full identity evidence must repeat on every newly advertised host. |
| User-owned Tailscale source identity | Designed identity-header mode | One exact user-owned login — the operator's own — was observed through Serve and allowlisted for qualification; no broader identity or device support is claimed. The login itself is deliberately not reproduced here: the only login written into this file is a placeholder in a reserved TLD, so nothing readable here is ever authenticable. A denial by a *different real person's* login has never been measured and cannot be produced by a single-account tailnet. |
| Tagged Tailscale source device | Unsupported, and now measured | Serve populates user identity headers only for user-owned source devices, so a request proxied from a tagged source arrives with no user identity and the `tailscale-serve` auth mode must fail closed. Measured on droplet a node carrying `tag:omp-session-gateway`, confirmed by both `tailscale status` and `tailscale whois`, which reported no user profile and a tag list: `403` through Serve on `/api/v1/sessions` and on `/`. A tagged phone would need a separately designed app-capabilities or equivalent authentication mode; do not silently weaken authentication to accommodate one. |
| Any other forwarder onto the gateway's loopback port | Unsupported; a complete authentication bypass | A tunnel, reverse proxy, port forward, container publish, or SSH `-L` that terminates remote traffic and relays it to `127.0.0.1:<port>` presents a loopback peer, satisfying the first authorization check, and then forwards whatever `Tailscale-User-Login` the remote caller chose. Tailscale Serve is safe here only because it overwrites caller-supplied identity headers; nothing else in this design does. See [`SECURITY.md`](SECURITY.md) §4 and [#74](https://github.com/alphastorm/omp-session-gateway/issues/74). |
| Existing OMP encrypted relay | Required v1 relay path. Real View/Control/interrupt passed. Exact stable candidate `.23` finished a 60-second default-relay smoke live with two transitions. A protected 28,800-second run completed 22 transitions without restart; it transfers because relay host/client, collab-web, and wire bytes are identical. Relay availability and traffic metadata remain inherited dependencies. | Supported only through the existing default relay; no availability or metadata-hiding guarantee beyond OMP's relay |
| Self-hosted or proxied relay | Unsupported/deferred | Must pass the dedicated long-lived WebSocket soak and a separate security qualification before it can be documented as supported. |
| `dev-localhost` HTTP mode | Development only | Never a remote, LAN, or production deployment path. |
| Tailscale Funnel or public reverse tunnel | Unsupported | Must not be enabled or documented as a normal deployment path. |

## Tern execution observations

### 2026-10-22 developer-workstation Tern smoke

Developer-workstation execution inside Tern was **smoke-tested on 2026-10-22** (not CI, not release qualification) on macOS (Apple silicon) with Tern `0.9.5` (build `2863c37`), stock OMP `18.12.6` (Homebrew install, one patch release above the `v18.12.5` engineering host baseline pin), `~/.omp` (`PI_CONFIG_DIR` unset), `~/.omp/run/collab-hosts`, `collab.autoStart = control`, and two `dev-localhost` gateways in desktop Chrome:
two fresh sessions started with `tern new tab --cwd <dir> -- env OMP_SKIP_SETUP=1 omp …` published within ~13 s while `OmpHostReader` observed all three Tern-hosted hosts (`access: control`, `relayConnected: true`) and ignored ~220 stale publications;
the home PWA showed `All hosts` / `Home` / `Remote` with six independent rows for the three colliding Tern `instanceId`s, launched home **View** and remote **View**/**Control** via `OPTIONS …/launch` `204` + `POST …/launch` `200` with no credentials, echoed a synthetic prompt (`401`), routed and answered a real metadata-only ask (`inputRequired: true` → `false`), isolated a stopped remote gateway (`Remote: Cannot reach this host from this app.` with **Retry** and `Host coverage incomplete — Unavailable: Remote`), and exercised keyboard-dictation help plus the opt-in speech flow via an injected fake `SpeechRecognition` constructor (no microphone used).
Still pending and not exercised: any phone or installed PWA, the HTTPS Tailscale Serve path (identity headers and real CORS over Serve), Wi-Fi/cellular transitions, session replacement/reconnect/shutdown while inside Tern beyond closing the panes, native browser speech recognition on any device, and Pixel or iPhone keyboard dictation; issue [#380](https://github.com/carrythroughsystems/omp-session-gateway/issues/380)'s installed-iPhone acceptance is therefore not satisfied yet ([TEST_PLAN.md](TEST_PLAN.md#g-tern-multi-host-federation-and-speech-input-acceptance-matrix)).

<a id="tern-window-selector-compatibility-observation"></a>
### 2026-11-07 Tern window-selector compatibility observation

Read-only installed-CLI probes on two macOS hosts confirmed Tern `0.9.12`
(`e498b49`). On the two-window host, `inspect --json --window KEY` scopes both
`sessions[]` and `panes[]`; unknown slots make `inspect` and `ls` exit `1` without stdout.
Existing OMP panes retain matching block/pane IDs and nonempty `omp_session_file` metadata.
The sanitized selected-window fixture exercises the existing bounded, lossless parser.

Optional administrator-owned `tern.window` selects `""` (first window) or decimal slots
`"2"`–`"999"` for creation and every inspection. Absence leaves argv unchanged. Keys are
reassignable slots, not stable window identities; no fallback or selector-free retry is
permitted. See the [ADR-043 amendment](DECISIONS.md#2026-11-07-amendment--administrator-selected-tern-window-slots).
These observations are **not** an effectful two-window creation smoke, platform support
expansion, or release qualification; the effectful smoke remains pending.

<a id="tern-0933-creation-re-baseline-observation"></a>
### 2026-11-24 Tern 0.9.33 creation re-baseline observation

Hand-run CLI probes on one macOS (Apple silicon) developer workstation used Tern `0.9.33`
(`3a79092`). Most ran in a throwaway Tern session that the window was not showing; one ran the
exact command the gateway uses to create a session
(`tern new tab --json --keep-open --cwd <dir> -- <argv…>`) in the session the window was
showing. No gateway creation request ran: parser results below come from running the v0.12.0
gateway parsers on the captured output. Every probe tab and session was closed afterwards.

- **Receipt:** `tern new tab --json` printed
  `{"session": <uint64>, "tab": <uint64>, "block": <uint64>}` with exit status `0` and empty
  stderr; Tern `0.9.5` printed `{"block": <uint64>}` alone. The gateway's receipt parser
  accepts the new shape and returns the `block` ID. The new tab opened in the background: the
  window kept showing the same tab, and the focused block did not change.
- **Exit status:** `tern inspect --json` reports `exited` on each block in
  `sessions[].tabs[].blocks[]` and on its `panes[]` row: `null` while the program runs, its
  exit status once it ends. Without `--keep-open`, a block whose program exits `0` closes and
  one that exits non-zero stays; with `--keep-open`, both stay, and the block's `live` field
  stays `true` after the exit. Tern runs the command through the user's login shell, so a
  missing executable shows as exit status `127`, not as a failed launch.
- **`--end-on-success`:** Installed help states that with this flag a program exiting with
  status `0` ends its whole Tern session, and windows showing that session go back to the one
  they showed before.
- **Other blocks:** A file block (`tern open --tab FILE`) is listed in
  `sessions[].tabs[].blocks[]` with a `file` key and no `panes[]` row; the gateway's inspection
  parser accepts the document. A parked browser block (a page opened by `tern browser` with
  `"show": false`, never on screen) does not appear in `tern inspect --json`;
  `tern browser '{"op":"blocks"}'` lists it.
- **Long arguments:** A tab started by hand with one command argument longer than 8,192 bytes,
  the v0.12.0 parser's per-string limit, made that parser reject the whole
  `tern inspect --json` document; after that tab closed, the window's document parsed again.
  In gateway v0.13.0 the inspection parser no longer applies that limit to strings it does not
  read.

These are developer-workstation observations, not a CI lane or release qualification
([Status vocabulary](#status-vocabulary)); they add no **Tested**, **Supported**, or
**Qualified** status. Not established: creation while Tern's session daemon runs with no
window open, a window showing a remote host's session, and Tern builds older than `0.9.33`
such as `0.9.30`.

<a id="tern-0960-creation-observation"></a>
### 2026-12-18 Tern 0.9.60 creation observation

Hand-run probes on one macOS (Apple silicon) developer workstation used Tern `0.9.60`
(`ce4a63c`) from inside a Tern pane. The exact creation command
(`tern new tab --json --keep-open --cwd <dir> -- <argv…>`, here a shell exiting `7`) printed
`{"block", "session", "tab"}` with exit status `0` and empty stderr, and the gateway's receipt
parser returned a local block ID. `tern inspect --json` then parsed with the gateway's
inspection parser, which reported the probe command's exit (`commandExited: true`), and
`tern close <block>` removed the probe tab. The full document of the working window (8 blocks,
3 OMP panes) parsed as well, and the installed v0.14.0 gateway's `doctor` passed 19/19 checks,
including `ternAvailable`. `inspect` now also reports each pane's identity chain, attached
clients, and per-pane `working` and `quiet_ms`; the gateway reads none of them.

These are developer-workstation observations, not a CI lane or release qualification
([Status vocabulary](#status-vocabulary)); they add no **Tested**, **Supported**, or
**Qualified** status. Not established: an end-to-end gateway creation request on `0.9.60`,
creation while Tern's session daemon runs with no window open, and a window showing a remote
host's session ([#671](https://github.com/carrythroughsystems/omp-session-gateway/issues/671)).

<a id="tern-107-hibernation-observation"></a>
### 2026-12-29 Tern 1.0.7 hibernation observation

Tern `1.0.6` turned **Hibernate idle panes** on by default on macOS and Linux. Probes on one macOS
(Apple silicon) developer workstation used Tern `1.0.7` (`e66a2e0`) and stock OMP `19.8.16` with a
synthetic key, in a Tern session daemon and an OMP home of their own. The daemon held one Tern
session and no window was open. The idle limits were 1 minute instead of the default 60.

- **Gateway creation:** a development gateway that makes the
  [keep-awake call](DECISIONS.md#2026-12-29-amendment--keep-created-tabs-awake) listed two sessions:
  one started by hand with `tern new tab`, and one created through
  `POST /api/v1/session-creations`, which reached `ready`. Only the created pane reported
  `keep_awake: true`. The hand-started session left the list about two minutes into the run, and
  its pane reported `hibernated: true`. Ninety seconds later the created session was still listed
  and its pane awake.
- **Waiting session:** a session with an open question stayed listed for the 90 seconds observed
  after an idle session beside it had left the list. Neither was exempt.
- **Older CLI:** with `tern.executable` set to Tern `0.9.30` and the `1.0.7` daemon running, creation
  still reached `ready`, the pane was not exempt, and the daemon logged `tern.keep_awake_refused`
  once.
- **`tern keep-awake BLOCK on`:** exits `0`, can be repeated, and accepts `--window KEY` before the
  block. An unknown block or window exits `1`. Tern `0.9.30` has no such command and exits `2`.
- **Inspection:** `tern inspect --json` still parses. It now also reports `hibernated`,
  `keep_awake`, and `can_sleep` on each pane; the gateway reads none of them. A sleeping pane's
  block keeps `exited: null`, so the gateway does not take it for an ended command.
- **No Tern session:** `tern new tab` failed in a daemon that held no Tern session, which the
  gateway's CLI adapter reports as an unknown start (`outcome_unknown`).

These are developer-workstation observations, not a CI lane or release qualification
([Status vocabulary](#status-vocabulary)); they add no **Tested**, **Supported**, or
**Qualified** status. Not established: the default 60-minute limit, Linux, and a window showing a
remote host's session ([#671](https://github.com/carrythroughsystems/omp-session-gateway/issues/671)).

## Device-cloud allocation observations

### 2026-10-20 BrowserStack allocation probes

The 2026-10-20
BrowserStack public-page allocations (iPad 10th/Safari 27.0 and Galaxy S26 SM-S942B/Android
16.0.0/Chrome 152.0.7977.54) are Tested allocation and retention evidence only, not qualification
of these versions or completion of the collaboration journey.
A later capability-free BrowserStack S26 probe on 2026-10-20 also observed `SM-S942U1`, as allocation evidence only.
