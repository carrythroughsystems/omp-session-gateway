import { basename, join, posix, resolve } from "node:path";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import { parsePushConfigResponse, parseSessionListResponse } from "../packages/protocol/src/validation.ts";
import { PUSH_API_VERSION, type PushDetailLevel, type SessionMetadata } from "../packages/protocol/src/types.ts";
import { AndroidBrowserCleanupError, AndroidDevtoolsConnectionError, withAndroidChrome, requireSingleDevice, parseAndroidPackageVersion, parseAlternateBouncerFocused, requireAndroidDevicePreconditions, parseKeyguardShowing, readAndroidRadioBaseline, restoreAndroidRadios, readAndroidQualificationPin, resolveAndroidBrowserTarget, parseAndroidVpnNetwork, parseGcmTransport, readPixelBaseline, ensureAndroidPublicDns,
  reconnectTailscaleVpn, runAdb, wakeAndroidDisplay, unlockAndroidKeyguard, showAndroidPinBouncer, type AndroidAdbCommand, type AndroidChromeDriver, type AndroidExecution } from "./android-device.ts";
import { closeWebApk, openWebApk, requireWebApk, webApkTasks } from "./android-webapk.ts";
import { readAndroidUi, findAndroidNotification, tapAndroidNotification, readAndroidNotificationRecords, parseAndroidNotificationRecords, notificationMatchesDigest, trackUnchangedNotificationPost, NotificationOverlapError, type AndroidUiNode, type NotificationExpectation } from "./android-notification.ts";
import { commandPushFixture, executeFixture, type FixtureExecutor, type PushFixtureLocation } from "./push-qualification-fixture.ts";
import { PUSH_FIXTURE_ASK_BODY, PUSH_FIXTURE_ASK_TITLE } from "./fixtures/push-qualification-extension.ts";
import { PAGE_PRELUDE } from "./android-leak-probe.ts";
import type { AndroidPushIdentity, AndroidPushPhase, AndroidPushRuntime, PushBrowserBaseline, PushDeviceBaseline, PushExecution, PushFixtureRole, PushTapObservation, TriageObservation } from "./android-push-qualification.ts";
import { everyError, pixelUnrestored, runWithRestoration } from "./restoration.ts";
import type { QualificationLogs } from "./qualification-logs.ts";
import { QualificationFailure, type PushBrowserStep } from "./qualification-failure.ts";
import { fleetNotificationTag } from "../packages/protocol/src/fleet-ordering.ts";
import { fleetPushSource, FLEET_PUSH_LOCAL_LABEL } from "./fleet-push-fixture.ts";
import type { FleetBadgeObservation } from "./android-push-fleet.ts";

type Scalars = Record<string, boolean | number>;

const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
/** Per-arm counts from the held observer's worker push listener and showNotification wrapper. */
const PUSH_OBSERVER_KEYS = ["pushEntered", "pushWithData", "pushJson", "pushLocalAttention", "pushRemoteAttention",
  "pushClear", "pushOther", "showCalls", "showSettled", "showRejected"] as const;
/** Running-time budget of an armed worker badge wait: 1,200 ticks of 100 ms while the worker runs. */
const BADGE_EXPECTATION_TICKS = 1_200;
/** An armed badge read stays in flight across the action that sends its push (ask, clear, restart). */
const BADGE_EXPECTATION_TIMEOUT_MS = 240_000;
const FLEET_PUSH_COUNTS = `{ entered: 0, withData: 0, json: 0, localAttention: 0, remoteAttention: 0, clear: 0, other: 0,
            shows: 0, showsSettled: 0, showsRejected: 0 }`;
/**
 * Installs the fleet badge observer and its push counters in the worker that runs this, unless it
 * already has them. Evaluates to false when the platform badge API is missing.
 */
const INSTALL_FLEET_OBSERVER = `(() => {
          if (!self.__ompQualificationBadge) {
            if (typeof navigator.setAppBadge !== "function" || typeof navigator.clearAppBadge !== "function") return false;
            const set = navigator.setAppBadge, clear = navigator.clearAppBadge;
            const state = self.__ompQualificationBadge = { set, clear, observation: null,
              setDescriptor: Object.getOwnPropertyDescriptor(navigator, "setAppBadge"),
              clearDescriptor: Object.getOwnPropertyDescriptor(navigator, "clearAppBadge") };
            navigator.setAppBadge = function(count) {
              state.observation = { count: count ?? 0, complete: count !== undefined,
                call: { method: "setAppBadge", arguments: arguments.length, argument: count === undefined ? "undefined" : count } };
              return Reflect.apply(set, this, arguments);
            };
            navigator.clearAppBadge = function() {
              state.observation = { count: 0, complete: true, call: { method: "clearAppBadge", arguments: arguments.length } };
              return Reflect.apply(clear, this, arguments);
            };
          }
          // Diagnosis only: count push events as the worker receives them and showNotification
          // calls/settlements, per arm. Closed counts; payloads never leave the worker.
          if (!self.__ompQualificationPush && typeof self.addEventListener === "function" &&
            typeof self.registration?.showNotification === "function") {
            const registration = self.registration, show = registration.showNotification;
            const push = self.__ompQualificationPush = { show, counts: ${FLEET_PUSH_COUNTS}, listener: null,
              showDescriptor: Object.getOwnPropertyDescriptor(registration, "showNotification") };
            push.listener = event => {
              const counts = push.counts;
              counts.entered++;
              try {
                if (event.data === null) return;
                counts.withData++;
                const value = event.data.json();
                counts.json++;
                if (value?.version !== 3) counts.other++;
                else if (value.type === "attention") value.source === undefined ? counts.localAttention++ : counts.remoteAttention++;
                else if (value.type === "clear") counts.clear++;
                else counts.other++;
              } catch { /* A failed read stays visible as entered without json. */ }
            };
            self.addEventListener("push", push.listener);
            registration.showNotification = function() {
              const counts = push.counts;
              counts.shows++;
              const result = Reflect.apply(show, this, arguments);
              Promise.resolve(result).then(() => { counts.showsSettled++; }, () => { counts.showsRejected++; });
              return result;
            };
          }
          return true;
        })()`;

/** Settles within `milliseconds`. A late or failed read is unknown, never an observed absence. */
async function boundedDiagnosticRead<T>(read: () => Promise<T>, milliseconds: number): Promise<{ value: T } | { timedOut: boolean }> {
  const expired = Promise.withResolvers<{ timedOut: boolean }>();
  const timer = setTimeout(() => expired.resolve({ timedOut: true }), milliseconds);
  try {
    return await Promise.race([Promise.resolve().then(read).then(value => ({ value }), () => ({ timedOut: false })), expired.promise]);
  } finally { clearTimeout(timer); }
}

/**
 * Independent observations only. Never feed these values into a qualification verdict or cache.
 * Each read settles within `boundMs`; a timed-out read is recorded as unknown, not as absence.
 */
export async function fleetAttentionDiagnostics(input: {
  command: AndroidAdbCommand; packageName: string; tag: string; session: SessionMetadata; source?: string;
  evaluate?: <T>(expression: string) => Promise<T>;
  counter?: { epoch: number; n: number };
  boundMs?: number;
}): Promise<Scalars> {
  const result: Scalars = { sampledAt: Date.now(), osReadFailed: true, processReadFailed: true,
    workerReadFailed: true, durableReadFailed: true, rateReadFailed: true,
    osReadTimedOut: false, processReadTimedOut: false, workerReadTimedOut: false, rateReadTimedOut: false,
    databasePresent: false, statePresent: false,
    workerCount: -1, versionThree: false, attention: false, sourceMatches: false,
    instanceMatches: false, requestMatches: false, identityMatches: false,
    shown: false, tombstoned: false, markPresent: false, counterKnown: input.counter !== undefined,
    markAtOrAbove: false, epochMatches: false, shownAt: -1, received: -1, sessionTouched: -1,
    webApkProcessPresent: false, webApkCached: false, webApkFrozen: false,
    chromeProcessPresent: false, chromeCached: false, chromeFrozen: false,
    webApkRateLimited: -1, chromeRateLimited: -1, rateLimitAgeMs: -1,
    ...Object.fromEntries(PUSH_OBSERVER_KEYS.map(key => [key, -1])),
    // The accepted ledger does not retain the push's send timestamp or sequence. Do not label
    // the ask timestamp (producer trigger) or worker persistence time as transport send time.
    pushTimeKnown: false };
  const read = async <T>(name: "os" | "rate" | "process" | "worker", action: () => Promise<T>): Promise<T | undefined> => {
    const settled = await boundedDiagnosticRead(action, input.boundMs ?? 3_000);
    if ("value" in settled) return settled.value;
    result[`${name}ReadTimedOut`] = settled.timedOut;
    return undefined;
  };
  const packages = [["webApk", input.packageName], ["chrome", "com.android.chrome"]] as const;
  const dump = await read("os", () => input.command("exec-out", "dumpsys", "notification", "--noredact"));
  // NotificationManagerService logs each post it sheds (enqueue rate) or refuses (per-app cap).
  const rates = await read("rate", () => input.command("shell", "logcat -d -b system -v epoch -s NotificationService; echo DEVICE_EPOCH:$(date +%s)"));
  if (rates !== undefined) {
    try {
      const now = Number(/DEVICE_EPOCH:(\d+)/u.exec(rates)?.[1]) * 1000;
      const refused = rates.split("\n").filter(line => /\bNotificationService\b/u.test(line) && /\bShedding\b|Not showing more/u.test(line));
      let latest = -1;
      for (const [prefix, name] of packages) {
        const owned = refused.filter(line => new RegExp(`package=${escapeRegExp(name)}(?:\\s|$)`, "u").test(line));
        result[`${prefix}RateLimited`] = owned.length;
        for (const line of owned) {
          const at = Number(/^\s*(\d+(?:\.\d+)?)\s/u.exec(line)?.[1]) * 1000;
          if (Number.isFinite(at)) latest = Math.max(latest, at);
        }
      }
      if (latest >= 0 && Number.isFinite(now)) result.rateLimitAgeMs = Math.max(0, Math.round(now - latest));
      result.rateReadFailed = false;
    } catch { /* No log line or identifier leaves this function. */ }
  }
  // Sample freezer state before evaluating the worker: evaluation itself may affect scheduling.
  const processes = await read("process", () => input.command("shell", "dumpsys", "activity", "processes"));
  if (processes !== undefined) {
    try {
      const blocks = processes.split(/\n\s*\*APP\*/u).slice(1);
      for (const [prefix, name] of packages) {
        const owned = blocks.filter(block => new RegExp(`(?:^|[\\s:/])${escapeRegExp(name)}(?:[\\s:/}]|$)`, "u").test(block.split("\n", 1)[0]!));
        result[`${prefix}ProcessPresent`] = owned.length > 0;
        result[`${prefix}Cached`] = owned.some(block => /\bcached=true\b/u.test(block));
        result[`${prefix}Frozen`] = owned.some(block => /\bisFrozen=true\b/u.test(block));
      }
      result.processReadFailed = false;
    } catch { /* No process dump or identifiers leave this function. */ }
  }
  if (input.evaluate !== undefined) {
    const evaluate = input.evaluate;
    const sessionKey = `${input.source ?? "local"}\0${input.session.instanceId}`;
    const requestKey = `${sessionKey}\0${input.session.ask?.requestId ?? ""}`;
    const value = await read("worker", () => evaluate<Scalars>(`(async () => {
      const notices = await self.registration.getNotifications({tag:${JSON.stringify(input.tag)}});
      const data = notices[0]?.data;
      const result = {workerReadFailed:false,workerCount:notices.length,
        versionThree:data?.version===3,attention:data?.type==="attention",
        sourceMatches:data?.source===${JSON.stringify(input.source) ?? "undefined"},
        instanceMatches:data?.instanceId===${JSON.stringify(input.session.instanceId)},
        requestMatches:data?.requestId===${JSON.stringify(input.session.ask?.requestId) ?? "undefined"},
        durableReadFailed:true,databasePresent:false,statePresent:false,shown:false,tombstoned:false,
        shownAt:-1,markPresent:false,epochMatches:false,markAtOrAbove:false,received:-1,sessionTouched:-1};
      // Per-arm push-entry and showNotification counts from the held observer, read before any await.
      const counts=self.__ompQualificationPush?.counts, count=key=>Number.isSafeInteger(counts?.[key])?counts[key]:-1;
      Object.assign(result,{pushEntered:count("entered"),pushWithData:count("withData"),pushJson:count("json"),
        pushLocalAttention:count("localAttention"),pushRemoteAttention:count("remoteAttention"),pushClear:count("clear"),
        pushOther:count("other"),showCalls:count("shows"),showSettled:count("showsSettled"),showRejected:count("showsRejected")});
      try {
        result.databasePresent=(await indexedDB.databases()).some(db=>db.name==="omp-notification-ordering");
        if (!result.databasePresent) { result.durableReadFailed=false; return result; }
        const opened=Promise.withResolvers(), request=indexedDB.open("omp-notification-ordering");
        request.onupgradeneeded=()=>{request.transaction.abort();opened.reject(Error("worker database changed"));};
        request.onerror=request.onblocked=()=>opened.reject(Error("worker database unavailable"));
        request.onsuccess=()=>opened.resolve(request.result);
        const db=await opened.promise;
        let state;
        try {
          const read=Promise.withResolvers();
          const transaction=db.transaction("state","readonly"), request=transaction.objectStore("state").get("worker");
          transaction.oncomplete=()=>read.resolve(request.result);
          transaction.onerror=transaction.onabort=()=>read.reject(Error("worker state unavailable"));
          state=await read.promise;
        } finally { db.close(); }
        result.statePresent=state!==undefined;
        const shown=state?.shown?.[${JSON.stringify(requestKey)}], mark=state?.marks?.[${JSON.stringify(sessionKey)}];
        const touched=state?.touched?.[${JSON.stringify(sessionKey)}];
        result.shown=typeof shown==="number";
        result.shownAt=Number.isSafeInteger(shown)?shown:-1;
        result.tombstoned=typeof state?.tombstones?.[${JSON.stringify(requestKey)}]==="number";
        result.markPresent=typeof mark==="number";
        // Pushes the worker has reduced, and that count when this session last received one.
        result.received=Number.isSafeInteger(state?.received)?state.received:-1;
        result.sessionTouched=Number.isSafeInteger(touched)?touched:-1;
        result.epochMatches=state?.epoch===${input.counter?.epoch ?? -1};
        result.markAtOrAbove=${input.counter !== undefined}&&result.epochMatches&&typeof mark==="number"&&mark>=${input.counter?.n ?? -1};
        result.durableReadFailed=false;
      } catch { /* Read-only diagnostic; retain unavailable state, not private errors. */ }
      return result;
    })()`));
    if (value !== undefined) {
      // Whitelist and type-check the worker projection, even if the browser returns extra data.
      for (const key of ["workerReadFailed", "durableReadFailed", "databasePresent", "statePresent", "versionThree", "attention",
        "sourceMatches", "instanceMatches", "requestMatches", "shown", "tombstoned", "markPresent", "epochMatches", "markAtOrAbove"])
        if (typeof value?.[key] === "boolean") result[key] = value[key]!;
      for (const key of ["workerCount", "shownAt", "received", "sessionTouched", ...PUSH_OBSERVER_KEYS])
        if (typeof value?.[key] === "number" && Number.isSafeInteger(value[key])) result[key] = value[key]!;
      result.identityMatches = result.workerCount === 1 && ["versionThree", "attention", "sourceMatches", "instanceMatches", "requestMatches"].every(key => result[key] === true);
    }
  }
  for (const [prefix, name] of packages) {
    result[`${prefix}Count`] = -1; result[`${prefix}AttentionTotal`] = -1;
    result[`${prefix}GroupChild`] = false; result[`${prefix}GroupSummary`] = false;
    result[`${prefix}PostPushDeltaMs`] = -1;
    result[`${prefix}PostAskDeltaMs`] = -1; result[`${prefix}PostShownDeltaMs`] = -1;
    try {
      if (dump === undefined) continue;
      const records = parseAndroidNotificationRecords(dump, name), matches = records.filter(record => record.tag.endsWith(input.tag));
      result[`${prefix}Count`] = matches.length;
      result[`${prefix}AttentionTotal`] = records.filter(record => record.tag.includes("omp-attention-")).length;
      for (const record of matches) {
        const flags = Number(record.text.match(/\bflags=(0x[0-9a-f]+|\d+)\b/iu)?.[1] ?? 0);
        const summary = (flags & 0x200) !== 0 || /\bisGroupSummary=true\b/u.test(record.text);
        const grouped = /\b(?:g|groupKey|mGroupKey|mOverrideGroupKey)=(?!null\b)[^\s)]+/u.test(record.text);
        if (summary) result[`${prefix}GroupSummary`] = true;
        else if (grouped) result[`${prefix}GroupChild`] = true;
      }
      if (matches.length === 1) {
        const since = Date.parse(input.session.ask?.since ?? "");
        if (Number.isFinite(since)) result[`${prefix}PostAskDeltaMs`] = matches[0]!.postedAt - since;
        if (typeof result.shownAt === "number" && result.shownAt >= 0) result[`${prefix}PostShownDeltaMs`] = matches[0]!.postedAt - result.shownAt;
      }
      result.osReadFailed = false;
    } catch { /* Keep unknown counts distinct from observed absence. */ }
  }
  result.elapsedMs = Date.now() - Number(result.sampledAt);
  return result;
}

export interface AndroidPushRuntimeOptions {
  readonly fixtureBase?: string;
  readonly fixtureBinary?: string;
  readonly fixtureBun?: string;
  readonly fixtureScripts?: string;
  readonly execute?: FixtureExecutor;
  readonly executeWithContext?: (argv: readonly string[], execution: PushExecution | undefined) => ReturnType<FixtureExecutor>;
  readonly gatewayLogsDiscarded?: () => Promise<boolean>;
  readonly qualificationLogs?: Pick<QualificationLogs, "begin" | "end" | "healthy">;
  readonly browserFailure?: QualificationLogs["browserFailure"];
  readonly execution?: PushExecution;
  readonly nextFailureId?: () => number;
}

export async function gatewayRawLogsDiscarded(execute: FixtureExecutor): Promise<boolean> {
  const home = await execute(["python3", "-c", "import os; print(os.path.expanduser('~'))"]);
  const directory = home.stdout.trim();
  if (home.exitCode !== 0 || !/^\/[^\r\n\0]+$/u.test(directory) || directory.length > 4096) return false;
  const plist = posix.join(directory, "Library/LaunchAgents/omp-session-gateway.plist");
  const stdout = await execute(["plutil", "-extract", "StandardOutPath", "raw", "-o", "-", plist]);
  const stderr = await execute(["plutil", "-extract", "StandardErrorPath", "raw", "-o", "-", plist]);
  return stdout.exitCode === 0 && stderr.exitCode === 0 && stdout.stdout.trim() === "/dev/null" && stderr.stdout.trim() === "/dev/null";
}

export function matchesPushDeliverySnapshot(session: SessionMetadata, candidates: readonly (SessionMetadata | undefined)[]): boolean {
  return session.ask !== undefined && candidates.some(current => current?.instanceId === session.instanceId &&
    current.generation === session.generation && current.ask?.requestId === session.ask?.requestId);
}

export function qualificationPushAliasFor(session: SessionMetadata, candidates: readonly (SessionMetadata | undefined)[]): number | undefined {
  const matches = candidates.filter(current => current !== undefined && current.inputRequired && current.canControl &&
    matchesPushDeliverySnapshot(session, [current]));
  const alias = matches.length === 1 ? matches[0]?.qualificationPushAlias : undefined;
  return typeof alias === "number" && Number.isSafeInteger(alias) && alias > 0 ? alias : undefined;
}

/** Diagnostic/fallback paths must not turn typed failures or unresolved cleanup into success. */
export function rethrowPushSafetyFailure(error: unknown): void {
  if (pixelUnrestored(error) || !everyError(error, nested =>
    !(nested instanceof QualificationFailure) && !(nested instanceof NotificationOverlapError))) throw error;
}

/** An independent cleanup failure is a harness root; only its containment consequence is collateral. */
export function pushBrowserCleanupFailure(error: AndroidBrowserCleanupError, nextFailureId: () => number): AggregateError {
  const observations = { remainingResources: error.remainingResources, cleanupVerified: false, mutationReconciled: false };
  const origin = new QualificationFailure({ id: nextFailureId(), lane: "androidPushCleanup", step: "browser",
    class: "harness", reason: "containment_unproven", operation: "unknown", elapsedMs: 0, observations });
  const collateral = new QualificationFailure({ id: nextFailureId(), lane: "androidPushCleanup", step: "containment",
    class: "collateral", reason: "dependency_failed", originIds: [origin.evidence.id], operation: "unknown", elapsedMs: 0, observations });
  return Object.assign(new AggregateError([...error.errors, origin, collateral], "Android Push browser containment unproven", { cause: error }), { pixelUnrestored: true });
}

/** Reads only an existing worker; no page navigation or fabricated notification can satisfy this. */
export async function observePushDeliveryRequest(driver: Pick<AndroidChromeDriver, "browserSend" | "sessionSend">,
  origin: string, session: SessionMetadata): Promise<boolean> {
  if (session.ask === undefined) return false;
  const inventory = await driver.browserSend("Target.getTargets");
  const workers = Array.isArray(inventory.targetInfos) ? inventory.targetInfos.filter((target: Record<string, unknown>) =>
    target.type === "service_worker" && typeof target.url === "string" && target.url.startsWith(`${origin}/`)) : [];
  if (workers.length !== 1 || typeof workers[0].targetId !== "string") return false;
  const attached = await driver.browserSend("Target.attachToTarget", { targetId: workers[0].targetId, flatten: true });
  if (typeof attached.sessionId !== "string") return false;
  try {
    const response = await driver.sessionSend(attached.sessionId, "Runtime.evaluate", {
      expression: `(async()=>{const ns=await self.registration.getNotifications({tag:${JSON.stringify(`omp-attention-${session.instanceId}`)}});return ns.length===1&&ns[0].data?.type==='attention'&&ns[0].data?.instanceId===${JSON.stringify(session.instanceId)}&&ns[0].data?.requestId===${JSON.stringify(session.ask.requestId)};})()`,
      awaitPromise: true, returnByValue: true,
    });
    return response.exceptionDetails === undefined && typeof response.result === "object" && response.result !== null && "value" in response.result && response.result.value === true;
  } finally { await driver.browserSend("Target.detachFromTarget", { sessionId: attached.sessionId }); }
}

export function isPushNotificationRoute(value: unknown, origin: string): boolean {
  if (typeof value !== "string") return false;
  try {
    const url = new URL(value);
    return url.origin === origin && (url.pathname === "/collab" || url.pathname.startsWith("/collab/"));
  } catch { return false; }
}

export function observePushLaunch(session: Pick<SessionMetadata, "generation" | "ask">, postData: unknown):
  { currentGeneration: boolean; currentRequest: boolean; modeMatches: boolean } {
  const invalid = { currentGeneration: false, currentRequest: false, modeMatches: false };
  if (typeof postData !== "string") return invalid;
  let body: unknown;
  try { body = JSON.parse(postData); } catch { return invalid; }
  if (typeof body !== "object" || body === null || Array.isArray(body)) return invalid;
  return { currentGeneration: "generation" in body && body.generation === session.generation,
    currentRequest: session.ask !== undefined && "requestId" in body && body.requestId === session.ask.requestId,
    modeMatches: "mode" in body && body.mode === "control" };
}

/** CORS admission cannot mint a capability; every other request to a launch route still counts. */
export function pushLaunchRequestKind(url: string, method: unknown): "preflight" | "launch" | undefined {
  if (!/\/api\/v1\/sessions\/[^/]+\/launch$/u.test(url)) return;
  return method === "OPTIONS" ? "preflight" : "launch";
}

type PermissionConnection = (run: (driver: Pick<AndroidChromeDriver, "browserSend">) => Promise<void>, execution?: AndroidExecution) => Promise<void>;

interface PushWorkerObserver {
  /** `timeoutMs` keeps a read in flight past the default per-call timeout. */
  evaluate<T>(expression: string, timeoutMs?: number): Promise<T>;
  close(): Promise<void>;
}

/** Admit while warm; keep only the existing worker attached, never a page or a fabricated event. */
export async function holdPushWorkerObserver(origin: string, execution?: AndroidExecution,
  connect: typeof withAndroidChrome = withAndroidChrome): Promise<PushWorkerObserver> {
  const ready = Promise.withResolvers<PushWorkerObserver>(), release = Promise.withResolvers<void>();
  let ended: unknown, closed = false, closing: Promise<void> | undefined;
  const session = connect(async driver => {
    const inventory = await driver.browserSend("Target.getTargets");
    const workers = Array.isArray(inventory.targetInfos) ? inventory.targetInfos.filter((target: Record<string, unknown>) =>
      target.type === "service_worker" && target.url === `${origin}/service-worker.js`) : [];
    if (workers.length !== 1) throw new Error("fleet worker observer unavailable");
    const attached = await driver.browserSend("Target.attachToTarget", { targetId: workers[0].targetId, flatten: true });
    if (typeof attached.sessionId !== "string") throw new Error("fleet worker attachment unavailable");
    const sessionId = attached.sessionId;
    const lifecycle = { detached: 0, destroyed: 0, changed: 0, identityChanged: 0, sameScriptCreated: 0 };
    const stopEvents = driver.onEvent((method, parameters) => {
      if (method === "Target.detachedFromTarget" && parameters.sessionId === sessionId) lifecycle.detached++;
      if (method === "Target.targetDestroyed" && parameters.targetId === workers[0].targetId) lifecycle.destroyed++;
      const info = parameters.targetInfo as Record<string, unknown> | undefined;
      if (method === "Target.targetInfoChanged" && info !== undefined && info.targetId === workers[0].targetId) {
        lifecycle.changed++;
        if (info.type !== "service_worker" || info.url !== `${origin}/service-worker.js`) lifecycle.identityChanged++;
      }
      if (method === "Target.targetCreated" && info?.targetId !== workers[0].targetId &&
        info?.type === "service_worker" && info.url === `${origin}/service-worker.js`) lifecycle.sameScriptCreated++;
    });
    const abort = () => release.reject(execution?.signal.reason ?? new Error("fleet worker observer cancelled"));
    const timer = setTimeout(() => release.reject(new AndroidDevtoolsConnectionError("protocol_timeout", "Fleet worker observer lifetime exceeded")),
      Math.max(1, Math.min(30 * 60_000, execution === undefined ? Infinity : execution.deadline - performance.now())));
    execution?.signal.addEventListener("abort", abort, { once: true });
    if (execution?.signal.aborted) abort();
    try {
      await runWithRestoration("fleet observer attachment", async () => {
        // Discovery is read-only. Same-script targets are diagnostic candidates, not proof of
        // registration identity: never replace the attachment or re-arm badge state from them.
        await driver.browserSend("Target.setDiscoverTargets", { discover: true });
        ready.resolve({
          async evaluate<T>(expression: string, timeoutMs?: number): Promise<T> {
            if (ended !== undefined) throw ended;
            if (closed) throw new Error("fleet worker observer already closed");
            const before = { ...lifecycle };
            let result: Record<string, unknown>;
            try {
              result = await driver.sessionSend(sessionId, "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true },
                timeoutMs === undefined ? undefined : { timeoutMs });
            }
            catch (error) {
              let inventory = "not_probed", context = "not_probed";
              let processes: { total: number; cached: number; frozen: number } | undefined;
              if (error instanceof AndroidDevtoolsConnectionError && error.kind === "protocol_timeout") {
                try {
                  const dump = await runAdb(driver.serial, ["shell", "dumpsys", "activity", "processes"],
                    { timeoutMs: 5_000, ...(execution === undefined ? {} : { signal: execution.signal }) });
                  const owned = dump.split(/\n\s*\*APP\*/u).slice(1).filter(block => {
                    const header = block.split("\n", 1)[0] ?? "";
                    return header.includes(driver.packageName) || header.includes("org.chromium.webapk.");
                  });
                  processes = { total: owned.length, cached: owned.filter(block => /\bcached=true\b/u.test(block)).length,
                    frozen: owned.filter(block => /\bisFrozen=true\b/u.test(block)).length };
                } catch { /* Diagnostic unavailability must not replace the original timeout. */ }
                // Diagnose only after the original verdict is fixed. These read-only probes
                // never resubmit the failed expression or attach/wake another target.
                try {
                  const targets = await driver.browserSend("Target.getTargets");
                  const same = Array.isArray(targets.targetInfos) ? targets.targetInfos.filter((target: Record<string, unknown>) =>
                    target.type === "service_worker" && target.url === `${origin}/service-worker.js`) : [];
                  inventory = same.length === 1 ? same[0].targetId === workers[0].targetId ? "same" : "replaced" :
                    same.length === 0 ? "missing" : "ambiguous";
                } catch { inventory = "failed"; }
                try {
                  const probe = await driver.sessionSend(sessionId, "Runtime.evaluate", { expression: "1", returnByValue: true });
                  context = probe.exceptionDetails === undefined && (probe.result as { value?: unknown } | undefined)?.value === 1 ?
                    "responsive" : "invalid";
                } catch { context = "failed"; }
              }
              // Only closed counters enter the private chain; no expression, URL, target/session
              // identifier or protocol payload. A quiet timeout does not prove a busy worker.
              if (error instanceof Error) error.cause = new AggregateError(error.cause === undefined ? [] : [error.cause],
                `Fleet worker lifecycle: ${JSON.stringify({ before, after: lifecycle, inventory, context, processes })}`);
              throw error;
            }
            if (result.exceptionDetails !== undefined || result.result === null || typeof result.result !== "object" || !("value" in result.result)) {
              throw new Error("fleet worker observation failed");
            }
            return result.result.value as T;
          },
          close() {
            closed = true;
            return closing ??= (async () => { release.resolve(); await session; })();
          },
        });
        await release.promise;
      },
        [async () => { await driver.browserSend("Target.detachFromTarget", { sessionId }); }]);
    } finally { stopEvents(); clearTimeout(timer); execution?.signal.removeEventListener("abort", abort); }
  }, { port: 9237, launchBrowser: false, ...(execution === undefined ? {} : { execution }) });
  void session.catch(error => { ended = error; ready.reject(error); });
  return ready.promise;
}

export function ownedPushForwards(list: string, serial: string, socket: string): string[] {
  const forwards: string[] = [];
  for (const line of list.split("\n")) {
    const [device, port, target] = line.trim().split(/\s+/u);
    if (port !== "tcp:9237" && port !== "tcp:9238") continue;
    if (device !== serial || target !== socket) throw new Error("Android Push debug forward belongs to another connection");
    forwards.push(port);
  }
  return forwards;
}

// Chrome removes CDP permission overrides when their browser connection closes.
// Keep this browser-only connection (no page target) alive for the negative window.
export async function holdAndroidNotificationDenial(origin: string, connect: PermissionConnection = (run, execution) =>
  withAndroidChrome(run, { port: 9237, launchBrowser: false, ...(execution === undefined ? {} : { execution }) }),
  execution?: AndroidExecution): Promise<() => Promise<void>> {
  const ready = Promise.withResolvers<() => Promise<void>>();
  const release = Promise.withResolvers<void>();
  const session = connect(async driver => {
    await driver.browserSend("Browser.setPermission", { permission: { name: "notifications" }, setting: "denied", origin });
    let closing: Promise<void> | undefined;
    ready.resolve(() => closing ??= runWithRestoration("Android notification permission", async () => {
      await driver.browserSend("Browser.getVersion");
    }, [async () => { release.resolve(); await session; }]));
    const cancel = () => release.resolve();
    execution?.signal.addEventListener("abort", cancel, { once: true });
    const timer = execution === undefined ? undefined : setTimeout(cancel, Math.max(1, execution.deadline - performance.now()));
    if (execution?.signal.aborted) cancel();
    try { await release.promise; }
    finally { clearTimeout(timer); execution?.signal.removeEventListener("abort", cancel); }
  }, execution);
  void session.catch(error => ready.reject(error));
  return ready.promise;
}

interface NotificationAuthenticationRuntime {
  readonly command: AndroidAdbCommand;
  readonly revealPin: () => Promise<void>;
  readonly unlock: () => Promise<void>;
  readonly wait: (test: () => Promise<boolean>, name: string, milliseconds: number) => Promise<void>;
}

/** Authenticate the tap-created bouncer without replacing its pending notification action. */
export async function authenticateAndroidNotification(runtime: NotificationAuthenticationRuntime): Promise<void> {
  const locked = async () => parseKeyguardShowing(await runtime.command("shell", "dumpsys", "window"));
  if (!await locked()) return;
  const surface = async (): Promise<AndroidUiNode[] | undefined> => {
    if (!await locked()) return;
    let nodes: AndroidUiNode[];
    try { nodes = await readAndroidUi(runtime.command); }
    catch (error) { rethrowPushSafetyFailure(error); if (!await locked()) return; throw error; }
    // Authentication can finish while UIAutomator is capturing the old bouncer.
    return await locked() ? nodes : undefined;
  };
  let alternate = false;
  await runtime.wait(async () => {
    const nodes = await surface();
    if (nodes === undefined) return true;
    // The View keyguard marks its fingerprint bouncer; the Compose keyguard shows it as its own window.
    alternate = nodes.some(node => node.resource === "com.android.systemui:id/alternate_bouncer") ||
      parseAlternateBouncerFocused(await runtime.command("shell", "dumpsys", "window"));
    return alternate || nodes.filter(node => node.systemInput).length === 1;
  }, "notification authentication surface", 15_000);
  if (!await locked()) return;
  if (alternate) await runtime.revealPin();
  await runtime.wait(async () => {
    const nodes = await surface();
    return nodes === undefined || nodes.filter(node => node.systemInput).length === 1;
  }, "notification PIN bouncer", 15_000);
  if (!await locked()) return;
  await runtime.unlock();
  await runtime.wait(async () => !await locked(), "notification keyguard dismissal", 20_000);
}

/** The installed app's device-local triage controls; `$ID` is the row's escaped instance ID. */
const TRIAGE_CONTROLS = {
  hold: '#tray[data-panel="options"] .hero-hold',
  requeue: 'div.held-row[data-instance-id="$ID"] .held-requeue',
  hide: '.working-row-frame:has(> button.working-row[data-instance-id="$ID"]) .dismiss-session',
  undo: '#tray[open][data-panel="undo"] #undo-dismissal',
  showAll: "aside.dismissed-control > button",
} as const;
/** The app's Hold and Hide stores (apps/web/src/app.ts); records carry instance IDs, never capabilities. */
const LOCAL_TRIAGE_KEYS = ["omp.sessions.held-asks.v1", "omp.sessions.dismissed.v1", "omp.sessions.held-asks.v2", "omp.sessions.dismissed.v2"];
const DIRECTORY_STATE = `(() => {
  const ids = selector => [...document.querySelectorAll(selector)].map(element => element.dataset.instanceId ?? "");
  const pill = document.querySelector("#directory-count");
  const count = pill === null || pill.hidden ? "" : pill.textContent ?? "";
  const waiting = /^(\\d+) waiting(?: · (\\d+) held)?$/u.exec(count);
  const live = /^Live · (\\d+)$/u.exec(count);
  const hidden = /^(\\d+) hidden on this device$/u.exec(document.querySelector("aside.dismissed-control > span")?.textContent ?? "");
  return { waiting: [...ids("article.queue-hero"), ...ids("button.queue-row")], held: ids("div.held-row"), working: ids("button.working-row"),
    hidden: hidden === null ? 0 : Number(hidden[1]), allHeld: document.querySelector(".all-held-summary") !== null,
    pending: waiting === null ? 0 : Number(waiting[1]), heldCount: waiting?.[2] === undefined ? 0 : Number(waiting[2]),
    live: live === null ? 0 : Number(live[1]), toast: document.querySelector('#tray[open][data-panel="undo"]') !== null };
})()`;

/**
 * Admission is the fleet contract, not one handset: any identified Pixel on Android 13+ (runtime
 * POST_NOTIFICATIONS exists from 13). The orchestrator's own device gate uses the same prefix test;
 * the first version pinned the exact model of the first phone, and the next phone was refused by a
 * message blaming notification permissions.
 */
export function requireAndroidPushDevice(model: string, androidRelease: string): void {
  if (!model.startsWith("Pixel ")) throw new Error(`Android Push requires a Pixel; attached model is ${JSON.stringify(model)}`);
  const major = Number.parseInt(androidRelease, 10);
  if (!Number.isInteger(major) || major < 13) throw new Error(`Android Push requires Android 13 or newer for runtime notification permissions; attached release is ${JSON.stringify(androidRelease)}`);
}

export function createAndroidPushRuntime(identity: Pick<AndroidPushIdentity, "origin" | "omp"> & Partial<Pick<AndroidPushIdentity, "candidate">>, options: AndroidPushRuntimeOptions = {}): AndroidPushRuntime {
  const base = options.fixtureBase ?? posix.join(homedir(), ".local/share/omp-session-gateway/qualification/dev/androidPush/fixtures");
  let serial: string | undefined;
  let packageName: string | undefined;
  let currentEpoch: string | undefined;
  let selectedDetail: PushDetailLevel = "private";
  const remote = fleetPushSource(identity.origin);
  const remoteIds = new Set<string>();
  let fleetPrepared = false, fleetEnabled = false, fleetRevoked = false;
  let fleetObserver: PushWorkerObserver | undefined;
  const fleetRoot = (epoch: string) => posix.join(base, `fleet-${epoch}`);
  let observationArmed = false;
  let observedTopics: string[] = [];
  let releasePermission: (() => Promise<void>) | undefined;
  let baselineRecords = new Map<string, number>();
  const observedPosts = new Map<string, { key: string; postedAt: number }>();
  type WorkerIdentity = { count: number; version?: number; type?: string; source?: string; instanceId?: string; requestId?: string };
  const verifiedWorkerPosts = new Map<string, { key: string; postedAt: number; metadata: WorkerIdentity; generation?: number }>();
  const clearedWorkerPosts = new Map<string, boolean>();
  const presentWorkerTopics = new Set<string>();
  let execution = options.execution;
  let phase: AndroidPushPhase = "baseline_captured";
  let failureId = 0;
  let connectionDiagnosticWritten = false;
  const localFailureId = options.nextFailureId ?? (() => ++failureId);
  const nextFailureId = () => (execution?.nextFailureId ?? localFailureId)();
  const chrome: typeof withAndroidChrome = async (run, context) => {
    try { return await withAndroidChrome(run, context); }
    catch (error) {
      if (error instanceof AndroidBrowserCleanupError) throw pushBrowserCleanupFailure(error, nextFailureId);
      if (error instanceof AndroidDevtoolsConnectionError) throw new QualificationFailure({
        id: nextFailureId(), lane: "androidPush", step: phase, class: "harness", reason: "invalid_evidence",
        operation: "unknown", elapsedMs: 0, observations: { transportFailure: true },
      }, { cause: error });
      throw error;
    }
  };
  const execute: FixtureExecutor = argv => options.executeWithContext === undefined ?
    (options.execute ?? executeFixture)(argv) : options.executeWithContext(argv, execution);
  const checkExecution = () => {
    if (execution === undefined) return;
    if (execution.signal.aborted) rethrowPushSafetyFailure(execution.signal.reason);
    if (execution.signal.aborted || performance.now() >= execution.deadline) throw new QualificationFailure({
      id: nextFailureId(), lane: "androidPush", step: phase, reason: "deadline_exceeded", class: "harness",
      operation: "unknown", elapsedMs: 0, observations: { controllerDeadline: true } },
      execution.signal.aborted ? { cause: execution.signal.reason } : undefined);
  };
  const deliveryTimeout = (cause: unknown) => new QualificationFailure({
    id: nextFailureId(), lane: "androidPush", step: phase, reason: "delivery_timeout", class: "harness",
    operation: "read_only", elapsedMs: 0, observations: {} }, { cause });
  const checkDeliveryExecution = (cause?: unknown) => {
    if (execution !== undefined && (execution.signal.aborted || performance.now() >= execution.deadline)) {
      throw deliveryTimeout(cause ?? (execution.signal.aborted ? execution.signal.reason : new Error("Android Push execution deadline")));
    }
  };
  const privacyFailure = (options?: ErrorOptions) => new QualificationFailure({ id: nextFailureId(), lane: "androidPush", step: phase,
    class: "product", reason: "privacy_failed", operation: "read_only", elapsedMs: 0, observations: {} }, options);
  const logEvidence = async <T>(read: () => Promise<T>): Promise<T> => {
    try { return await read(); }
    catch (error) { rethrowPushSafetyFailure(error); throw new QualificationFailure({ id: nextFailureId(), lane: "androidPush", step: phase,
      class: "harness", reason: "invalid_evidence", operation: "read_only", elapsedMs: 0, observations: {} }, { cause: error }); }
  };
  // Neither root's label is a prefix of the other's: notification bodies carry the label.
  const location = (epoch: string, role: PushFixtureRole = "primary"): PushFixtureLocation => ({
    root: role === "remote" ? posix.join(fleetRoot(epoch), "omp-push-remote") : posix.join(base, role === "primary" ? `omp-push-${epoch}` : `omp-push-b-${epoch}`), epoch,
    bun: options.fixtureBun ?? process.execPath,
    binary: options.fixtureBinary ?? process.env.OMP_PUSH_FIXTURE_BINARY ?? "",
    scripts: options.fixtureScripts ?? resolve(import.meta.dir) });
  const boundedAdb = (device: string | undefined, args: readonly string[], timeoutMs?: number) => {
    checkExecution();
    const current = execution;
    return runAdb(device, args, current === undefined ? timeoutMs === undefined ? {} : { timeoutMs } : {
      timeoutMs: Math.max(1, Math.min(timeoutMs ?? Infinity, current.deadline - performance.now())),
      signal: current.signal,
    });
  };
  const selectDevice = async () => serial ??= await requireSingleDevice((...args) => boundedAdb(undefined, args));
  const command: AndroidAdbCommand = async (...args) => boundedAdb(await selectDevice(), args);
  const mutate: AndroidAdbCommand = async (...args) => { await runtime.beforeEffect(); return command(...args); };
  const wake = async () => {
    await selectDevice();
    if (await wakeAndroidDisplay(mutate, milliseconds => runtime.pause(milliseconds), () => unlockAndroidKeyguard(serial!, undefined, undefined, execution)) !== "Awake") {
      throw new Error("Android Push display did not unlock");
    }
  };
  const wait = async (test: () => Promise<boolean>, name: string, milliseconds = 60_000) => {
    const deadline = performance.now() + milliseconds;
    try {
      while (performance.now() < deadline) {
        checkDeliveryExecution();
        const passed = await test();
        checkDeliveryExecution();
        if (performance.now() >= deadline) break;
        if (passed) return;
        await runtime.pause(500);
      }
    } catch (error) {
      rethrowPushSafetyFailure(error);
      checkDeliveryExecution(error);
      throw error;
    }
    throw new Error(`Android Push ${name} unavailable`);
  };
  const targetForOrigin = async (driver: AndroidChromeDriver): Promise<string | undefined> => {
    const result = await driver.browserSend("Target.getTargets");
    if (!Array.isArray(result.targetInfos)) throw new Error("Android target inventory unavailable");
    const targets = result.targetInfos.filter((target: unknown) => typeof target === "object" && target !== null && "type" in target &&
      target.type === "page" && "url" in target && typeof target.url === "string" && target.url.startsWith(`${identity.origin}/`));
    if (targets.length > 1) throw new Error("multiple pages for the Push origin; close them before qualification");
    const target = targets[0];
    return typeof target?.targetId === "string" ? target.targetId : undefined;
  };
  const navigateRoot = async (driver: AndroidChromeDriver) => {
    await runtime.beforeEffect();
    try { await driver.navigate(`${identity.origin}/`); }
    catch (error) { rethrowPushSafetyFailure(error); throw new Error("Android Push directory did not load", { cause: error }); }
  };
  type PageOperation = "select" | "coverage" | "revoke" | "audit" | "browser" | "detail" | "openPwa" |
    "triage" | "replay" | "dismissOwned" | "permission" | "network" | "sinks" | "cleanupNotifications" |
    "cleanupSubscription" | "cleanupBrowser";
  const evaluation = async <T>(site: string, action: () => Promise<T>): Promise<T> => {
    try { return await action(); }
    catch (error) {
      // Private cause chain only: static categories and an ordinal, never expression/URL/target.
      if (error instanceof Error) error.cause = new AggregateError(
        error.cause === undefined ? [] : [error.cause], `Android Push evaluate site: ${site}`);
      throw error;
    }
  };
  const page = async <T>(operation: PageOperation, action: (driver: AndroidChromeDriver) => Promise<T>, navigate = false,
    baseline?: { step: PushBrowserStep }): Promise<T> => {
    if (baseline !== undefined) baseline.step = "browser_wake";
    await wake();
    if (baseline !== undefined) baseline.step = "browser_webapk";
    packageName ??= await requireWebApk(command, identity.origin);
    await openWebApk(mutate, packageName);
    await runtime.beforeEffect();
    if (baseline !== undefined) baseline.step = "browser_forward";
    return chrome(async raw => {
      let stage = "context", ordinal = 0;
      const driver: AndroidChromeDriver = { ...raw,
        evaluate: <V>(expression: string) => evaluation(`page/${operation}/${stage}/${++ordinal}`, () => raw.evaluate<V>(expression)),
        send: (method, params) => method === "Runtime.evaluate" ?
          evaluation(`page/${operation}/${stage}/${++ordinal}`, () => raw.send(method, params)) : raw.send(method, params),
      };
      if (baseline !== undefined) baseline.step = "browser_target";
      let target: string | undefined;
      await wait(async () => { target = await targetForOrigin(driver); return target !== undefined; }, "WebAPK target");
      if (baseline !== undefined) baseline.step = "browser_attach";
      await driver.attachTab(target!);
      if (baseline !== undefined) baseline.step = "browser_context";
      await driver.evaluate("document.readyState");
      stage = "document";
      // The target keeps the origin URL while its document is a chrome-error:// page (the app
      // launched while the gateway was unreachable). Such a document has no service worker and
      // no secure context, so every page-side step would fail inside it: load the directory.
      const document = await driver.evaluate<{ href: string; secure: boolean }>("({ href: location.href, secure: window.isSecureContext })");
      if (navigate || !document.href.startsWith(`${identity.origin}/`) || !document.secure) {
        if (baseline !== undefined) baseline.step = "browser_navigation";
        stage = "navigation";
        await navigateRoot(driver);
      }
      if (baseline !== undefined) baseline.step = "browser_notification_state";
      stage = "action"; ordinal = 0;
      return action(driver);
    }, { port: 9238, launchBrowser: false, ...(execution === undefined ? {} : { execution }) });
  };
  const browserState = async (driver: AndroidChromeDriver): Promise<PushBrowserBaseline> => {
    await wait(async () => driver.evaluate<boolean>('!["checking", undefined].includes(document.querySelector("#notify")?.dataset.state)'), "notification controls");
    return driver.evaluate<PushBrowserBaseline>(`(async () => {
      const registration = await navigator.serviceWorker.ready;
      return {subscribed: !!(await registration.pushManager.getSubscription()), permission: Notification.permission,
        detail: document.querySelector('input[name="notification-detail"]:checked')?.value ?? "session"};
    })()`);
  };
  const notificationTag = (session: SessionMetadata) => fleetNotificationTag(remoteIds.has(session.instanceId) ? remote.binding : undefined, session.instanceId);
  const expectation = (session: SessionMetadata, level = selectedDetail): NotificationExpectation => ({
    packageName: packageName!, tag: notificationTag(session), title: "OMP session needs attention",
    body: level === "private" ? "" : remoteIds.has(session.instanceId) ? `${remote.label} · ${session.instanceId.slice(-6)}` :
      [...[...(fleetEnabled ? [FLEET_PUSH_LOCAL_LABEL] : []), ...[session.title, session.cwdLabel].filter((value, index, values) => value && values.indexOf(value) === index)].join(" · ")].slice(0, 256).join(""),
    forbidden: [PUSH_FIXTURE_ASK_BODY, PUSH_FIXTURE_ASK_TITLE], originHost: new URL(identity.origin).host,
  });
  const snapshot = async (epoch: string, role: PushFixtureRole = "primary") => {
    checkExecution();
    const signal = execution === undefined ? AbortSignal.timeout(15_000) :
      AbortSignal.any([execution.signal, AbortSignal.timeout(Math.max(1, Math.min(15_000, execution.deadline - performance.now())))]);
    const response = await fetch(`${role === "remote" ? remote.origin : identity.origin}/api/v1/sessions`, { cache: "no-store", signal });
    if (!response.ok) throw new Error("Android Push gateway snapshot refused");
    const list = parseSessionListResponse(await response.json());
    const matches = list.sessions.filter(session => session.cwdLabel === basename(location(epoch, role).root));
    if (matches.length > 1) throw new Error("multiple owned fixture publications");
    if (role === "remote" && matches[0] !== undefined) remoteIds.add(matches[0].instanceId);
    return matches[0];
  };
  const phaseRecords = async () => {
    if (!observationArmed) throw new Error("Push notification phase has no record baseline");
    packageName ??= await requireWebApk(command, identity.origin);
    const records = await readAndroidNotificationRecords(command, packageName);
    if (records.some(record => record.tag.includes("omp-attention-") && !observedTopics.some(topic => record.tag.endsWith(topic)) && baselineRecords.get(record.key) !== record.postedAt)) throw new NotificationOverlapError();
    return records;
  };
  type RestartLedger = { epoch: number; recipients: number; grants: number; outstanding: number; requestOutstanding: boolean };
  let restartClear: { session?: SessionMetadata; before?: RestartLedger; upAt?: number } | undefined;
  let restartReplacementReport = "";
  const restartLedger = async (session: SessionMetadata): Promise<RestartLedger | undefined> => {
    try {
      // Project on the host: the private ledger, endpoint keys and grant secrets never leave it.
      const result = await execute([options.fixtureBun ?? process.execPath, "-e", `
        const timer=setTimeout(()=>process.exit(1),3000);
        const s=JSON.parse(await Bun.file((process.env.XDG_STATE_HOME??process.env.HOME+'/.local/state')+'/omp-session-gateway/fleet-notifications.json').text());
        const q=JSON.parse(process.argv[1]);
        console.log(JSON.stringify({epoch:s.epoch,recipients:s.recipients.length,grants:s.grants.length,
          outstanding:s.recipients.reduce((n,r)=>n+r.outstanding.length,0),
          requestOutstanding:s.recipients.some(r=>r.outstanding.some(a=>a.source===q.source&&a.instanceId===q.instanceId&&a.generation===q.generation&&a.requestId===q.requestId))}));
        clearTimeout(timer);`,
      JSON.stringify({ source: remote.binding, instanceId: session.instanceId, generation: session.generation, requestId: session.ask?.requestId })]);
      if (result.exitCode !== 0) return undefined;
      const value = JSON.parse(result.stdout);
      if (![value.epoch, value.recipients, value.grants, value.outstanding].every(n => Number.isSafeInteger(n) && n >= 0) ||
        typeof value.requestOutstanding !== "boolean") return undefined;
      return { epoch: value.epoch, recipients: value.recipients, grants: value.grants,
        outstanding: value.outstanding, requestOutstanding: value.requestOutstanding };
    } catch (error) { rethrowPushSafetyFailure(error); return undefined; }
  };
  const restartClearScalars = async (session: SessionMetadata): Promise<Record<string, boolean | number>> => {
    const restart = restartClear;
    if (phase !== "fleet_restart_verified" || restart?.upAt === undefined || !remoteIds.has(session.instanceId)) return {};
    restart.session ??= session;
    if (session.instanceId !== restart.session.instanceId || session.generation !== restart.session.generation ||
      session.ask?.requestId !== restart.session.ask?.requestId) return {};
    const ledger = await restartLedger(session), before = restart.before;
    const stableCounts = ledger !== undefined && before !== undefined &&
      ledger.recipients === before.recipients && ledger.grants === before.grants && ledger.epoch > before.epoch;
    return { sinceCoordinatorUpMs: Math.round(runtime.now() - restart.upAt),
      ledgerReadFailed: ledger === undefined, ledgerBaselinePresent: before?.requestOutstanding === true,
      ledgerCountsStable: stableCounts, ledgerRequestOutstanding: ledger?.requestOutstanding === true,
      ledgerClearAccepted: stableCounts && before?.requestOutstanding === true && ledger?.requestOutstanding === false,
      ledgerOutstanding: ledger?.outstanding ?? -1 };
  };
  // `dumpsys activity service` lifts Android's freezer for every cached app while it runs. Read
  // Play Services once, after a restart clear has already failed, never while the phase observes.
  const restartClearTransport = async (): Promise<void> => {
    const restart = restartClear;
    if (phase !== "fleet_restart_verified" || restart?.upAt === undefined) return;
    let gcmReadFailed = true, gcmConnected = false, gcmWifi = false, gcmReceiveAgeMs = -1;
    try {
      const dump = await boundedAdb(await selectDevice(),
        ["shell", "dumpsys activity service GcmService; date +GCM_CLOCK:%H:%M:%S"], 3_000);
      const transport = parseGcmTransport(dump);
      const receipts = dump.split("\n").filter(line => line.includes("Received") && line.includes("com.android.chrome"));
      const seconds = (text: string): number | undefined => {
        const parts = /(\d{2}):(\d{2}):(\d{2})(?:\.(\d{3}))?/u.exec(text);
        return parts === null ? undefined : Number(parts[1]) * 3600 + Number(parts[2]) * 60 + Number(parts[3]) + Number(parts[4] ?? 0) / 1000;
      };
      const last = seconds(receipts.at(-1) ?? ""), now = seconds(dump.match(/GCM_CLOCK:[^\r\n]+/u)?.[0] ?? "");
      if (last !== undefined && now !== undefined) gcmReceiveAgeMs = Math.round(Math.max(0, now - last < -1 ? now - last + 86400 : now - last) * 1000);
      gcmReadFailed = false; gcmConnected = transport.connected === true; gcmWifi = transport.wifi;
    } catch (error) { rethrowPushSafetyFailure(error); }
    // Closed scalar diagnostics only; no receipt text, network identity or endpoint.
    console.log("android-fleet-transport: " + JSON.stringify({ phase, sinceCoordinatorUpMs: Math.round(runtime.now() - restart.upAt),
      gcmReadFailed, gcmConnected, gcmWifi, gcmReceiveAgeMs }));
  };
  const worker = async <T>(operation: "armBadgeObserver" | "observeBadge" | "observe" | "notificationCleared" | "restartReplacement" | "restoreBadgeObserver" | "replay",
    expression: string, readOnly = false): Promise<T> => {
    const errors: unknown[] = [], started = performance.now();
    for (let attempt = 0; ; attempt++) {
      let evaluated = false;
      try {
        if (fleetObserver !== undefined) { evaluated = true; return await evaluation(`worker/${operation}`, () => fleetObserver!.evaluate<T>(expression)); }
        return await withAndroidChrome(async driver => {
        const inventory = await driver.browserSend("Target.getTargets");
        const workers = Array.isArray(inventory.targetInfos) ? inventory.targetInfos.filter((target: Record<string, unknown>) =>
          target.type === "service_worker" && target.url === `${identity.origin}/service-worker.js`) : [];
        if (workers.length !== 1) throw new Error("fleet worker observer unavailable");
        const attached = await driver.browserSend("Target.attachToTarget", { targetId: workers[0].targetId, flatten: true });
        if (typeof attached.sessionId !== "string") throw new Error("fleet worker attachment unavailable");
        const sessionId = attached.sessionId;
        return runWithRestoration("fleet worker attachment", async () => {
          evaluated = true;
          const result = await evaluation(`worker/${operation}`, () => driver.sessionSend(sessionId, "Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }));
          if (result.exceptionDetails !== undefined || result.result === null || typeof result.result !== "object" || !("value" in result.result)) throw new Error("fleet worker observation failed");
          return result.result.value as T;
        }, [async () => { await driver.browserSend("Target.detachFromTarget", { sessionId }); }]);
      }, { port: 9238, launchBrowser: false, ...(execution === undefined ? {} : { execution }) }); }
      catch (error) {
        if (error instanceof AndroidBrowserCleanupError) throw pushBrowserCleanupFailure(error, nextFailureId);
        rethrowPushSafetyFailure(error);
        if (!(error instanceof AndroidDevtoolsConnectionError)) throw error;
        errors.push(error);
        if (!connectionDiagnosticWritten && options.browserFailure !== undefined) {
          await options.browserFailure("browser_forward", error, Math.round(performance.now() - started));
          connectionDiagnosticWritten = true;
        }
        // Recreate only a contained transport. Never wake Chrome, navigate, replay a mutation,
        // re-arm lost badge state, or turn a missing worker/product assertion into a retry.
        if (fleetObserver === undefined && attempt === 0 && (!evaluated || readOnly)) { checkExecution(); continue; }
        throw new QualificationFailure({ id: nextFailureId(), lane: "androidPush", step: phase,
          class: "harness", reason: "invalid_evidence", operation: evaluated && !readOnly ? "unknown" : "read_only",
          elapsedMs: Math.round(performance.now() - started), observations: { transportFailure: true, attempts: attempt + 1 } },
          { cause: new AggregateError(errors, "Fleet worker DevTools connection failed") });
      }
    }
  };
  // A pending filesystem checkpoint must not pin the radio cycle past cancellation or its bound.
  const checkpoint = async (): Promise<void> => {
    checkExecution();
    const signal = execution?.signal;
    const bound = execution === undefined ? 30_000 : Math.max(1, Math.min(30_000, execution.deadline - performance.now()));
    let timer: ReturnType<typeof setTimeout> | undefined, abort: (() => void) | undefined;
    try {
      await Promise.race([
        runtime.beforeEffect(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("Push checkpoint persistence exceeded its bound")), bound);
          if (signal !== undefined) {
            abort = () => reject(signal.reason ?? new Error("Push execution cancelled"));
            signal.addEventListener("abort", abort, { once: true });
            if (signal.aborted) abort();
          }
        }),
      ]);
    } finally { clearTimeout(timer); if (abort !== undefined) signal!.removeEventListener("abort", abort); }
    checkExecution();
  };
  const runtime: AndroidPushRuntime = {
    fleet: {
      binding: remote.binding,
      async host(operation, epoch) {
        if (identity.candidate === undefined) throw new Error("fleet fixture requires the candidate identity");
        await runtime.beforeEffect();
        if (operation === "coordinator-down" && phase === "fleet_restart_verified") {
          restartClear = {};
          try {
            const session = await snapshot(epoch, "remote");
            if (session?.ask !== undefined) {
              const before = await restartLedger(session);
              restartClear = { session, ...(before === undefined ? {} : { before }) };
            }
          } catch (error) { rethrowPushSafetyFailure(error); }
        }
        if (operation === "prepare") fleetPrepared = true;
        const result = await execute([options.fixtureBun ?? process.execPath,
          posix.join(options.fixtureScripts ?? import.meta.dir, "fleet-push-fixture.ts"), operation, fleetRoot(epoch), epoch, identity.origin, identity.candidate.sourceCommit]);
        if (result.exitCode !== 0) {
          let cause: Error;
          try {
            const reply = JSON.parse(result.stdout);
            if (!Array.isArray(reply.diagnostic) || reply.diagnostic.length > 16) throw new Error("missing helper diagnostic");
            cause = new AggregateError(reply.diagnostic.map((entry: { message?: unknown; stack?: unknown }) => {
              if (typeof entry.message !== "string" || typeof entry.stack !== "string") throw new Error("invalid helper diagnostic");
              return Object.assign(new Error(entry.message), { stack: entry.stack });
            }), `fleet host ${operation} failed`);
          } catch { cause = new Error(`fleet host ${operation} failed without a diagnostic`); }
          throw new QualificationFailure(operation === "restore" ? {
            id: nextFailureId(), lane: "androidPushCleanup", step: "fleet", class: "harness", reason: "containment_unproven",
            operation: "unknown", elapsedMs: 0, observations: { exitCode: result.exitCode, cleanupVerified: false },
          } : {
            id: nextFailureId(), lane: "androidPush", step: phase, class: "harness", reason: "invalid_evidence",
            operation: "unknown", elapsedMs: 0, observations: { exitCode: result.exitCode },
          }, { cause });
        }
        if (operation === "prepare" || operation === "coordinator-up" || operation === "restore") {
          await wait(async () => {
            try { return (await fetch(`${identity.origin}/api/v1/health`, { signal: AbortSignal.timeout(4_000), cache: "no-store" })).ok; }
            catch { return false; }
          }, "fleet coordinator readiness");
        }
        if (operation === "coordinator-up" && restartClear !== undefined && restartClear.upAt === undefined) restartClear.upAt = runtime.now();
      },
      async select(enabled) {
        await page("select", async driver => {
          await browserState(driver);
          await driver.evaluate('document.querySelector("#settings").click()');
          // Browser restoration can already have disabled alerts on a resumed cleanup.
          // Host restore still requires the coordinator's grant ledger to be empty.
          if (!enabled && await driver.evaluate<boolean>('document.querySelector(".notification-hosts")?.hidden === true && ["idle", "blocked", "unavailable"].includes(document.querySelector("#notify")?.dataset.state)')) return;
          const selector = `.notification-host[data-source-id="${remote.id}"] input[role="switch"]`;
          await wait(() => driver.evaluate<boolean>(`!!document.querySelector(${JSON.stringify(selector)})`), "fleet Hosts control");
          await runtime.beforeEffect();
          await driver.send("Runtime.evaluate", { expression: `(() => {
            const toggle = document.querySelector(${JSON.stringify(selector)});
            if (!toggle || toggle.disabled) throw Error("fleet Hosts toggle unavailable");
            if (toggle.checked !== ${enabled}) toggle.click();
          })()`, userGesture: true });
          await wait(() => driver.evaluate<boolean>(`(() => {
            const row = document.querySelector('.notification-host[data-source-id="${remote.id}"]');
            const toggle = row?.querySelector('input[role="switch"]');
            return toggle?.checked === ${enabled} && !toggle.disabled && !row.querySelector(".notification-host-error") &&
              (${enabled} ? row.dataset.state === "current" : row.querySelector(".notification-host-status")?.textContent === "Off");
          })()`), "fleet selection persistence");
        }, true);
        fleetEnabled = enabled; fleetRevoked = false;
      },
      async coverage() {
        return page("coverage", async driver => {
          await browserState(driver);
          return driver.evaluate(`(() => {
            const row = document.querySelector('.notification-host[data-source-id="${remote.id}"]');
            return { selected: row?.querySelector('input[role="switch"]')?.checked === true,
              state: row?.dataset.state ?? "missing",
              covered: document.querySelector(".notification-hosts-summary")?.textContent === "All selected hosts covered" };
          })()`);
        });
      },
      async armBadgeObserver() {
        await runtime.beforeEffect();
        // Fleet cold evidence is instrumented, not process-cold wake evidence. The legacy
        // force-stop/Doze phases run only after fleet cleanup releases this connection.
        fleetObserver ??= await holdPushWorkerObserver(identity.origin, execution, chrome);
        const armed = await worker<boolean>("armBadgeObserver", `(() => {
          if (!${INSTALL_FLEET_OBSERVER}) return false;
          self.__ompQualificationBadge.observation = null;
          if (self.__ompQualificationPush) self.__ompQualificationPush.counts = ${FLEET_PUSH_COUNTS};
          return true;
        })()`);
        if (!armed) throw new Error("fleet platform badge API unavailable");
      },
      async observeBadge() {
        return (await worker<FleetBadgeObservation | null>("observeBadge", "self.__ompQualificationBadge?.observation ?? null", true)) ?? undefined;
      },
      expectBadge(count, complete) {
        const started = performance.now(), observer = fleetObserver;
        // In flight before the push that thaws Chrome, so the worker answers inside that thaw.
        // Interval ticks advance only while the worker runs: a frozen process cannot spend the
        // budget. If Chrome released the worker before this wait, the wait stays queued on the held
        // session and runs in the next worker before the push that started it, so it installs the
        // observer there. A worker that loses the observer later handled a push unobserved, so the
        // wait fails typed instead of reading what cannot appear.
        const pending = (async () => {
          checkExecution();
          if (observer === undefined) throw new Error("fleet badge expectation requires the held worker observer");
          try {
            const answer = await evaluation("worker/expectBadge", () => observer.evaluate<{ matched: boolean; armed: boolean; restarted: boolean; observation: FleetBadgeObservation | null }>(`(async () => {
              const restarted = !self.__ompQualificationBadge;
              if (!${INSTALL_FLEET_OBSERVER}) return { matched: false, armed: false, restarted, observation: null };
              const state = self.__ompQualificationBadge, count = ${JSON.stringify(count)}, complete = ${JSON.stringify(complete)};
              const matches = () => state.observation !== null && state.observation.count === count && (count > 0 || state.observation.complete === complete);
              if (matches()) return { matched: true, armed: true, restarted, observation: state.observation };
              const { promise, resolve } = Promise.withResolvers();
              let ticks = 0;
              const timer = self.setInterval(() => {
                const detached = self.__ompQualificationBadge !== state, matched = !detached && matches();
                if (matched || detached || ++ticks >= ${BADGE_EXPECTATION_TICKS}) { self.clearInterval(timer); resolve({ matched, armed: !detached, restarted, observation: state.observation }); }
              }, 100);
              return await promise;
            })()`, BADGE_EXPECTATION_TIMEOUT_MS));
            if (answer.restarted === true) console.log("android-fleet-observer: " + JSON.stringify({ phase, reinstalledAfterRestart: true }));
            if (answer.armed !== true) throw new QualificationFailure({ id: nextFailureId(), lane: "androidPush", step: phase, class: "harness", reason: "invalid_evidence",
              operation: "read_only", elapsedMs: Math.round(performance.now() - started), observations: {} },
              { cause: new Error("Fleet badge observer lost: the worker restarted after it was armed") });
            return { matched: answer.matched === true, ...(answer.observation === null ? {} : { observation: answer.observation }) };
          } catch (error) {
            if (error instanceof AndroidBrowserCleanupError) throw pushBrowserCleanupFailure(error, nextFailureId);
            rethrowPushSafetyFailure(error);
            if (!(error instanceof AndroidDevtoolsConnectionError)) throw error;
            throw new QualificationFailure({ id: nextFailureId(), lane: "androidPush", step: phase, class: "harness", reason: "invalid_evidence",
              operation: "read_only", elapsedMs: Math.round(performance.now() - started), observations: { transportFailure: true, attempts: 1 } },
              { cause: new AggregateError([error], "Fleet worker DevTools connection failed") });
          }
        })();
        // Settled after the push-sending action; a rejection meanwhile is not unhandled.
        pending.catch(() => {});
        return { settle: () => pending };
      },
      restartClearTransport,
      async restartReplacement(previous, current) {
        if (remoteIds.has(previous.instanceId) || previous.instanceId !== current.instanceId ||
          previous.generation !== current.generation || !current.inputRequired || previous.ask === undefined ||
          current.ask === undefined || previous.ask.requestId === current.ask.requestId) return false;
        const tag = notificationTag(previous), prior = verifiedWorkerPosts.get(tag);
        // Closed scalars only, logged when they change: which check still withholds the proof.
        const checks: Scalars = { priorVerified: false, osRecords: -1, osReposted: false, workerRead: false };
        const report = (verified: boolean): boolean => {
          const line = JSON.stringify({ phase, ...checks, verified });
          if (line !== restartReplacementReport) {
            restartReplacementReport = line;
            console.log("android-fleet-restart-replacement: " + JSON.stringify({ phase,
              sinceCoordinatorUpMs: restartClear?.upAt === undefined ? -1 : Math.round(runtime.now() - restartClear.upAt),
              ...checks, verified }));
          }
          return verified;
        };
        if (prior?.metadata.requestId !== previous.ask.requestId || prior.generation !== previous.generation) return report(false);
        checks.priorVerified = true;
        const records = (await phaseRecords()).filter(record => record.tag.endsWith(tag));
        checks.osRecords = records.length;
        if (records.length > 1) throw privacyFailure({ cause: new Error("concurrent local restart notifications") });
        checks.osReposted = records.length === 1 && records[0]!.postedAt > prior.postedAt;
        if (!checks.osReposted) return report(false);
        // Replacement alone is not an exact clear. Read the real worker's durable tombstone
        // without creating/upgrading its database, and bind the one displayed replacement.
        const observed = await worker<Scalars | undefined>("restartReplacement", `(async () => {
          const checks = { databasePresent: false, oldTombstoned: false, notices: -1, versionThree: false, attention: false,
            localSource: false, instanceMatches: false, requestMatches: false, previousRequest: false };
          if (!(await indexedDB.databases()).some(db => db.name === "omp-notification-ordering")) return checks;
          checks.databasePresent = true;
          const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open("omp-notification-ordering");
            request.onupgradeneeded = () => { request.transaction.abort(); reject(Error("worker database changed")); };
            request.onerror = request.onblocked = () => reject(Error("worker database unavailable"));
            request.onsuccess = () => resolve(request.result);
          });
          let state;
          try {
            state = await new Promise((resolve, reject) => {
              const transaction = db.transaction("state", "readonly");
              const request = transaction.objectStore("state").get("worker");
              transaction.oncomplete = () => resolve(request.result);
              transaction.onerror = transaction.onabort = () => reject(Error("worker state unavailable"));
            });
          } finally { db.close(); }
          const notices = await self.registration.getNotifications({tag:${JSON.stringify(tag)}});
          const data = notices[0]?.data;
          checks.oldTombstoned = typeof state?.tombstones?.[${JSON.stringify(`local\0${previous.instanceId}\0${previous.ask.requestId}`)}] === "number";
          checks.notices = notices.length;
          checks.versionThree = data?.version === 3;
          checks.attention = data?.type === "attention";
          checks.localSource = data?.source === undefined;
          checks.instanceMatches = data?.instanceId === ${JSON.stringify(current.instanceId)};
          checks.requestMatches = data?.requestId === ${JSON.stringify(current.ask.requestId)};
          checks.previousRequest = data?.requestId === ${JSON.stringify(previous.ask.requestId)};
          return checks;
        })()`, true);
        checks.workerRead = true;
        // Whitelist and type-check the worker projection before it reaches a verdict or log line.
        for (const key of ["databasePresent", "oldTombstoned", "versionThree", "attention", "localSource",
          "instanceMatches", "requestMatches", "previousRequest"]) checks[key] = observed?.[key] === true;
        checks.notices = Number.isSafeInteger(observed?.notices) ? observed!.notices! : -1;
        const verified = report(checks.oldTombstoned === true && checks.notices === 1 && checks.versionThree === true &&
          checks.attention === true && checks.localSource === true && checks.instanceMatches === true && checks.requestMatches === true);
        // Pin the post sampled with the exact-clear proof, not whichever post a later
        // delivered() happens to see. That closes the proof-to-delivery handoff race.
        if (verified) {
          try { trackUnchangedNotificationPost(observedPosts, current, records[0]!); }
          catch (error) { throw privacyFailure({ cause: error }); }
        }
        return verified;
      },
      async revoke() {
        await page("revoke", async driver => {
          await runtime.beforeEffect();
          const revoked = await driver.evaluate<boolean>(`(async () => {
            const sub = await (await navigator.serviceWorker.ready).pushManager.getSubscription();
            const status = await fetch("/api/v1/push/fleet/status", { method:"POST", headers:{"content-type":"application/json"},
              body:JSON.stringify({version:1,endpoint:sub?.endpoint}), cache:"no-store" });
            if (!status.ok) return false;
            const row = (await status.json()).sources.find(row => row.sourceId === ${JSON.stringify(remote.id)});
            if (!row?.grantId) return false;
            return (await fetch(${JSON.stringify(remote.origin)} + "/api/v1/notification-grants/" + row.grantId + "/revoke",
              { method:"POST", headers:{"content-type":"application/json"}, body:'{"version":1}', cache:"no-store" })).status === 204;
          })()`);
          if (!revoked) throw new Error("fleet source revocation failed");
        });
        fleetRevoked = true;
      },
      async audit(epoch) {
        const remoteSession = await snapshot(epoch, "remote");
        if (remoteSession === undefined) throw new Error("fleet sink fixture missing");
        const result = await logEvidence(() => page("audit", driver => driver.evaluate<Record<string, boolean | number>>(`(async () => {
          ${PAGE_PRELUDE}
          const launch = async () => {
            const response = await fetch(${JSON.stringify(remote.origin)} + "/api/v1/sessions/" + ${JSON.stringify(remoteSession.instanceId)} + "/launch",
              {method:"POST",headers:{"content-type":"application/json"},cache:"no-store",body:JSON.stringify({generation:${remoteSession.generation},mode:"control",requestId:${JSON.stringify(remoteSession.ask?.requestId)}})});
            if (!response.ok) throw Error("fleet sink launch refused");
            const payload = await response.json();
            if(typeof payload.capability!=="string")throw Error("fleet sink material unavailable");
            return payload.capability;
          };
          const raw = await launch();
          if (await launch() !== raw) throw Error("fleet Control material changed for an unchanged session");
          const needles=[raw,...raw.split(/[\\/?#&=]/).filter(part=>part.length>=16)], hits=[];
          await scanSinks(value=>typeof value==="string"&&needles.some(needle=>value.includes(needle)),sink=>hits.push(sink));
          return { clean:hits.length===0, findings:hits.length };
        })()`)));
        const controls = await runtime.sinks(epoch);
        await runtime.fleet.host("audit", epoch);
        return { clean: result.clean === true && controls.clean === true, detectable: controls.detectable === true,
          sinks: Number(controls.sinks) + 8, findings: Number(result.findings) + Number(controls.findings) };
      },
    },
    now: () => performance.now(),
    pause: async milliseconds => {
      checkDeliveryExecution();
      if (execution === undefined) { await Bun.sleep(milliseconds); return; }
      await new Promise<void>((resolve, reject) => {
        const signal = execution!.signal;
        const remaining = execution!.deadline - performance.now();
        const expires = milliseconds >= remaining;
        const abort = () => { clearTimeout(timer); signal.removeEventListener("abort", abort); reject(deliveryTimeout(signal.reason)); };
        const finish = () => {
          const remaining = execution!.deadline - performance.now();
          if (expires && remaining > 0) {
            timer = setTimeout(finish, Math.max(1, Math.ceil(remaining)));
            return;
          }
          signal.removeEventListener("abort", abort);
          if (expires) reject(deliveryTimeout(new Error("Android Push execution deadline")));
          else resolve();
        };
        let timer = setTimeout(finish, Math.min(milliseconds, Math.max(1, remaining)));
        signal.addEventListener("abort", abort, { once: true });
        if (signal.aborted) abort();
      });
      checkDeliveryExecution();
    },
    beforeEffect: async () => { throw new Error("Push runtime has no checkpoint owner"); },
    beginCleanup(context) {
      execution = context ?? { signal: new AbortController().signal, deadline: performance.now() + 15 * 60_000,
        nextFailureId: options.execution?.nextFailureId ?? localFailureId };
    },
    async preflight(input) {
      if (input.origin !== identity.origin) throw new Error("Push preflight origin differs from its runtime");
      const selected = resolveAndroidBrowserTarget(), stock = resolveAndroidBrowserTarget({});
      if (selected.packageName !== stock.packageName || selected.activity !== stock.activity || selected.devtoolsSocket !== stock.devtoolsSocket) throw new Error("Android Push requires the stock Chrome browser target");
      serial = await requireSingleDevice((...args) => boundedAdb(undefined, args));
      if (ownedPushForwards(await command("forward", "--list"), serial, selected.devtoolsSocket).length > 0) throw new Error("Android Push debug forward is occupied; clean up its owning attempt first");
      await requireAndroidDevicePreconditions(command, { switchesRadios: true, needsNotifications: true });
      packageName = await requireWebApk(command, identity.origin);
      const pin = await readAndroidQualificationPin(serial, undefined, execution);
      pin.fill(0);
      const model = (await command("shell", "getprop", "ro.product.model")).trim();
      const android = (await command("shell", "getprop", "ro.build.version.release")).trim();
      const browser = parseAndroidPackageVersion(await command("shell", "dumpsys", "package", "com.android.chrome"));
      requireAndroidPushDevice(model, android);
      if (Bun.version !== identity.omp.bunVersion) throw new Error("Push driver Bun does not match the pin");
      const device = await runtime.device();
      if (device.forcedDoze || device.batteryOverride) throw new Error("Push qualification requires no pre-existing battery/Doze override");
      return { android, browser, webApk: true, dndOff: true };
    },
    async gcmReadiness() {
      const start = runtime.now();
      let gcmRemedyApplied = false, mutationInFlight = false, reconnectObserved = false;
      let lastConnected: boolean | undefined;
      let sample = "Is client connected: unavailable; In use on Wi-Fi: unavailable; Tailscale VPN: unread; Reconnect Scheduler Alarm: unavailable";
      const observations = () => ({ gcmConnected: lastConnected === true, gcmRemedyApplied });
      const diagnostic = (cause?: unknown) => new Error(`GcmService censored sample: ${sample}`, cause === undefined ? undefined : { cause });
      const fail = (reason: "gcm_disconnected" | "invalid_evidence" | "deadline_exceeded", cause?: unknown): never => {
        const common = { id: nextFailureId(), lane: "rigReadiness" as const, step: "pixel_push" as const,
          elapsedMs: Math.round(runtime.now() - start), operation: "read_only" as const,
          observations: observations() };
        if (reason === "gcm_disconnected") throw new QualificationFailure({ ...common, reason, class: "infra_transient" }, { cause });
        throw new QualificationFailure({ ...common, reason, class: "harness" }, { cause });
      };
      const expiredWindow = (cause?: unknown): never =>
        fail(reconnectObserved && lastConnected === false ? "gcm_disconnected" : "deadline_exceeded", cause);
      const executionFailure = (error: unknown): unknown => {
        try { checkExecution(); return error; }
        catch (expiry) {
          return expiry instanceof QualificationFailure ?
            Object.assign(new QualificationFailure(expiry.evidence,
              { cause: new AggregateError([error, expiry], "GCM operation and execution failed") }),
            pixelUnrestored(expiry) ? { pixelUnrestored: true } : {}) :
            new AggregateError([error, expiry], "GCM operation and execution failed");
        }
      };
      const retain = (error: unknown, ancestors = new Set<unknown>()): Error => {
        if (error instanceof AggregateError && Array.isArray(error.errors) && error.errors.length > 0 && !ancestors.has(error)) {
          ancestors.add(error);
          const retained = Object.assign(new AggregateError(error.errors.map(child => retain(child, ancestors)),
            "GCM readiness failures", { cause: diagnostic(error) }), pixelUnrestored(error) ? { pixelUnrestored: true } : {});
          ancestors.delete(error);
          return retained;
        }
        const evidence = error instanceof QualificationFailure ? error.evidence : {
          id: nextFailureId(), lane: "rigReadiness" as const, step: "pixel_push" as const,
          reason: "invalid_evidence" as const, class: "harness" as const, elapsedMs: Math.round(runtime.now() - start),
          operation: mutationInFlight ? "unknown" as const : "read_only" as const, observations: {},
        };
        return Object.assign(new QualificationFailure({ ...evidence,
          observations: { ...evidence.observations, ...observations() } }, { cause: diagnostic(error) }),
        pixelUnrestored(error) ? { pixelUnrestored: true } : {});
      };
      const dumpsys = async (device: string, args: readonly string[], windowDeadline?: number): Promise<string> => {
        if (windowDeadline !== undefined && runtime.now() >= windowDeadline) expiredWindow();
        const commandDeadline = runtime.now() + 10_000;
        const deadline = Math.min(commandDeadline, windowDeadline ?? Infinity);
        let output: string;
        try {
          output = await boundedAdb(device, ["shell", "dumpsys", ...args], Math.max(1, deadline - runtime.now()));
        } catch (error) {
          rethrowPushSafetyFailure(error);
          const current = executionFailure(error);
          if (current !== error) throw current;
          if (windowDeadline !== undefined && runtime.now() >= windowDeadline) expiredWindow(error);
          if (runtime.now() >= commandDeadline) fail("deadline_exceeded", error);
          throw error;
        }
        checkExecution();
        // Late output cannot replace the last observation actually made inside this window.
        if (windowDeadline !== undefined && runtime.now() >= windowDeadline) expiredWindow();
        if (runtime.now() >= commandDeadline) fail("deadline_exceeded");
        return output;
      };
      // Ready is the Push lane's transport: the socket in use on Wi-Fi with the Tailscale VPN up. A
      // socket opened on mobile data stays in use there, silent once Wi-Fi is the default network.
      const read = async (windowDeadline?: number): Promise<boolean> => {
        checkExecution();
        const device = await selectDevice();
        const dump = await dumpsys(device, ["activity", "service", "GcmService"], windowDeadline);
        const { connected, wifi } = parseGcmTransport(dump);
        const alarm = dump.match(/^[ \t]*Reconnect Scheduler Alarm: (OFF|in PT(?=\d)(?:\d{1,3}H)?(?:\d{1,3}M)?(?:\d{1,3}(?:\.\d{1,3})?S)?)[ \t]*\r?$/mu)?.[1] ?? "unavailable";
        const describe = (vpn: string) => {
          sample = `Is client connected: ${connected ?? "unavailable"}; In use on Wi-Fi: ${connected === undefined ? "unavailable" : wifi}; Tailscale VPN: ${vpn}; Reconnect Scheduler Alarm: ${alarm}`;
        };
        describe("unread");
        lastConnected = connected === undefined ? undefined : false;
        if (connected === undefined) fail("invalid_evidence");
        if (windowDeadline !== undefined) reconnectObserved = true;
        if (connected !== true || !wifi) return false;
        const vpn = parseAndroidVpnNetwork(await dumpsys(device, ["connectivity"], windowDeadline));
        describe(String(vpn));
        lastConnected = vpn;
        return vpn;
      };
      try {
        if (await read()) return { observations: { gcmConnected: true, gcmRemedyApplied }, diagnostic: diagnostic() };
        // Record the attempted reconnect before either broadcast; restoration owns uncertain exits.
        await checkpoint();
        gcmRemedyApplied = true; mutationInFlight = true;
        // With the VPN down, Play Services reopens its socket on the default network, Wi-Fi, and the VPN
        // returns over it. A Wi-Fi off/on cycle let mobile data carry that reconnect instead.
        await reconnectTailscaleVpn(async (...args) => boundedAdb(await selectDevice(), args, 10_000),
          async milliseconds => { await runtime.pause(milliseconds); await checkpoint(); });
        mutationInFlight = false;
        const deadline = runtime.now() + 30_000;
        while (runtime.now() < deadline) {
          if (await read(deadline)) return { observations: { gcmConnected: true, gcmRemedyApplied }, diagnostic: diagnostic() };
          await runtime.pause(Math.min(500, deadline - runtime.now()));
        }
        checkExecution();
        return expiredWindow();
      } catch (error) {
        // A rejected ADB operation can mask a simultaneous cancellation. Preserve both privately,
        // without replacing a stronger typed persistence/containment failure or duplicating roots.
        if (error instanceof QualificationFailure && error.evidence.lane === "androidPush" && error.evidence.reason === "delivery_timeout" ||
          !(error instanceof QualificationFailure) && !(error instanceof AggregateError)) {
          error = executionFailure(error);
        }
        throw retain(error);
      }
    },
    async pushTransport(target) {
      if (!target.wifi) return true;
      // Each read keeps its own 10-second bound: clipping it to the poll window killed adb mid-read
      // on the Studio Pixel (exit 143) and turned a best-effort check into a lane failure.
      const poll = async (milliseconds: number): Promise<boolean> => {
        const deadline = runtime.now() + milliseconds;
        while (runtime.now() < deadline) {
          checkExecution();
          const device = await selectDevice();
          const state = parseGcmTransport(await boundedAdb(device, ["shell", "dumpsys", "activity", "service", "GcmService"], 10_000));
          checkExecution();
          if (state.connected === true && state.wifi) {
            const vpn = parseAndroidVpnNetwork(await boundedAdb(device, ["shell", "dumpsys", "connectivity"], 10_000));
            checkExecution();
            if (vpn) return true;
          }
          if (runtime.now() < deadline) await runtime.pause(Math.min(500, deadline - runtime.now()));
        }
        checkExecution();
        return false;
      };
      // Bound checkpoint persistence and both broadcasts; a direct Wi-Fi socket alone is not ready.
      const command: AndroidAdbCommand = async (...args) => boundedAdb(await selectDevice(), args, 10_000);
      try {
        if (await poll(15_000)) return true;
        await checkpoint();
        await reconnectTailscaleVpn(command, async milliseconds => { await runtime.pause(milliseconds); await checkpoint(); });
        return await poll(45_000);
      } catch (error) {
        rethrowPushSafetyFailure(error);
        checkExecution();
        throw error;
      }
    },
    // Each read keeps pushTransport's own 10-second adb bound.
    pixelBaseline: () => readPixelBaseline(async (...args) => boundedAdb(await selectDevice(), args, 10_000), runtime),
    dndOff: async () => (await command("shell", "settings", "get", "global", "zen_mode")).trim() === "0",
    async device() {
      packageName ??= await requireWebApk(command, identity.origin);
      const idle = await command("shell", "dumpsys", "deviceidle");
      const battery = await command("shell", "dumpsys", "battery");
      const window = await command("shell", "dumpsys", "window");
      return { ...await readAndroidRadioBaseline(command),
        forcedDoze: /mForceIdle=true/u.test(idle), batteryOverride: /UPDATES STOPPED/u.test(battery),
        awake: /mWakefulness=Awake/u.test(await command("shell", "dumpsys", "power")), locked: parseKeyguardShowing(window),
        webApkTask: webApkTasks(await command("shell", "dumpsys", "activity", "activities"), packageName).length > 0,
        chromeNotificationsAllowed: /android.permission.POST_NOTIFICATIONS: granted=true/u.test(await command("shell", "dumpsys", "package", "com.android.chrome")),
        webApkNotificationsAllowed: /android.permission.POST_NOTIFICATIONS: granted=true/u.test(await command("shell", "dumpsys", "package", packageName)) };
    },
    async browser() {
      const baseline: { step: PushBrowserStep } = { step: "browser_capture" }, started = runtime.now();
      try {
        const result = await page("browser", browserState, true, baseline);
        checkExecution();
        return result;
      }
      catch (error) {
        let failure: Error;
        try {
          rethrowPushSafetyFailure(error);
          failure = new QualificationFailure({ id: nextFailureId(), lane: "androidPush", step: baseline.step,
            reason: "browser_baseline_failed", class: "harness", operation: "unknown",
            elapsedMs: Math.round(runtime.now() - started), observations: {} }, { cause: error });
        } catch (safetyError) { failure = safetyError as Error; }
        try { await options.browserFailure?.(baseline.step, error, Math.round(runtime.now() - started)); }
        catch (retentionError) {
          // Private diagnostic failure cannot manufacture a new sanitized failure leaf.
          failure.cause = new AggregateError(failure.cause === undefined ? [retentionError] : [failure.cause, retentionError],
            "Push browser diagnostic retention failed");
        }
        if (failure instanceof QualificationFailure && failure.evidence.reason === "deadline_exceeded") throw failure;
        try { checkExecution(); }
        catch (deadline) {
          if (deadline !== failure) throw new AggregateError([failure, deadline], "Push browser failed at execution deadline");
        }
        throw failure;
      }
    },
    async subscriptionCount() {
      checkExecution();
      const signal = execution === undefined ? AbortSignal.timeout(15_000) :
        AbortSignal.any([execution.signal, AbortSignal.timeout(Math.max(1, Math.min(15_000, execution.deadline - performance.now())))]);
      const response = await fetch(`${identity.origin}/api/v1/push/config`, { cache: "no-store", signal });
      if (!response.ok) throw new Error("Android Push subscription inventory refused");
      return parsePushConfigResponse(await response.json()).subscriptionCount;
    },
    async fixture(operation, epoch, role = "primary", expectedOwner) {
      currentEpoch = epoch;
      if (operation === "start") {
        const host = location(epoch, role);
        if (host.binary === "") throw new Error("OMP_PUSH_FIXTURE_BINARY must name the pinned OMP entrypoint");
        const bun = await execute([host.bun, "--version"]);
        if (bun.exitCode !== 0 || bun.stdout.trim() !== identity.omp.bunVersion) throw new Error("Push fixture Bun does not match the pin");
        if ((await execute(["python3", "-c", "import os; os.forkpty"])).exitCode !== 0) throw new Error("Push fixture host requires Python 3 with forkpty");
        const extension = "fixtures/push-qualification-extension.ts";
        const expected = createHash("sha256").update(await readFile(join(import.meta.dir, extension))).digest("hex");
        const staged = await execute(["shasum", "-a", "256", posix.join(host.scripts, extension)]);
        if (staged.exitCode !== 0 || staged.stdout.trim().split(/\s+/u)[0] !== expected) throw new Error("staged Push extension differs from lane source");
        const version = await execute([...( /\.[cm]?[jt]s$/u.test(host.binary) ? [host.bun, host.binary] : [host.binary]), "--version"]);
        if (version.exitCode !== 0 || version.stdout.trim() !== `omp/${identity.omp.version}`) throw new Error("Push fixture OMP does not match the exact pin");
      }
      await runtime.beforeEffect();
      if (expectedOwner !== undefined) {
        const current = await snapshot(epoch, role);
        checkExecution();
        if (operation !== "ask" || current === undefined || !current.canControl || current.inputRequired ||
          current.instanceId !== expectedOwner.instanceId || current.generation !== expectedOwner.generation ||
          current.ask?.requestId !== expectedOwner.ask?.requestId || current.qualificationPushAlias !== expectedOwner.qualificationPushAlias) {
          throw new QualificationFailure({ id: nextFailureId(), lane: "androidPush", step: phase,
            class: "harness", reason: "invalid_evidence", operation: "read_only", elapsedMs: 0, observations: {} });
        }
      }
      const hostExecute: FixtureExecutor = role !== "remote" ? execute : argv => execute(["env", `HOME=${posix.join(fleetRoot(epoch), "home")}`,
        `XDG_CONFIG_HOME=${posix.join(fleetRoot(epoch), "home/.config")}`, `XDG_STATE_HOME=${posix.join(fleetRoot(epoch), "home/.local/state")}`, ...argv]);
      await commandPushFixture(location(epoch, role), operation, hostExecute, expectedOwner !== undefined);
    },
    snapshot,
    async beginNotificationPhase(epoch, currentPhase) {
      if (currentPhase !== undefined) phase = currentPhase;
      restartClear = undefined;
      const [primary, secondary] = [await snapshot(epoch), await snapshot(epoch, "secondary")];
      if (primary === undefined) throw new Error("Push fixture missing before notification phase");
      packageName ??= await requireWebApk(command, identity.origin);
      observedTopics = [primary, secondary].flatMap(session => session === undefined ? [] : [notificationTag(session)]);
      if (fleetPrepared) {
        const source = await snapshot(epoch, "remote");
        if (source !== undefined) observedTopics.push(notificationTag(source));
      }
      const records = await readAndroidNotificationRecords(command, packageName);
      baselineRecords = new Map(records.map(record => [record.key, record.postedAt]));
      observedPosts.clear(); verifiedWorkerPosts.clear(); clearedWorkerPosts.clear(); presentWorkerTopics.clear();
      for (const topic of observedTopics) if (records.some(record => record.tag.endsWith(topic))) presentWorkerTopics.add(topic);
      observationArmed = true;
    },
    async assertNotificationOwnership() {
      await phaseRecords();
    },
    ...(options.qualificationLogs === undefined ? {} : {
      beginDeliveryTelemetry: (phase: Parameters<NonNullable<AndroidPushRuntime["beginDeliveryTelemetry"]>>[0]) =>
        logEvidence(() => options.qualificationLogs!.begin(phase === "readiness" ? "rigReadiness" : "androidPush", phase)),
      deliveryTelemetry: (window: Parameters<QualificationLogs["end"]>[0]) => logEvidence(() => options.qualificationLogs!.end(window)),
    }),
    async deliveryOwnership(session) {
      if (currentEpoch === undefined) return undefined;
      return qualificationPushAliasFor(session, [await snapshot(currentEpoch), await snapshot(currentEpoch, "secondary")]);
    },
    async deliveryRequestMatches(session) {
      if (currentEpoch === undefined) return false;
      if (!matchesPushDeliverySnapshot(session, [await snapshot(currentEpoch), await snapshot(currentEpoch, "secondary")])) return false;
      return chrome(driver => observePushDeliveryRequest(driver, identity.origin, session),
        { port: 9238, launchBrowser: false, ...(execution === undefined ? {} : { execution }) });
    },
    async detail(level) {
      await page("detail", async driver => {
        let state = await browserState(driver);
        if (state.permission !== "granted") throw new Error("grant origin notification permission before Android Push qualification");
        await runtime.beforeEffect();
        await driver.evaluate('document.querySelector("#settings").click()');
        if (!state.subscribed) {
          await driver.send("Runtime.evaluate", { expression: 'document.querySelector("#notify").click()', userGesture: true });
          await wait(async () => (await browserState(driver)).subscribed, "subscription");
        }
        await driver.evaluate(`document.querySelector('input[name="notification-detail"][value="${level}"]').click()`);
        await wait(async () => (await browserState(driver)).detail === level, "detail selection");
        // Reopen reconciles from the server; a checked radio alone cannot prove the save completed.
        await navigateRoot(driver);
        state = await browserState(driver);
        if (!state.subscribed || state.detail !== level) throw new Error("server did not retain selected notification detail");
        selectedDetail = level;
      }, true);
    },
    async closePwa() {
      packageName ??= await requireWebApk(command, identity.origin);
      await closeWebApk(mutate, packageName);
      await mutate("shell", "input", "keyevent", "3");
    },
    openPwa: async () => { await page("openPwa", async driver => {
      await browserState(driver);
      await wait(async () => driver.evaluate<boolean>('document.readyState === "complete" && document.visibilityState === "visible" && document.querySelector("#status-banner")?.dataset.kind === "ready"'), "resumed directory");
    }); },
    async lock() {
      await mutate("shell", "input", "keyevent", "223");
      await wait(async () => parseKeyguardShowing(await command("shell", "dumpsys", "window")), "secure lock", 10_000);
    },
    async observe(session, level) {
      if (!await runtime.dndOff()) throw new Error("turn Do Not Disturb off on the Pixel for the qualification window");
      const expected = expectation(session, level);
      const records = (await phaseRecords()).filter(record => record.tag.endsWith(expected.tag));
      const owned = records[0];
      const forbiddenFound = records.some(record => expected.forbidden.some(value => record.text.includes(value)));
      const cached = verifiedWorkerPosts.get(expected.tag);
      if (fleetEnabled) console.log("android-fleet-delivery: " + JSON.stringify({
        phase, remote: remoteIds.has(session.instanceId), osCount: records.length,
        postTime: owned?.postedAt ?? 0, baselineTime: owned === undefined ? 0 : baselineRecords.get(owned.key) ?? 0,
        cacheHit: cached !== undefined && cached.key === owned?.key && cached.postedAt === owned?.postedAt,
        titleMatches: owned?.title === expected.title, bodyMatches: owned?.body === expected.body, forbiddenFound,
      }));
      if (records.length === 1 && owned !== undefined && owned.postedAt <= (baselineRecords.get(owned.key) ?? 0)) {
        throw new Error("owned notification did not advance from its record baseline");
      }
      if (records.length > 0) { presentWorkerTopics.add(expected.tag); clearedWorkerPosts.delete(expected.tag); }
      else verifiedWorkerPosts.delete(expected.tag);
      if (fleetEnabled && records.length === 1 && owned !== undefined) {
        // Read Android first, but do not freeze a negative cross-process sample:
        // getNotifications() can lag a newly posted OS record. Only reuse proven metadata.
        let prior = verifiedWorkerPosts.get(expected.tag);
        if (prior?.key !== owned.key || prior.postedAt !== owned.postedAt) {
          const metadata = await worker<WorkerIdentity>("observe", `(async () => {
          const notices = await self.registration.getNotifications({tag:${JSON.stringify(expected.tag)}});
          const data = notices[0]?.data;
          return {count: notices.length, version: data?.version, type: data?.type,
            source: data?.source, instanceId: data?.instanceId, requestId: data?.requestId};
        })()`);
          prior = { key: owned.key, postedAt: owned.postedAt, metadata };
        }
        const data = prior.metadata;
        const matches = data.count === 1 && data.version === 3 && data.type === "attention" &&
          data.source === (remoteIds.has(session.instanceId) ? remote.binding : undefined) &&
          data.instanceId === session.instanceId && data.requestId === session.ask?.requestId &&
          (prior.generation === undefined || prior.generation === session.generation);
        console.log("android-fleet-worker: " + JSON.stringify({
          phase, remote: remoteIds.has(session.instanceId), count: data.count,
          cacheHit: cached !== undefined && cached.key === owned.key && cached.postedAt === owned.postedAt,
          versionThree: data.version === 3, attention: data.type === "attention",
          sourceMatches: data.source === (remoteIds.has(session.instanceId) ? remote.binding : undefined),
          instanceMatches: data.instanceId === session.instanceId, requestMatches: data.requestId === session.ask?.requestId,
          generationMatches: prior.generation === undefined || prior.generation === session.generation, matches,
        }));
        // A replaced request's previous OS row may still be settling. Do not record its post time
        // as the new request's deduplication baseline, or mistake the old row for delivery.
        if (!matches) return { count: 0, titleMatches: false, bodyMatches: false, forbiddenFound };
        prior.generation = session.generation;
        verifiedWorkerPosts.set(expected.tag, prior);
      }
      if (records.length === 1 && owned !== undefined) {
        try { trackUnchangedNotificationPost(observedPosts, session, owned); } catch (error) { throw privacyFailure({ cause: error }); }
      }
      return { count: records.length, titleMatches: records.length === 1 && owned?.title === expected.title,
        bodyMatches: records.length === 1 && owned?.body === expected.body,
        forbiddenFound };
    },
    async notificationCleared(session) {
      const tag = notificationTag(session);
      const records = (await phaseRecords()).filter(record => record.tag.endsWith(tag));
      const observed = async (cacheHit: boolean, workerObserved: boolean, workerCleared: boolean) => {
        // Closed scalar diagnostics only; no tag, source binding, request or OS identity.
        if (fleetEnabled) console.log("android-fleet-clear: " + JSON.stringify({
          phase, remote: remoteIds.has(session.instanceId), osCount: records.length,
          cacheHit, workerObserved, workerCleared, ...await restartClearScalars(session),
        }));
        return workerCleared;
      };
      if (records.length > 0) {
        presentWorkerTopics.add(tag); clearedWorkerPosts.delete(tag);
        return observed(false, false, false);
      }
      verifiedWorkerPosts.delete(tag);
      if (fleetEnabled) {
        if (clearedWorkerPosts.get(tag) === true) return observed(true, false, true);
        // No observed delivery/clear means no thaw evidence. An absent OS row alone is
        // not the worker's authoritative clear proof; fail closed without waking it.
        if (!presentWorkerTopics.has(tag)) return observed(false, false, false);
      }
      const cleared = await worker<boolean>("notificationCleared", `(async () => (await self.registration.getNotifications({tag:${JSON.stringify(tag)}})).length === 0)()`, true);
      if (fleetEnabled && cleared) {
        clearedWorkerPosts.set(tag, true); presentWorkerTopics.delete(tag);
      }
      // OS removal can precede getNotifications() catching up. A negative worker
      // sample is not stable absence; retain the thaw evidence until a true clear.
      return observed(false, true, cleared);
    },
    async presentation(session, level) {
      await mutate("shell", "input", "keyevent", "224");
      await Bun.sleep(1_200);
      await runtime.assertNotificationOwnership();
      const expected = expectation(session, level);
      const found = await findAndroidNotification(mutate, expected);
      await wait(async () => {
        const records = (await phaseRecords()).filter(record => record.tag.endsWith(expected.tag));
        return records.length === 1 && records[0]!.seen && records[0]!.visibleSince >= records[0]!.postedAt;
      }, "owned lock-screen visibility", 10_000);
      const texts = found.rowNodes.flatMap(node => [node.text, node.description]);
      const body = expected.body;
      const privateHidden = !texts.some(text => [session.title, session.cwdLabel, remote.label, FLEET_PUSH_LOCAL_LABEL].some(label => label !== undefined && text.includes(label)));
      const checked = { locked: parseKeyguardShowing(await command("shell", "dumpsys", "window")),
        title: texts.some(text => text.includes(expected.title)),
        detail: level === "private" ? privateHidden : texts.some(text => text.includes(body)),
        privacy: !texts.some(text => expected.forbidden.some(value => text.includes(value))) };
      if (!Object.values(checked).every(Boolean)) throw privacyFailure();
      return true;
    },
    async tap(session, stale) {
      const sourceOrigin = remoteIds.has(session.instanceId) ? remote.origin : identity.origin;
      const revoked = sourceOrigin === remote.origin && fleetRevoked;
      await runtime.assertNotificationOwnership();
      await runtime.lock();
      const observation: PushTapObservation = await chrome(async driver => {
        let attached: Promise<void> | undefined;
        let attachedError = false;
        let observerFailure = "none";
        let observerSafetyFailure: unknown;
        const observerErrors: unknown[] = [];
        const recordFailure = (error: unknown) => {
          attachedError = true;
          observerErrors.push(error);
          try { rethrowPushSafetyFailure(error); } catch { observerSafetyFailure ??= error; }
          const message = error instanceof Error ? error.message : "";
          const method = ["Page.enable", "Runtime.enable", "Network.enable", "Target.setAutoAttach", "Runtime.runIfWaitingForDebugger", "Page.addScriptToEvaluateOnNewDocument"].find(item => message.includes(item)) ?? "other";
          observerFailure = `${method}:${message.includes("timeout") ? "timeout" : message.includes("wasn't found") ? "unsupported" : "failed"}`;
        };
        let launches = 0;
        let preflights = 0;
        let successful = 0;
        let currentGeneration = false;
        let currentRequest = false;
        let modeMatches = false;
        let routeObserved = false;
        let routeScrubbed = false, apiScrubbed = true, metadataObserved = false;
        const observeRoute = (value: unknown) => {
          if (routeObserved || !isPushNotificationRoute(value, identity.origin)) return;
          routeObserved = true; routeScrubbed = false; apiScrubbed = true; metadataObserved = false;
        };
        let tabsSeen = 0, pagesSeen = 0, pausedTabs = 0, pausedPages = 0;
        const requests = new Set<string>();
        type PageCategory = "owned" | "blank" | "other";
        type PageTarget = { category: PageCategory; sessionId?: string; observing?: Promise<void> };
        const pageTargets = new Map<string, PageTarget>();
        const pageCategories = { owned: 0, blank: 0, other: 0, toOwned: 0 };
        const attachmentAdmissions = { attached: 0, created: 0, changed: 0, inventory: 0 };
        let duplicatePausedPages = 0;
        const tabWatches: Promise<void>[] = [];
        let stage = "observer admission";
        const notePage = (targetId: string, url: unknown): PageTarget => {
          const category: PageCategory = typeof url === "string" && url.startsWith(`${identity.origin}/`) ? "owned" :
            url === undefined || url === "" || url === "about:blank" ? "blank" : "other";
          let target = pageTargets.get(targetId);
          if (target === undefined) {
            target = { category };
            pageTargets.set(targetId, target);
            pageCategories[category]++;
          } else if (target.category !== category) {
            if (category === "owned") pageCategories.toOwned++;
            pageCategories[category]++;
            target.category = category;
          }
          return target;
        };
        const attach = (targetId: string, target: PageTarget, admission: keyof typeof attachmentAdmissions, pausedSession?: string) => {
          if (target.observing !== undefined) {
            // Discovery may attach first, before auto-attach reports its paused session.
            // Resume that session only once our observer is ready; never strand the page.
            if (pausedSession !== undefined) {
              duplicatePausedPages++;
              attached = (attached ?? target.observing).then(async () => {
                if (!attachedError) await driver.sessionSend(pausedSession, "Runtime.runIfWaitingForDebugger");
              }).catch(recordFailure);
            }
            return;
          }
          attachmentAdmissions[admission]++;
          const previous = attached ?? Promise.resolve();
          attached = previous.then(async () => {
            const attachedSession = target.sessionId;
            if (attachedSession === undefined) {
              await driver.attachTab(targetId);
              await driver.send("Network.enable");
            } else {
              await Promise.all([driver.sessionSend(attachedSession, "Network.enable"), driver.attachTab(targetId, attachedSession)]);
            }
            if (pausedSession !== undefined) await driver.sessionSend(pausedSession, "Runtime.runIfWaitingForDebugger");
          }).catch(recordFailure);
          target.observing = attached;
        };
        const stopListening = driver.onEvent((method, params) => {
          if (method === "Target.targetInfoChanged" || method === "Target.targetCreated") {
            const target = params.targetInfo as { type?: string; targetId?: string; url?: string } | undefined;
            if (target?.type === "page" && typeof target.targetId === "string") {
              const page = notePage(target.targetId, target.url);
              observeRoute(target.url);
              // Existing tab shells can change from a native/unrelated page into our
              // notification page without another attachedToTarget event.
              if (page.category === "owned") attach(target.targetId, page, method === "Target.targetCreated" ? "created" : "changed");
            }
          }
          if (method === "Page.frameStartedNavigating" || method === "Page.navigatedWithinDocument") observeRoute(params.url);
          if (method === "Target.attachedToTarget") {
            const target = params.targetInfo as { type?: string } | undefined;
            if (target?.type === "tab") { tabsSeen++; if (params.waitingForDebugger === true) pausedTabs++; }
            if (target?.type === "page") { pagesSeen++; if (params.waitingForDebugger === true) pausedPages++; }
          }
          if (method === "Target.attachedToTarget") {
            const target = params.targetInfo;
            if (typeof target !== "object" || target === null || !("type" in target) || !("targetId" in target) || typeof target.targetId !== "string") return;
            const targetId = target.targetId;
            const attachedSession = params.sessionId;
            if (typeof attachedSession !== "string") { attachedError = true; return; }
            if (target.type === "tab") {
              // Current Chromium attaches tab targets at browser level, then their page children.
              // A removed WebAPK task may retain its tab shell, so existing tabs need child watches.
              const watching = Promise.all([
                driver.sessionSend(attachedSession, "Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: "page" }, { exclude: true }] }),
                ...(params.waitingForDebugger === true ? [driver.sessionSend(attachedSession, "Runtime.runIfWaitingForDebugger")] : []),
              ]).then(() => {}).catch(recordFailure);
              tabWatches.push(watching);
              return;
            }
            if (target.type !== "page") return;
            const page = notePage(targetId, "url" in target ? target.url : undefined);
            page.sessionId = attachedSession;
            if (page.category === "other") {
              // Do not initialize Chrome's undriveable native new-tab page or unrelated web pages.
              if (params.waitingForDebugger === true) void driver.sessionSend(attachedSession, "Runtime.runIfWaitingForDebugger").catch(recordFailure);
              return;
            }
            if ("url" in target) observeRoute(target.url);
            attach(targetId, page, "attached", params.waitingForDebugger === true ? attachedSession : undefined);
          }
          if (method === "Page.frameNavigated") {
            // Page/Network observation belongs to the attachment, not its execution context.
            // Keep it through same-target document replacement; evaluate waits independently.
            const frame = params.frame;
            if (typeof frame === "object" && frame !== null && "url" in frame) observeRoute(frame.url);
          }
          if (method === "Page.navigatedWithinDocument" && params.url === `${identity.origin}/`) routeScrubbed = true;
          if (method === "Network.requestWillBeSent") {
            const request = params.request;
            if (typeof request !== "object" || request === null || !("url" in request) || typeof request.url !== "string") return;
            const requestUrl = request.url;
            observeRoute(requestUrl);
            if (routeObserved && [identity.origin, remote.origin].some(origin => requestUrl.startsWith(`${origin}/api/`))) apiScrubbed &&= routeScrubbed;
            if (routeObserved && request.url === `${sourceOrigin}/api/v1/sessions`) metadataObserved = true;
            const requestKind = pushLaunchRequestKind(request.url, "method" in request ? request.method : undefined);
            if (requestKind === undefined) return;
            if (requestKind === "preflight") { preflights++; return; }
            launches++;
            if (request.url !== `${sourceOrigin}/api/v1/sessions/${encodeURIComponent(session.instanceId)}/launch`) return;
            if (typeof params.requestId === "string") requests.add(params.requestId);
            if ("postData" in request && typeof request.postData === "string") {
              ({ currentGeneration, currentRequest, modeMatches } = observePushLaunch(session, request.postData));
            }
          }
          if (method === "Network.responseReceived" && typeof params.requestId === "string" && requests.has(params.requestId)) {
            const response = params.response;
            if (typeof response === "object" && response !== null && "status" in response && response.status === 200) successful++;
          }
        });
        try {
          await driver.browserSend("Target.setDiscoverTargets", { discover: true, filter: [{ type: "tab" }, { type: "page" }, { exclude: true }] });
          await driver.browserSend("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: true, flatten: true, filter: [{ type: "tab" }, { exclude: true }] });
          await Promise.all(tabWatches);
          if (attachedError) throw new Error("notification child observers unavailable");
          const existing = await targetForOrigin(driver);
          if (existing !== undefined) { attach(existing, notePage(existing, `${identity.origin}/`), "inventory"); await attached; }
          stage = "notification input";
          await mutate("shell", "input", "keyevent", "224");
          await Bun.sleep(1_200);
          await tapAndroidNotification(mutate, expectation(session));
          stage = "keyguard authentication";
          // Menu/dismiss-keyguard would replace the notification's pending launch action.
          // Authenticate the bouncer created by the tap, without another dismiss request.
          try {
            await authenticateAndroidNotification({ command, revealPin: () => showAndroidPinBouncer(mutate),
              unlock: async () => { await runtime.beforeEffect(); await unlockAndroidKeyguard(serial!, undefined, undefined, execution); }, wait });
          } catch (error) {
            rethrowPushSafetyFailure(error);
            let nodes: AndroidUiNode[], remaining: number;
            try {
              nodes = await readAndroidUi(command);
              remaining = (await readAndroidNotificationRecords(command, packageName!)).filter(record => record.tag.endsWith(`omp-attention-${session.instanceId}`)).length;
            } catch (diagnosticError) {
              throw new Error("notification authentication diagnostics failed", { cause: new AggregateError([error, diagnosticError]) });
            }
            throw new Error(`notification authentication unavailable (owned records: ${remaining}; secure inputs: ${nodes.filter(node => node.systemInput).length})`, { cause: error });
          }
          stage = "page attachment";
          await wait(async () => { if (attachedError) throw new Error("tap observer could not attach"); return attached !== undefined; }, "notification target");
          await attached;
          if (attachedError) throw new Error("tap observer could not attach");
          stage = "client destination";
          await wait(async () => {
            if (launches > 1 || successful > 1 || (stale && launches !== 0)) throw new Error("notification tap made an unexpected launch");
            // A restored tab can briefly expose its old connected DOM before the tap navigates it.
            // Never accept that surface before this tap's own revalidation/launch is observed.
            if (stale ? !metadataObserved && !revoked : launches !== 1 || successful !== 1) return false;
            return driver.evaluate<boolean>(stale ?
              'location.pathname === "/" && document.querySelector("#status-banner")?.dataset.kind === "expired"' :
              `location.pathname === "/client/" && document.querySelector(".conn-chip")?.dataset.state === "connected" &&
                [...document.querySelectorAll('.sh-ask-option')].some(button => button.textContent?.includes(${JSON.stringify(PUSH_FIXTURE_ASK_BODY)}) && !button.disabled)`);
          }, "notification destination", 90_000);
          if (!stale && !modeMatches) throw new Error("notification tap requested the wrong authority mode");
          stage = "surface readback";
          const surface = await driver.evaluate<{ writable: boolean; readOnly: boolean; expired: boolean; scrubbed: boolean }>(`(() => {
            const editor = document.querySelector('.sh-composer-input');
            const choices = [...document.querySelectorAll('.sh-ask-option')].filter(button => button.textContent?.includes(${JSON.stringify(PUSH_FIXTURE_ASK_BODY)}));
            return { writable: (editor instanceof HTMLTextAreaElement && !editor.disabled) || (choices.length === 1 && choices[0] instanceof HTMLButtonElement && !choices[0].disabled),
              readOnly: editor instanceof HTMLTextAreaElement && editor.disabled,
              expired: location.pathname === '/' && document.querySelector('#status-banner')?.dataset.kind === 'expired',
              scrubbed: location.search === '' && location.hash === '' };
          })()`);
          return { launches, successful, currentGeneration, currentRequest, scrubbedBeforeNetwork: routeObserved && routeScrubbed && apiScrubbed && (metadataObserved || revoked) && surface.scrubbed,
            writable: surface.writable, readOnly: surface.readOnly, expired: surface.expired };
        } catch (error) {
          if (observerSafetyFailure !== undefined) throw new AggregateError([observerSafetyFailure], "Android Push observer safety failure",
            { cause: new AggregateError([error, ...observerErrors], "Android Push observer diagnostics") });
          if (error instanceof Error && observerErrors.length > 0) error.cause = new AggregateError(
            [...(error.cause === undefined ? [] : [error.cause]), ...observerErrors], "Android Push observer diagnostics");
          rethrowPushSafetyFailure(error);
          if (everyError(error, nested => nested instanceof NotificationOverlapError)) throw error;
          // Already-observed closed values only: secondary device reads must not mask the cause.
          const diagnostics = { observerFailure, tabsSeen, pagesSeen, pausedTabs, pausedPages, launches, preflights, successful,
            currentGeneration, currentRequest, modeMatches, routeObserved, routeScrubbed, metadataObserved,
            pageCategories, attachmentAdmissions, duplicatePausedPages };
          throw new Error(`Android Push tap failed during ${stage}: ${JSON.stringify(diagnostics)}`, { cause: error });
        } finally {
          stopListening();
          // withAndroidChrome closes the owned CDP connection, detaching its auto-attached targets.
        }
      }, { port: 9238, launchBrowser: false, ...(execution === undefined ? {} : { execution }) });
      await runtime.assertNotificationOwnership();
      return observation;
    },
    async triage(action) {
      return page("triage", async driver => {
        // Count only what the control causes: a starting app re-registers its push subscription.
        let counting = false;
        let mutations = 0;
        await driver.send("Network.enable");
        const stopListening = driver.onEvent((method, params) => {
          const request = params.request;
          if (counting && method === "Network.requestWillBeSent" && typeof request === "object" && request !== null && "method" in request && "url" in request &&
            request.method !== "GET" && typeof request.url === "string" && request.url.startsWith(`${identity.origin}/`)) mutations++;
        });
        try {
          // Reload only away from the directory: an open Undo window lives in page memory.
          if (!await driver.evaluate<boolean>('location.pathname === "/"')) await navigateRoot(driver);
          // That re-registration settles the notification control; wait for it and the directory.
          await wait(async () => driver.evaluate<boolean>('document.querySelector("#status-banner")?.dataset.kind === "ready" && !["checking", undefined].includes(document.querySelector("#notify")?.dataset.state)'), "ready directory");
          if (action !== undefined) {
            await runtime.beforeEffect();
            counting = true;
            const clicked = await driver.evaluate<boolean>(`(() => {
              if (${JSON.stringify(action.kind)} === "hold") {
                const options = document.querySelector('article.queue-hero[data-instance-id="' + CSS.escape(${JSON.stringify("instanceId" in action ? action.instanceId : "")}) + '"] .hero-options');
                if (!(options instanceof HTMLButtonElement) || options.disabled) return false;
                options.click();
              }
              const control = document.querySelector(${JSON.stringify(TRIAGE_CONTROLS[action.kind])}.replaceAll("$ID", CSS.escape(${JSON.stringify("instanceId" in action ? action.instanceId : "")})));
              if (!(control instanceof HTMLButtonElement) || control.disabled) return false;
              control.click(); return true;
            })()`);
            if (!clicked) throw new Error(`Android Push ${action.kind} control unavailable`);
          }
          await Bun.sleep(action?.settleMs ?? 1_500);
          return { ...await driver.evaluate<Omit<TriageObservation, "mutations">>(DIRECTORY_STATE), mutations };
        } finally {
          stopListening();
        }
      });
    },
    async replay(session) {
      if (session.ask === undefined || currentEpoch === undefined) throw new Error("Android Push replay needs the request it re-presents");
      const expected = expectation(session);
      // Launching the app re-saves its subscription, and the gateway then re-sends each current ask
      // on this tag, replacing the replay. A newer ask therefore needs the app already open.
      const live = remoteIds.has(session.instanceId) ? await snapshot(currentEpoch, "remote") :
        [await snapshot(currentEpoch), await snapshot(currentEpoch, "secondary")].find(candidate => candidate?.instanceId === session.instanceId);
      if (fleetObserver === undefined && live?.ask !== undefined && live.ask.requestId !== session.ask.requestId &&
        webApkTasks(await command("shell", "dumpsys", "activity", "activities"), expected.packageName).length === 0) {
        throw new Error("Android Push replay over a newer ask needs the app already open");
      }
      const posted = async () => (await phaseRecords()).filter(record => record.tag.endsWith(expected.tag));
      const before = Math.max(0, ...(await posted()).map(record => record.postedAt));
      // The worker's own fields for this request: metadata only, as the push that carried it.
      const options = { tag: expected.tag, icon: "/icon-192.png", badge: "/badge-96.png", ...(expected.body === "" ? {} : { body: expected.body }),
        data: { version: fleetEnabled ? 3 : PUSH_API_VERSION, type: "attention", instanceId: session.instanceId, requestId: session.ask.requestId,
          ...(remoteIds.has(session.instanceId) ? { source: remote.binding } : {}) } };
      if (fleetObserver !== undefined) {
        // Reopening the directory can reconcile away the deliberately stale replay before
        // its OS observation. Seed it through the already-held worker with the page closed.
        await runtime.closePwa();
        await runtime.beforeEffect();
        await worker("replay", `(async () => {
          await self.registration.showNotification(${JSON.stringify(expected.title)}, ${JSON.stringify(options)});
          return true;
        })()`);
      } else {
        await page("replay", async driver => {
          await runtime.beforeEffect();
          await driver.evaluate(`(async () => {
            await (await navigator.serviceWorker.ready).showNotification(${JSON.stringify(expected.title)}, ${JSON.stringify(options)});
          })()`);
        });
      }
      try {
        await wait(async () => {
          const records = await posted();
          return records.length === 1 && records[0]!.postedAt > before && records[0]!.title === expected.title && records[0]!.body === expected.body;
        }, "replayed notification", 15_000);
      } catch (error) {
        rethrowPushSafetyFailure(error);
        // The closed values the wait saw, so a missing replay names what the device did show.
        const seen = (await posted().catch(diagnosticError => {
          throw new Error("Android Push replay diagnostics failed", { cause: new AggregateError([error, diagnosticError]) });
        })).map(record => ({ tag: record.tag.slice(-48), title: record.title, body: record.body, postedAfterBaseline: record.postedAt > before }));
        throw new Error(`${error instanceof Error ? error.message : "Android Push replayed notification unavailable"} (expected title ${JSON.stringify(expected.title)}, body ${JSON.stringify(expected.body)}; records ${JSON.stringify(seen)})`, { cause: error });
      }
      await runtime.closePwa();
    },
    async dismissOwned() {
      const topics = observedTopics;
      await page("dismissOwned", async driver => {
        await runtime.beforeEffect();
        await driver.evaluate(`(async () => {
          const topics = ${JSON.stringify(topics)};
          for (const notice of await (await navigator.serviceWorker.ready).getNotifications()) if (topics.includes(notice.tag)) notice.close();
        })()`);
      });
      await wait(async () => (await phaseRecords()).every(record => !topics.some(topic => record.tag.endsWith(topic))), "owned notification dismissal", 15_000);
    },
    async answer() {
      await wake();
      await chrome(async driver => {
        const target = await targetForOrigin(driver);
        if (target === undefined) throw new Error("authoritative Control target unavailable");
        await driver.attachTab(target);
        await runtime.beforeEffect();
        const answered = await driver.evaluate<boolean>(`(() => {
          const buttons = [...document.querySelectorAll('.sh-ask-option')].filter(element => element.textContent?.includes(${JSON.stringify(PUSH_FIXTURE_ASK_BODY)}));
          if (buttons.length !== 1 || buttons[0].disabled) return false; buttons[0].click(); return true;
        })()`);
        if (!answered) throw new Error("authoritative Control answer unavailable");
        await wait(async () => driver.evaluate<boolean>('document.querySelector(".sh-ask-send") instanceof HTMLButtonElement && !document.querySelector(".sh-ask-send").disabled'), "selected answer submission");
        await runtime.beforeEffect();
        await driver.evaluate('document.querySelector(".sh-ask-send").click()');
      }, { port: 9238, launchBrowser: false, ...(execution === undefined ? {} : { execution }) });
    },
    async forceStop() { await runtime.closePwa(); await mutate("shell", "am", "force-stop", "com.android.chrome"); },
    async permission(value) {
      await page("permission", async driver => {
        // Android may freeze the browser after task removal; wake it before probing
        // and releasing the retained override connection at the end of the window.
        if (value === "denied" && releasePermission === undefined) {
          await runtime.beforeEffect();
          releasePermission = await holdAndroidNotificationDenial(identity.origin, (run, context) =>
            chrome(run, { port: 9237, launchBrowser: false, ...(context === undefined ? {} : { execution: context }) }), execution);
        } else if (value !== "denied" && releasePermission !== undefined) {
          await runtime.beforeEffect();
          const release = releasePermission; releasePermission = undefined;
          await release();
        }
        await navigateRoot(driver);
        const state = await browserState(driver);
        if (state.permission !== value) throw new Error("origin notification permission did not change");
        if (value === "denied") {
          await driver.evaluate('document.querySelector("#settings").click()');
          if (!await driver.evaluate<boolean>('document.querySelector("#notify")?.dataset.state === "blocked" && document.querySelector("#notify")?.disabled === true')) throw new Error("notification Settings did not expose blocked permission");
        }
      });
    },
    async doze(enabled) {
      if (enabled) {
        await mutate("shell", "dumpsys", "battery", "unplug");
        await runtime.lock();
        await mutate("shell", "dumpsys", "deviceidle", "force-idle", "deep");
      } else {
        await mutate("shell", "dumpsys", "deviceidle", "unforce");
        await mutate("shell", "dumpsys", "battery", "reset");
      }
      const idle = await command("shell", "dumpsys", "deviceidle");
      if (/mForceIdle=true/u.test(idle) !== enabled || (enabled && !/mState=IDLE\b/u.test(idle))) throw new Error("forced Doze state mismatch");
    },
    async network(value) {
      await restoreAndroidRadios({ airplane: value === "airplane", wifi: value === "wifi", mobile: value !== "airplane" }, command, mutate);
      await Bun.sleep(5_000);
      if (value === "airplane") return (await runtime.device()).airplane;
      if (value === "cellular") {
        const connectivity = await command("shell", "dumpsys", "connectivity");
        const networks = connectivity.split(/NetworkAgentInfo/u);
        if (!networks.some(network => network.includes("Transports: CELLULAR") && network.includes("VALIDATED"))) return false;
      }
      try {
        await page("network", async driver => {
          await wait(async () => driver.evaluate<boolean>(`fetch('/api/v1/sessions', {cache:'no-store', signal:AbortSignal.timeout(4000)}).then(r=>r.ok).catch(()=>false)`), "tailnet network", 45_000);
        }, true);
        return true;
      } catch (error) { rethrowPushSafetyFailure(error); return false; }
    },
    async sinks(epoch) {
      const fixture = await snapshot(epoch);
      if (fixture === undefined) throw new Error("fixture missing for sink sweep");
      const result = await page("sinks", async driver => driver.evaluate<Record<string, boolean | number>>(`(async () => {
        ${PAGE_PRELUDE}
        const marker = 'SYNTHETIC-PUSH-SINK-CONTROL-53fa479c'; const key = ${JSON.stringify(`__push_sink_control_${epoch}`)};
        const registration = await navigator.serviceWorker.ready;
        const before = history.state; const url = location.href; let db;
        const found = new Set();
        try {
          localStorage.setItem(key,marker); sessionStorage.setItem(key,marker); document.cookie=key+'='+marker+';path=/';
          await (await caches.open(key)).put('/'+key,new Response(marker));
          db=await openDb(key,1,handle=>handle.createObjectStore('s'));
          await new Promise((resolve,reject)=>{const tx=db.transaction('s','readwrite');tx.objectStore('s').put(marker,'k');tx.oncomplete=resolve;tx.onerror=reject;});
          history.replaceState({control:marker},'', '/#'+marker);
          await registration.showNotification(marker,{tag:key,body:marker,data:{control:marker}});
          await scanSinks(value=>typeof value==='string'&&value.includes(marker),sink=>found.add(sink));
        } finally {
          localStorage.removeItem(key);sessionStorage.removeItem(key);document.cookie=key+'=;path=/;max-age=0';await caches.delete(key);
          db?.close();await new Promise((resolve,reject)=>{const r=indexedDB.deleteDatabase(key);r.onsuccess=resolve;r.onerror=reject;});
          history.replaceState(before,'',url);for(const n of await registration.getNotifications({tag:key}))n.close();
        }
        const required=['localStorage','sessionStorage','cookie','cacheBody','indexedDB','locationHash','historyState','notificationTitle','notificationBody','notificationData'];
        const residual=[];await scanSinks(value=>typeof value==='string'&&value.includes(marker),sink=>residual.push(sink));
        const response=await fetch('/api/v1/sessions/'+${JSON.stringify(fixture.instanceId)}+'/launch',{method:'POST',headers:{'content-type':'application/json'},cache:'no-store',body:JSON.stringify({generation:${fixture.generation},mode:'view'})});
        if(!response.ok)throw Error('sink launch refused');
        const payload=await response.json();const raw=payload.capability;
        if(typeof raw!=='string')throw Error('sink launch missing material');
        const needles=[raw,...raw.split(/[\\/?#&=]/).filter(part=>part.length>=16)];const hits=[];
        await scanSinks(value=>typeof value==='string'&&needles.some(needle=>value.includes(needle)),sink=>hits.push(sink));
        return {detectable:required.every(sink=>found.has(sink)),clean:hits.length===0&&residual.length===0,sinks:required.length,findings:hits.length};
      })()`), true);
      const gatewayLogsDiscarded = options.gatewayLogsDiscarded ?? (() => gatewayRawLogsDiscarded(execute));
      return { ...result, gatewayLogsDiscarded: await gatewayLogsDiscarded(),
        gatewayStructuredLogsSafe: options.qualificationLogs === undefined ? false : await options.qualificationLogs.healthy() };
    },
    async cleanup(step, progress) {
      currentEpoch = progress.epoch;
      switch (step) {
        case "fleet": {
          if (progress.fleetPrepared !== true) break;
          fleetPrepared = true;
          await runWithRestoration("fleet observer lifecycle", async () => {
            const owner = await execute(["test", "-f", posix.join(fleetRoot(progress.epoch), "owner.json")]);
            if (owner.exitCode !== 0) await runtime.fleet.host("restore", progress.epoch);
            else {
              let workerRestored = false;
              await runWithRestoration("fleet enrollment and hosts", async () => {
                await runtime.fleet.host("coordinator-up", progress.epoch);
                await runtime.fleet.select(false);
              }, [
                () => runtime.fixture("stop", progress.epoch, "remote"),
                async () => {
                  workerRestored = await worker<boolean>("restoreBadgeObserver", `(() => {
                    const push = self.__ompQualificationPush;
                    if (push) {
                      self.removeEventListener("push", push.listener);
                      if (push.showDescriptor) Object.defineProperty(self.registration, "showNotification", push.showDescriptor);
                      else delete self.registration.showNotification;
                      if (self.registration.showNotification !== push.show) return false;
                      delete self.__ompQualificationPush;
                    }
                    const state = self.__ompQualificationBadge;
                    if (!state) return true; // This worker restarted, or was already unpatched.
                    if (state.setDescriptor) Object.defineProperty(navigator, "setAppBadge", state.setDescriptor); else delete navigator.setAppBadge;
                    if (state.clearDescriptor) Object.defineProperty(navigator, "clearAppBadge", state.clearDescriptor); else delete navigator.clearAppBadge;
                    if (navigator.setAppBadge !== state.set || navigator.clearAppBadge !== state.clear) return false;
                    delete self.__ompQualificationBadge;
                    return true;
                  })()`);
                  if (!workerRestored) throw new Error("fleet worker badge restoration unproven");
                },
                async () => {
                  if (!workerRestored) throw new Error("fleet ownership retained for worker badge restoration");
                  await runtime.fleet.host("restore", progress.epoch);
                },
              ]);
            }
          }, [async () => {
            const observer = fleetObserver;
            try { await observer?.close(); } finally { fleetObserver = undefined; }
          }]);
          fleetEnabled = false; fleetPrepared = false;
          progress.fleetPrepared = false;
          break;
        }
        case "fixtureAsk":
          if (progress.fleetPrepared === true &&
            (await execute(["test", "-f", posix.join(fleetRoot(progress.epoch), "owner.json")])).exitCode === 0) {
            await runtime.fleet.host("coordinator-up", progress.epoch);
          }
          // A not-yet-started fixture has nothing to settle. Stop verifies ownership before notification cleanup.
          for (const role of ["secondary", "primary"] as const) {
            if (await snapshot(currentEpoch, role) === undefined) continue;
            await runtime.fixture("answer", currentEpoch, role);
            await wait(async () => (await snapshot(currentEpoch!, role))?.inputRequired !== true, "cleanup authoritative resolution", 90_000);
          }
          break;
        case "notifications": {
          // No fixture or sink can exist before browser capture. Do not create browser effects
          // while cleaning up an earlier GCM refusal; inconsistent ownership remains unresolved.
          if (progress.browser === null) {
            if (progress.notificationTopicDigest !== null || progress.secondaryNotificationTopicDigest !== null) {
              throw new Error("notification ownership has no captured browser baseline");
            }
            break;
          }
          const digests = [progress.notificationTopicDigest, progress.secondaryNotificationTopicDigest, progress.remoteNotificationTopicDigest ?? null].filter((digest): digest is string => digest !== null);
          await page("cleanupNotifications", async driver => {
            // The fixtures are stopped, so the loaded directory drops their Hold and Hide records; wait for that.
            if (digests.length > 0) await driver.evaluate(`(async()=>{
              const owned = ${JSON.stringify(digests)};
              const digest = async tag => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tag)))].map(byte => byte.toString(16).padStart(2,'0')).join('');
              for (const notice of await (await navigator.serviceWorker.ready).getNotifications()) if (owned.includes(await digest(notice.tag))) notice.close();
            })()`);
            if (digests.length > 0) await wait(async () => driver.evaluate<boolean>(`(async()=>{
              const owned = ${JSON.stringify(digests)};
              const digest = async tag => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(tag)))].map(byte => byte.toString(16).padStart(2,'0')).join('');
              for (const key of ${JSON.stringify(LOCAL_TRIAGE_KEYS)}) {
                let records;
                try { records = JSON.parse(localStorage.getItem(key) ?? '[]'); } catch { return false; }
                if (!Array.isArray(records) || records.length > 1024) return false;
                for (const record of records) {
                  if (!record || typeof record.instanceId !== 'string' ||
                    key.endsWith('.v2') && (typeof record.sourceId !== 'string' || typeof record.sourceOrigin !== 'string')) return false;
                  if (owned.includes(await digest('omp-attention-' + record.instanceId))) return false;
                }
              }
              return true;
            })()`), "owned local triage records cleanup");
            await driver.evaluate(`(async()=>{
              const key=${JSON.stringify(`__push_sink_control_${currentEpoch}`)};
              for(const n of await (await navigator.serviceWorker.ready).getNotifications({tag:key}))n.close();
              localStorage.removeItem(key);sessionStorage.removeItem(key);document.cookie=key+'=;path=/;max-age=0';await caches.delete(key);
              await new Promise((resolve,reject)=>{const request=indexedDB.deleteDatabase(key);request.onsuccess=resolve;request.onerror=reject;request.onblocked=()=>reject(Error('owned sink database is still open'));});
            })()`);
          }, true);
          if (digests.length > 0) await wait(async () => (await readAndroidNotificationRecords(command, packageName!)).every(record => digests.every(digest => !notificationMatchesDigest(record.tag, digest))), "owned notification cleanup");
          break;
        }
        case "browser":
          await runWithRestoration("Android Push browser", async () => {
            if (progress.browser === null) return;
            // Non-granted admission is rejected before permission/subscription mutations.
            if (progress.browser.permission === "granted") await runtime.permission("granted");
            if (progress.browser.permission === "granted" && progress.browser.subscribed) await runtime.detail(progress.browser.detail);
            else if (progress.browser.permission === "granted") await page("cleanupSubscription", async driver => {
              const state = await browserState(driver);
              if (state.subscribed) { await driver.evaluate('document.querySelector("#settings").click();document.querySelector("#notify").click()');
                await wait(async () => !(await browserState(driver)).subscribed, "subscription removal"); }
            }, true);
            await page("cleanupBrowser", async driver => {
              const state = await browserState(driver);
              if (state.subscribed !== progress.browser!.subscribed || state.permission !== progress.browser!.permission ||
                (state.subscribed && state.detail !== progress.browser!.detail)) throw new Error("browser baseline was not restored");
            }, true);
          }, [async () => {
            // A killed driver loses the permission override but may leave its adb listener.
            // Fresh-process cleanup removes only this lane's exact device/socket forwards.
            const selected = await selectDevice();
            const ports = ownedPushForwards(await command("forward", "--list"), selected, resolveAndroidBrowserTarget().devtoolsSocket);
            await runWithRestoration("Android Push debug forwards", () => undefined, ports.map(port => () => mutate("forward", "--remove", port)));
          }]);
          break;
        case "doze": await runtime.doze(false); break;
        case "network": {
          await restoreAndroidRadios(progress.device, command, mutate);
          // An Airplane baseline intentionally has no live VPN path to recover.
          if (progress.device.wifi && !progress.device.airplane) {
            // Before push transport and VPN checks, so they observe the network any reconnect leaves.
            const dns = await ensureAndroidPublicDns(command, mutate, milliseconds => runtime.pause(milliseconds));
            console.error(`android-public-dns: ${JSON.stringify({ resolved: true, vpnReconnected: dns.vpnReconnected })}`);
            await runtime.pushTransport!({ wifi: true, mobile: progress.device.mobile });
            const connectivity = await boundedAdb(await selectDevice(), ["shell", "dumpsys", "connectivity"], 10_000);
            checkExecution();
            if (!parseAndroidVpnNetwork(connectivity)) throw new Error("Tailscale VPN was not restored after push transport recovery");
          }
          const after = await runtime.device();
          if (after.wifi !== progress.device.wifi || after.mobile !== progress.device.mobile || after.airplane !== progress.device.airplane) throw new Error("radio baseline was not restored");
          break;
        }
        case "task":
          // Restore the task through ADB only: browser cleanup has already contained CDP.
          if (progress.device.webApkTask) {
            packageName ??= await requireWebApk(command, identity.origin);
            await openWebApk(mutate, packageName);
          } else await runtime.closePwa();
          if (progress.device.locked || !progress.device.awake) await runtime.lock(); else await wake();
          if (progress.device.awake && progress.device.locked) await mutate("shell", "input", "keyevent", "224");
          {
            const after = await runtime.device();
            if (!Object.entries(progress.device).every(([key, value]) => after[key as keyof PushDeviceBaseline] === value)) throw new Error("device baseline was not restored");
          }
          break;
        case "fixture":
          for (const role of ["secondary", "primary"] as const) {
            await runtime.fixture("stop", currentEpoch, role);
            await wait(async () => await snapshot(currentEpoch!, role) === undefined, "fixture unpublication", 45_000);
          }
          break;
      }
    },
  };
  const observe = runtime.observe;
  // One diagnostic sample at a time, started after each original verdict is fixed and never awaited
  // by it: a frozen worker or slow adb read cannot consume the caller's delivery deadline. A sample
  // uses only the already-held worker (no new target, page wake or verdict cache) and skips the
  // worker read while an earlier one on the same observer is still unanswered.
  let sampling = false, skipped = 0, samples = 0;
  let workerRead: { observer: PushWorkerObserver; read: Promise<unknown> } | undefined;
  const sampleAttention = (session: SessionMetadata, owner: string) => {
    if (sampling) { skipped++; return; }
    sampling = true;
    const observer = fleetObserver, deferred = observer !== undefined && workerRead?.observer === observer;
    const context = { phase, remote: remoteIds.has(session.instanceId), sample: ++samples, skipped, workerDeferred: deferred };
    skipped = 0;
    void fleetAttentionDiagnostics({
      command: async (...args) => boundedAdb(await selectDevice(), args, 3_000),
      packageName: owner, tag: notificationTag(session), session,
      ...(remoteIds.has(session.instanceId) ? { source: remote.binding } : {}),
      ...(observer === undefined || deferred ? {} : { evaluate: <T>(expression: string) => {
        const entry = { observer, read: observer.evaluate<T>(expression) };
        const settle = () => { if (workerRead === entry) workerRead = undefined; };
        workerRead = entry; entry.read.then(settle, settle);
        return entry.read;
      } }),
    }).then(scalars => { console.log("android-fleet-attention-diagnostic: " + JSON.stringify({ ...context, ...scalars })); },
      () => { /* A diagnostic never feeds or replaces a verdict. */ })
      .finally(() => { sampling = false; });
  };
  runtime.observe = async (session, level) => {
    try { return await observe(session, level); }
    finally { if (fleetEnabled && packageName !== undefined) sampleAttention(session, packageName); }
  };
  const restartReplacement = runtime.fleet.restartReplacement;
  // While the proof is withheld, sample the re-minted request's worker, OS and freezer state.
  runtime.fleet.restartReplacement = async (previous, current) => {
    const verified = await restartReplacement(previous, current);
    if (!verified && fleetEnabled && packageName !== undefined) sampleAttention(current, packageName);
    return verified;
  };
  return runtime;
}
