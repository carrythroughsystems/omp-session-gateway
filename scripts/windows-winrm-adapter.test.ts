import { expect, spyOn, test, setDefaultTimeout } from "bun:test";
import { join } from "node:path";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { classifyWindowsCommandFailure, command, reconnectWindowsTransport, reconcileWindowsUpload, WINDOWS_REBOOT_RECONNECT, windowsUploadStep, windowsWinrmDiagnostic, windowsWinrmResult, type WindowsReconnectBounds } from "./windows-qualification-runtime";
import { QualificationFailure, privateQualificationFailureDiagnostic, normalizeQualificationFailures } from "./qualification-failure";
import type { WindowsContext, WindowsTransportProbe } from "./windows-stable-qualification";
import { assertWindowsAllocation, windowsFailure, windowsRemaining } from "./windows-stable-qualification";
import * as winrmRuntime from "./windows-qualification-runtime";
import { HANG_DEADLINE_MS } from "../apps/gateway/test/test-support.ts";

setDefaultTimeout(2 * HANG_DEADLINE_MS);

test.each(["request", "request-expiry", "launch-fetch", "launch-json", "upload-step", "command"] as const)(
  "509 round2 Windows runtime preserves ordinary %s provenance", async stage => {
    const raw = new Error(`synthetic private ${stage} provenance`);
    const execution = { signal: new AbortController().signal, deadline: performance.now() + 60_000, nextFailureId: () => 1 };
    let error: unknown;
    if (stage.startsWith("request")) {
      const mock = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => {
        if (stage === "request-expiry") execution.deadline = 0;
        throw raw;
      }, { preconnect: globalThis.fetch.preconnect }));
      try { error = await winrmRuntime.request("https://synthetic.invalid", {}, "POST", undefined, execution).catch(error => error); }
      finally { mock.mockRestore(); }
    } else if (stage.startsWith("launch")) {
      error = await winrmRuntime.verifyWindowsStaleLaunch("https://synthetic.invalid", { instanceId: "synthetic", generation: 1 },
        async () => {
          if (stage === "launch-fetch") throw raw;
          return Object.assign(new Response("{}", { status: 409, headers: { "cache-control": "no-store" } }), { json: async () => { throw raw; } });
        }, execution).catch(error => error);
    } else if (stage === "upload-step") error = await windowsUploadStep("stream", async () => { throw raw; }).catch(error => error);
    else error = classifyWindowsCommandFailure(new winrmRuntime.WindowsCommandFailure(1, null, 0, 1, 1000, { cause: raw }), true, false, execution);
    expect(privateQualificationFailureDiagnostic(error).map(entry => entry.message)).toContain(raw.message);
    expect(JSON.stringify(normalizeQualificationFailures(error))).not.toContain(raw.message);
  });

test.each(["stable", "reconnect", "poll"] as const)("509 round2 Windows %s expiry retains the ordinary failing probe", async stage => {
  let now = 0;
  const raw = new Error("synthetic private expired probe");
  const clock = { now: () => now, sleep: async (ms: number) => { now += ms; } };
  const probe = async (): Promise<never> => { now = 90_000; throw raw; };
  const error = await (stage === "stable" ? winrmRuntime.waitForStableWindowsTransport(probe, clock, 90_000) :
    stage === "reconnect" ? reconnectWindowsTransport(probe, clock) :
    winrmRuntime.pollWindows(probe, 90_000, "synthetic poll", undefined, clock)).catch(error => error);
  expect(normalizeQualificationFailures(error)).toMatchObject([{ reason: "deadline_exceeded" }]);
  expect(privateQualificationFailureDiagnostic(error).map(entry => entry.message)).toContain(raw.message);
});

test("509 round2 WinRM invalid-output conversion retains the parsing error", () => {
  const raw = new Error("synthetic private decoder failure");
  const parser = spyOn(JSON, "parse").mockImplementation(() => { throw raw; });
  let error: unknown;
  try { windowsWinrmResult({ exitCode: 0, stdout: "{}", failure: null,
    teardown: { commandAttempted: true, commandStopped: true, shellAttempted: true, shellClosed: true } }, true); }
  catch (caught) { error = caught; }
  finally { parser.mockRestore(); }
  expect(privateQualificationFailureDiagnostic(error).map(entry => entry.message)).toContain(raw.message);
});

test.each(["cancel", "deadline"] as const)("council498r1 Windows Android subprocess owns %s and cleanup switches owner", async mode => {
  const controller = new AbortController(), killed: string[] = [];
  // hang-deadline: behavior-under-test -- the deadline branch must cancel the real child.
  let owner = { signal: controller.signal, deadline: performance.now() + (mode === "deadline" ? 20 : HANG_DEADLINE_MS), nextFailureId: () => 301 };
  const android = winrmRuntime.windowsAndroidCommands(() => owner);
  const result = android.runAdb(undefined, ["devices"], { timeoutMs: 60_000, spawn: (_argv, options) => {
    const child = Bun.spawn([process.execPath, "-e", "setTimeout(() => {}, 200)"], options);
    return { ...child, stdout: child.stdout, stderr: child.stderr, exited: child.exited,
      kill: signal => { killed.push(String(signal)); child.kill(signal); } };
  } }).then(() => false, () => true);
  if (mode === "cancel") setTimeout(() => controller.abort(), 20);
  expect(await result).toBe(true);
  expect(killed).toContain("SIGTERM");
  owner = { signal: new AbortController().signal, deadline: performance.now() + HANG_DEADLINE_MS, nextFailureId: () => 302 };
  expect(await android.runAdb(undefined, ["devices"], { spawn: (_argv, options) =>
    Bun.spawn([process.execPath, "-e", 'process.stdout.write("settled")'], options) })).toBe("settled");
});

test("503 Windows Pixel restoration gets a fresh ten-minute owner and the original failure allocator", async () => {
  const controller = new AbortController();
  controller.abort();
  let id = 600;
  const context = {
    epoch: "11111111-1111-4111-8111-111111111111", identity: {} as never,
    execution: { signal: controller.signal, deadline: 0, nextFailureId: () => ++id },
    assertEffect: () => { throw new Error("cancelled primary assertion"); },
    beforeEffect: async () => { throw new Error("cancelled primary checkpoint"); },
    mutation: async <T>(_key: string, _action: () => Promise<T>): Promise<T> => { throw new Error("cancelled primary mutation"); },
  };
  const started = performance.now();
  const restoration = winrmRuntime.windowsPixelRestorationContext(context);
  expect(restoration.execution?.signal).not.toBe(context.execution.signal);
  expect(restoration.execution?.signal.aborted).toBe(false);
  expect(restoration.execution!.deadline).toBeGreaterThanOrEqual(started + 10 * 60_000);
  expect(restoration.execution!.deadline).toBeLessThanOrEqual(performance.now() + 10 * 60_000);
  expect(restoration.execution!.nextFailureId()).toBe(601);
  await restoration.beforeEffect();
  restoration.assertEffect();
  expect(await restoration.mutation("restore", async () => "restored")).toBe("restored");
  expect(restoration.epoch).toBe(context.epoch);
});

test.skipIf(process.platform === "win32")("503 review production Pixel restores through real ADB ownership after cancelled smoke", async () => {
  const home = await mkdtemp(join(tmpdir(), "windows-pixel-runtime-"));
  const epoch = "11111111-1111-4111-8111-111111111111";
  const vault = join(home, ".local/share/omp-session-gateway/qualification/windows-vault", `${epoch}.json`);
  try {
    await mkdir(join(home, "bin"));
    await mkdir(join(home, ".local/share/omp-session-gateway/qualification/windows-vault"), { recursive: true, mode: 0o700 });
    for (const [name, value] of [[".vultr-apikey", "synthetic-provider-key"], [".ts-qual-authkey", "tskey-auth-synthetic"], [".ts-qual-apikey", "tskey-api-synthetic"]]) {
      await writeFile(join(home, name!), value!, { mode: 0o600 });
    }
    await writeFile(vault, JSON.stringify({ instance: "synthetic-instance", host: "192.0.2.1",
      password: "synthetic-password", origin: "https://synthetic.invalid" }), { mode: 0o600 });
    await writeFile(join(home, "bin/adb"), `#!/bin/sh
case "$*" in
  devices) printf 'List of devices attached\\nsynthetic-pixel device\\n' ;;
  '-s synthetic-pixel shell dumpsys activity activities')
    printf '%s\\n' '* Task{d #2 type=home I=com.android.launcher/.Launcher U=0}' 'topResumedActivity=ActivityRecord{d u0 com.android.launcher/.Launcher t2}' ;;
  '-s synthetic-pixel shell dumpsys power') printf 'mWakefulness=Awake\\n' ;;
  '-s synthetic-pixel shell dumpsys window') printf 'isKeyguardShowing=false\\n' ;;
  'forward --list') ;;
  '-s synthetic-pixel shell monkey -p com.android.launcher -c android.intent.category.HOME 1') printf 'restored\\n' >>"$HOME/restored" ;;
  *) exit 99 ;;
esac
`, { mode: 0o700 });
    const child = Bun.spawn([process.execPath, "--eval", `
import { spyOn } from "bun:test";
const android = await import(${JSON.stringify(new URL("./android-device.ts", import.meta.url).href)});
const smoke = await import(${JSON.stringify(new URL("./android-collab-smoke.ts", import.meta.url).href)});
const { createWindowsRuntime } = await import(${JSON.stringify(new URL("./windows-qualification-runtime.ts", import.meta.url).href)});
const { assertWindowsExecution, windowsFailure } = await import(${JSON.stringify(new URL("./windows-stable-qualification.ts", import.meta.url).href)});
const { pixelUnrestored } = await import(${JSON.stringify(new URL("./restoration.ts", import.meta.url).href)});
const controller = new AbortController();
let id = 800, restorationConnected = false, classifiedAfterRestore = false;
const execution = { signal: controller.signal, deadline: performance.now() + 60_000, nextFailureId: () => ++id };
const primary = windowsFailure("deadline_exceeded", "pixel_verified", "unknown", {}, execution);
spyOn(smoke, "runAndroidCollabSmoke").mockImplementation(async () => { controller.abort(); throw primary; });
spyOn(android, "withAndroidChrome").mockImplementation(async (action, options) => {
  assertWindowsExecution(options.execution);
  if (options.execution.signal === controller.signal) throw new Error("restoration inherited primary owner");
  restorationConnected = true;
  return action({ send: async () => ({ targetInfos: [] }) });
});
const runtime = await createWindowsRuntime({ execution });
const context = { epoch: ${JSON.stringify(epoch)}, identity: {},
  execution, assertEffect: () => assertWindowsExecution(execution),
  beforeEffect: async () => assertWindowsExecution(execution),
  mutation: async (_key, action) => { assertWindowsExecution(execution); return action(); } };
const error = await runtime.pixel(context).catch(error => {
  classifiedAfterRestore = restorationConnected && Bun.file(process.env.HOME + "/restored").size > 0;
  return error;
});
console.log(JSON.stringify({ primaryRetained: error === primary, poisoned: pixelUnrestored(error), restorationConnected, classifiedAfterRestore }));
`], { env: { ...process.env, HOME: home, PATH: join(home, "bin") + ":" + process.env.PATH },
      stdin: "ignore", stdout: "pipe", stderr: "pipe" });
    const [code, stdout, stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
    expect({ code, stderr }).toEqual({ code: 0, stderr: "" });
    expect(JSON.parse(stdout)).toEqual({ primaryRetained: true, poisoned: false, restorationConnected: true, classifiedAfterRestore: true });
    expect(await readFile(join(home, "restored"), "utf8")).toBe("restored\n");
    expect(JSON.parse(await readFile(vault, "utf8")).pixelState).toBeUndefined();
  } finally { await rm(home, { recursive: true, force: true }); }
});

test.each(["GET", "POST"])("council491 canceled provider %s is not infrastructure retry authority", async method => {
  const original = globalThis.fetch;
  const controller = new AbortController();
  let sends = 0;
  globalThis.fetch = (async (_url, options) => {
    sends += 1;
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(Response.json({ accepted: true })), 150);
      options?.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(options.signal!.reason); }, { once: true });
    });
  }) as typeof fetch;
  try {
    const result = winrmRuntime.request("https://synthetic.invalid", {}, method, undefined,
      { signal: controller.signal, deadline: performance.now() + 5_000, nextFailureId: () => 31 }).catch(error => error);
    setTimeout(() => controller.abort(new Error("synthetic cancellation")), 20);
    const error = await result;
    expect(error).toBeInstanceOf(QualificationFailure);
    if (!(error instanceof QualificationFailure)) throw new Error("expected typed provider cancellation");
    expect(error.evidence).toMatchObject({ id: 31, class: "harness", operation: method === "GET" ? "read_only" : "unknown" });
    expect(sends).toBe(1);
  } finally { globalThis.fetch = original; }
});

test.each([false, true])("council491 allocation budget cancels an owned POST with execution=%s", async bound => {
  const original = globalThis.fetch;
  const controller = new AbortController();
  let sends = 0;
  globalThis.fetch = (async (_url, options) => {
    sends += 1;
    return new Promise<Response>((resolve, reject) => {
      const timer = setTimeout(() => resolve(Response.json({ accepted: true })), 150);
      options?.signal?.addEventListener("abort", () => { clearTimeout(timer); reject(options.signal!.reason); }, { once: true });
    });
  }) as typeof fetch;
  try {
    const execution = bound ? { signal: controller.signal, deadline: performance.now() + 5_000, nextFailureId: () => 41 } : undefined;
    const error = await winrmRuntime.request("https://synthetic.invalid", {}, "POST", {}, execution, performance.now() + 20).catch(error => error);
    expect(error).toBeInstanceOf(QualificationFailure);
    if (!(error instanceof QualificationFailure)) throw new Error("expected typed allocation cancellation");
    expect(error.evidence).toMatchObject({ class: "harness", operation: "unknown" });
    expect(controller.signal.aborted).toBe(false);
    expect(sends).toBe(1);
  } finally { globalThis.fetch = original; }
});
const transportResult = (condition = "connection_timeout") => ({
  exitCode: -1, stdout: "", diagnostic: "private text ignored",
  failure: { kind: "transport", stage: "connection", condition, httpStatus: null, disposition: "not_started" },
  teardown: { commandAttempted: false, commandStopped: false, shellAttempted: false, shellClosed: false },
});
test.each(["unconfirmed", "inspection"] as const)("509 round2 upload %s keeps the original interrupted transport diagnostic", async stage => {
  const original = "synthetic private interrupted upload", recovery = new Error("synthetic private inspection failure");
  const error = await reconcileWindowsUpload({
    stream: async () => windowsWinrmResult({ ...transportResult(), diagnostic: original }, false, undefined, true),
    inspect: async () => { if (stage === "inspection") throw recovery; return { exists: true, matches: false, writerEnded: false }; },
    remove: async () => {},
  }).catch(error => error);
  const messages = privateQualificationFailureDiagnostic(error).map(entry => entry.message);
  expect(messages).toContain(original);
  if (stage === "inspection") expect(messages).toContain(recovery.message);
  else expect(normalizeQualificationFailures(error)).toMatchObject([{ reason: "mutation_unconfirmed" }]);
});

test("structured read-only timeouts are transient; text, credentials, encoding and malformed JSON are harness", () => {
  let failure: unknown;
  try { windowsWinrmResult(transportResult(), true); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(QualificationFailure);
  expect((failure as QualificationFailure).evidence).toMatchObject({ class: "infra_transient", reason: "connection_timeout", operation: "read_only" });
  for (const value of [
    { ...transportResult(), failure: { ...transportResult().failure, kind: "helper", condition: "helper_failure" } },
    { ...transportResult(), failure: { ...transportResult().failure, condition: "authentication" } },
    { exitCode: 0, stdout: "not json" },
  ]) {
    try { windowsWinrmResult(value, true); } catch (error) { failure = error; }
    expect((failure as QualificationFailure).evidence.class).toBe("harness");
  }
  try { windowsWinrmResult(transportResult(), false); } catch (error) { failure = error; }
  expect((failure as QualificationFailure).evidence.class).toBe("harness");
});
test("raw 143 is not a controller deadline", async () => {
  const error = await command([process.execPath, "-e", "process.exit(143)"]).catch(error => error);
  expect(error.controllerDeadline).toBe(false);
  expect(error.exitCode).toBe(143);
  expect(classifyWindowsCommandFailure(error, true, true).evidence).toMatchObject({ class: "harness", reason: "helper_failed" });
});
// Windows terminates the process directly; POSIX signal handlers and SIGKILL escalation do not apply.
test.skipIf(process.platform === "win32")("a stubborn subprocess gets SIGKILL after grace and both pipes drain before rejection", async () => {
  // hang-deadline: behavior-under-test -- force timeout and escalation of a deliberately live child.
  const probes: WindowsTransportProbe[] = [];
  const error = await command([process.execPath, "-e",
    'process.on("SIGTERM", () => { process.stdout.write("synthetic-private-output"); }); setInterval(() => {}, 1000);'], {
    timeoutMs: 150, terminationGraceMs: 25, transportProbe: async probe => { probes.push(probe); },
  }).catch(error => error);
  expect(error.controllerDeadline).toBe(true); expect(error.signal).toBe(9);
  expect(probes.at(-1)).toMatchObject({ controllerDeadline: true });
  expect(probes.at(-1)!.exitedAt).toBeGreaterThanOrEqual(probes.at(-1)!.killAt!);
  expect(classifyWindowsCommandFailure(error, true, true).evidence.reason).toBe("probe_deadline");
  expect(classifyWindowsCommandFailure(error, true, false).evidence.class).toBe("harness");
  expect(classifyWindowsCommandFailure(error, false, false).evidence.reason).toBe("mutation_unconfirmed");
  expect(JSON.stringify(error)).not.toContain("synthetic-private");
});
test.each([401, 403, 429, 503])("493 R1 contradictory HTTP %s plus reset evidence is harness, never transient", status => {
  const value = transportResult("connection_reset");
  let failure: unknown;
  try { windowsWinrmResult({ ...value, failure: { ...value.failure, httpStatus: status } }, true); } catch (error) { failure = error; }
  expect((failure as QualificationFailure).evidence).toMatchObject({ class: "harness", reason: "helper_failed" });
});
test("external cancellation reaps the subprocess but cannot become a probe deadline", async () => {
  const controller = new AbortController();
  const stopped = command([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
    timeoutMs: HANG_DEADLINE_MS, execution: { signal: controller.signal, deadline: performance.now() + HANG_DEADLINE_MS, nextFailureId: () => 1 },
  });
  setTimeout(() => controller.abort(), 30);
  const error = await stopped.catch(error => error);
  expect(error.controllerDeadline).toBe(false);
  expect(classifyWindowsCommandFailure(error, true, true).evidence.class).toBe("harness");
});
test.each([false, true])("499 R1 execution-clipped helper timer retains controller origin (readOnly=%s)", async readOnly => {
  // hang-deadline: behavior-under-test -- the controller deadline must win over the command timer.
  const execution = { signal: new AbortController().signal, deadline: performance.now() + 100, nextFailureId: () => 1 };
  const probes: WindowsTransportProbe[] = [];
  const failure = await command([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
    timeoutMs: 30_000, execution, transportProbe: async probe => { probes.push(probe); },
  }).catch(error => error);
  expect(failure.controllerDeadline).toBe(true);
  expect(probes.at(-1)?.controllerDeadline).toBe(true);
  expect(classifyWindowsCommandFailure(failure, readOnly, readOnly, execution).evidence).toMatchObject({
    reason: "deadline_exceeded", class: "harness", operation: readOnly ? "read_only" : "unknown",
    observations: { controllerDeadline: true, exitCode: failure.exitCode, signal: failure.signal },
  });
});
test.each(["abort", "execution-expiry", "command-expiry"] as const)("496 R2 %s during the initial checkpoint refuses helper spawn", async kind => {
  const controller = new AbortController();
  const execution = { signal: controller.signal, deadline: performance.now() + 60_000, nextFailureId: () => 1 };
  const spawn = spyOn(Bun, "spawn");
  try {
    const failure = await command([process.execPath, "-e", ""], {
      execution, timeoutMs: kind === "command-expiry" ? 10 : 60_000,
      transportProbe: async () => {
        if (kind === "abort") controller.abort();
        else if (kind === "execution-expiry") execution.deadline = performance.now() - 1;
        else await Bun.sleep(20);
      },
    }).catch(error => error);
    expect(spawn).not.toHaveBeenCalled();
    expect(failure).toBeInstanceOf(QualificationFailure);
    expect(failure.evidence).toMatchObject({ reason: "deadline_exceeded", operation: "not_started" });
  } finally { spawn.mockRestore(); }
});
test("496 R2 command owns cancellation before awaiting its first checkpoint", async () => {
  const controller = new AbortController(), listen = spyOn(controller.signal, "addEventListener");
  try {
    await expect(command(["synthetic-must-not-spawn"], {
      execution: { signal: controller.signal, deadline: performance.now() + 60_000, nextFailureId: () => 1 },
      transportProbe: async () => {
        expect(listen.mock.calls.some(call => call[0] === "abort")).toBe(true);
        controller.abort();
      },
    })).rejects.toThrow("deadline_exceeded");
  } finally { listen.mockRestore(); }
});
test.each(["provider Windows allocation", "certificate-pinned interactive RDP"])("496 R2 rejected late %s observations report controller expiry", async name => {
  let now = 0;
  const failure = await winrmRuntime.pollWindows(async () => { now = 100; throw new Error("synthetic late refusal"); }, 100, name, undefined,
    { now: () => now, sleep: async ms => { now += ms; } }).catch(error => error);
  expect(failure).toBeInstanceOf(QualificationFailure);
  expect(failure.evidence).toMatchObject({ reason: "deadline_exceeded", observations: { controllerDeadline: true, timeoutMs: 100, waitedMs: 100 } });
});
test("496 R2 a rejected in-budget observation preserves its original failure", async () => {
  const failure = new Error("synthetic in-budget refusal");
  await expect(winrmRuntime.pollWindows(async () => { throw failure; }, 100, "synthetic predicate", undefined,
    { now: () => 0, sleep: async () => {} })).rejects.toBe(failure);
});
test("496 R2 fractional monotonic expiry preserves valid integer observations", () => {
  let failure: unknown;
  try { windowsRemaining(0.25, 10.75, 11.125); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(QualificationFailure);
  expect((failure as QualificationFailure).evidence).toMatchObject({
    reason: "deadline_exceeded", elapsedMs: 10.875, observations: { controllerDeadline: true, timeoutMs: 10, waitedMs: 10 },
  });
});
test("496 R2 creation-cap refusals use the current execution allocator without consuming allowed capacity", () => {
  let next = 200;
  const execution = { signal: new AbortController().signal, deadline: performance.now() + 60_000, nextFailureId: () => ++next };
  for (const [index, count] of [-1, 4, 5, Number.NaN, 1.5].entries()) {
    let failure: unknown;
    try { winrmRuntime.windowsCreationAllowance(count, 4, execution); } catch (error) { failure = error; }
    expect(failure).toBeInstanceOf(QualificationFailure);
    expect((failure as QualificationFailure).evidence).toMatchObject({ id: 201 + index, class: "harness", reason: "helper_failed", step: "preflight" });
  }
  expect(winrmRuntime.windowsCreationAllowance(3, 4, execution)).toBe(1);
  expect(next).toBe(205);
});
test("496 R2 cancellation during an upload claim cannot start its stream", async () => {
  const controller = new AbortController(), calls: string[] = [];
  await expect(winrmRuntime.windowsUploadOnce({
    allowFresh: true, state: async () => undefined, verify: async () => false,
    checkpoint: async state => { calls.push(state); controller.abort(); },
    upload: async () => { calls.push("stream"); },
  }, { signal: controller.signal, deadline: performance.now() + 60_000, nextFailureId: () => 1 })).rejects.toThrow("deadline_exceeded");
  expect(calls).toEqual(["started"]);
});
test("496 R2 upload reconciliation cannot remove a partial file after cancellation during inspection", async () => {
  const controller = new AbortController(), calls: string[] = [];
  const execution = { signal: controller.signal, deadline: performance.now() + 60_000, nextFailureId: () => 1 };
  await expect(reconcileWindowsUpload({
    stream: async () => windowsWinrmResult(transportResult(), false, execution, true),
    inspect: async () => { controller.abort(); return { exists: true, matches: false, writerEnded: true }; },
    remove: async () => { calls.push("remove"); },
  }, execution)).rejects.toThrow("deadline_exceeded");
  expect(calls).toEqual([]);
});
test.each(["live", "stale"] as const)("496 R2 cancellation between %s launch observations refuses the next POST", async kind => {
  const controller = new AbortController();
  const execution = { signal: controller.signal, deadline: performance.now() + 60_000, nextFailureId: () => 1 };
  let posts = 0;
  const fetcher = async () => {
    posts += 1; controller.abort();
    return new Response(JSON.stringify(kind === "live" ? { capability: "synthetic-never-real", mode: "view", generation: 1 } : { code: "generation_mismatch" }),
      { status: kind === "live" ? 200 : 409, headers: { "cache-control": "no-store" } });
  };
  await expect((kind === "live" ? winrmRuntime.verifyWindowsLaunchContracts : winrmRuntime.verifyWindowsStaleLaunch)(
    "https://synthetic.invalid", { instanceId: "synthetic-only", generation: 1 }, fetcher, execution)).rejects.toThrow("deadline_exceeded");
  expect(posts).toBe(1);
});
test.each(["live", "stale"] as const)("501 R1a %s launch rechecks resource lifetime before every POST", async kind => {
  for (const expireAfter of [0, 1]) {
    let posts = 0, guards = 0;
    const failure = windowsFailure("deadline_exceeded", "command", "not_started", { controllerDeadline: true });
    const fetcher = async (_url: string, options: RequestInit) => {
      posts += 1;
      const { mode, generation } = JSON.parse(String(options.body));
      return Response.json(kind === "live" ? { mode, generation, capability: "synthetic-never-real" } : { code: "generation_mismatch" },
        { status: kind === "live" ? 200 : 409, headers: { "cache-control": "no-store" } });
    };
    await expect((kind === "live" ? winrmRuntime.verifyWindowsLaunchContracts : winrmRuntime.verifyWindowsStaleLaunch)(
      "https://synthetic.invalid", { instanceId: "synthetic-only", generation: 1 }, fetcher, undefined,
      () => { guards += 1; if (posts >= expireAfter) throw failure; })).rejects.toBe(failure);
    expect(posts).toBe(expireAfter);
    expect(guards).toBe(expireAfter + 1);
  }
});
test("501 R1b Pixel dispatch reserves the two-hour lifetime before smoke effects", async () => {
  const budgets: (number | undefined)[] = [];
  const context: WindowsContext = {
    epoch: "11111111-1111-4111-8111-111111111111",
    identity: {} as WindowsContext["identity"],
    assertEffect: maximumAge => { budgets.push(maximumAge); },
    beforeEffect: async () => {},
    mutation: async (_key, action) => action(),
  };
  winrmRuntime.assertWindowsPixelDispatch(context);
  expect(budgets).toEqual([2 * 60 * 60_000]);
  let dispatched = false;
  const failure = windowsFailure("deadline_exceeded", "command", "not_started", { controllerDeadline: true });
  await expect((async () => {
    winrmRuntime.assertWindowsPixelDispatch({ ...context, assertEffect: () => { throw failure; } });
    dispatched = true;
  })()).rejects.toBe(failure);
  expect(dispatched).toBe(false);
});
test.each(["GET", "POST"])("501 R2 late provider %s response cannot prove absence", async method => {
  const execution = { signal: new AbortController().signal, deadline: performance.now() + 60_000, nextFailureId: () => 501 };
  let sends = 0;
  const mock = spyOn(globalThis, "fetch").mockImplementation(Object.assign(async () => {
    sends += 1;
    execution.deadline = 0;
    return new Response(null, { status: 404 });
  }, { preconnect: globalThis.fetch.preconnect }));
  try {
    const error = await winrmRuntime.request("https://synthetic.invalid", {}, method, undefined, execution).catch(error => error);
    expect(error).toBeInstanceOf(QualificationFailure);
    if (!(error instanceof QualificationFailure)) throw new Error("expected typed expired provider response");
    expect(error.evidence).toMatchObject({
      id: 501, reason: "deadline_exceeded", operation: method === "GET" ? "read_only" : "unknown",
      observations: { controllerDeadline: true },
    });
    expect(sends).toBe(1);
  } finally { mock.mockRestore(); }
});
test.each(["missing", "foreign-id", "foreign-label", "protected", "matching"] as const)(
  "501 R6 attached firewall %s is revalidated before instance effects", async kind => {
    const id = "synthetic-firewall", label = "omp-winqual-11111111-1111-4111-8111-111111111111";
    const execution = { signal: new AbortController().signal, deadline: performance.now() + 60_000, nextFailureId: () => 501 };
    let posts = 0, reads = 0;
    const dispatch = async () => {
      await winrmRuntime.windowsAttachedFirewallGuard(async () => {
        reads += 1;
        return kind === "missing" ? undefined : {
          id: kind === "foreign-id" ? "synthetic-foreign" : id,
          description: kind === "foreign-label" ? "synthetic-foreign-label" : label,
        };
      }, id, label, kind === "protected" ? { OMP_QUAL_PROTECTED_FIREWALLS: id } : {}, execution);
      assertWindowsAllocation(execution, Date.now() + 60_000);
      posts += 1;
    };
    if (kind === "matching") await dispatch();
    else {
      const error = await dispatch().catch(error => error);
      expect(error).toBeInstanceOf(QualificationFailure);
      expect(error.evidence).toMatchObject({ id: 501, reason: "ownership_changed", operation: "not_started" });
    }
    expect(reads).toBe(1);
    expect(posts).toBe(kind === "matching" ? 1 : 0);
  });
test("496 R2 RDP cancellation during stdin owns teardown before any further work", async () => {
  const controller = new AbortController(), calls: string[] = [];
  let settle!: (code: number) => void;
  const child = {
    stdin: { write: () => { calls.push("write"); controller.abort(); }, end: () => { calls.push("end"); } },
    exitCode: null as number | null,
    kill: () => { calls.push("kill"); child.exitCode = 143; settle(143); },
    exited: new Promise<number>(resolve => { settle = resolve; }).then(code => { calls.push("exit"); return code; }),
  };
  await expect(winrmRuntime.settleWindowsRdp(child, "synthetic-only", async () => { calls.push("observe"); },
    { signal: controller.signal, deadline: performance.now() + 60_000, nextFailureId: () => 1 })).rejects.toThrow("deadline_exceeded");
  expect(calls).toEqual(["write", "kill", "exit"]);
});
test.each(["stdin", "read", "sleep"] as const)("headless RDP exit during %s fails immediately without changing live-client deadlines", async stage => {
  for (const status of [0, 255]) {
    let resolveExit!: (code: number) => void, now = 0, reads = 0;
    const sleeps: number[] = [];
    const child = {
      stdin: { write: () => {}, end: () => { if (stage === "stdin") exit(); } },
      exitCode: null as number | null,
      exited: new Promise<number>(resolve => { resolveExit = resolve; }),
      kill: () => { child.exitCode = 143; resolveExit(143); },
    };
    const exit = () => { child.exitCode = status; resolveExit(status); };
    const failure = await winrmRuntime.settleWindowsRdp(child, "synthetic-stdin-only", async signal => {
      await winrmRuntime.pollWindows(async () => {
        reads += 1;
        if (stage === "read") { exit(); await Promise.resolve(); }
        return false;
      }, 120_000, "certificate-pinned interactive RDP", undefined, {
        now: () => now,
        sleep: async (ms, signal) => {
          if (stage === "sleep") { exit(); await Promise.resolve(); if (signal?.aborted) return; }
          sleeps.push(ms); now += ms;
        },
      }, signal);
    }).catch(error => error);
    expect(failure.message).toBe(`RDP client exited before interactive logon (status ${status})`);
    expect(normalizeQualificationFailures(failure)).toMatchObject([{
      lane: "windows", reason: "helper_failed", class: "harness", operation: "confirmed", observations: { exitCode: status },
    }]);
    expect(failure.cause).toBeUndefined();
    expect(reads).toBe(stage === "stdin" ? 0 : 1);
    expect(sleeps).toEqual([]); expect(now).toBe(0);
  }
  // A live client still owns the existing poll deadline and termination, not an early-exit failure.
  let now = 0, resolveExit!: (code: number) => void;
  const signals: string[] = [];
  const live = { stdin: { write: () => {}, end: () => {} }, exitCode: null as number | null,
    exited: new Promise<number>(resolve => { resolveExit = resolve; }),
    kill: (signal: string) => { signals.push(signal); live.exitCode = 143; resolveExit(143); } };
  const failure = await winrmRuntime.settleWindowsRdp(live, "synthetic-stdin-only", () => winrmRuntime.pollWindows(
    async () => false, 120_000, "certificate-pinned interactive RDP", undefined,
    { now: () => now, sleep: async ms => { now += ms; } })).catch(error => error);
  expect(failure.message).toBe("certificate-pinned interactive RDP timed out");
  expect(failure.evidence).toMatchObject({ reason: "deadline_exceeded", class: "harness", operation: "read_only",
    observations: { controllerDeadline: true, timeoutMs: 120_000, waitedMs: 120_000 } });
  expect(signals).toEqual(["SIGTERM"]);
});
test("headless RDP exit cannot be hidden by a late successful observation or controller expiry", async () => {
  let resolveExit!: (code: number) => void;
  const child = { stdin: { write: () => {}, end: () => {} }, exitCode: null as number | null,
    exited: new Promise<number>(resolve => { resolveExit = resolve; }),
    kill: () => { child.exitCode = 143; resolveExit(143); } };
  const execution = { signal: new AbortController().signal, deadline: performance.now() + 60_000, nextFailureId: () => 1820 };
  const failure = await winrmRuntime.settleWindowsRdp(child, "synthetic-stdin-only", async () => {
    child.exitCode = 255; resolveExit(255); await Promise.resolve();
  }, execution).catch(error => error);
  expect(failure).toBeInstanceOf(QualificationFailure);
  expect(failure.evidence).toMatchObject({ id: 1820, reason: "helper_failed", operation: "confirmed" });
  const live = { stdin: { write: () => {}, end: () => {} }, exitCode: null as number | null,
    exited: new Promise<number>(resolve => { resolveExit = resolve; }),
    kill: () => { live.exitCode = 143; resolveExit(143); } };
  await expect(winrmRuntime.settleWindowsRdp(live, "synthetic-stdin-only", async () => {
    execution.deadline = 0;
  }, execution)).rejects.toThrow("deadline_exceeded");
});
test.each(["abort", "allocation"] as const)("496 R2 firewall rule refetch %s cannot authorize another POST", async kind => {
  const controller = new AbortController();
  const execution = { signal: controller.signal, deadline: performance.now() + 60_000, nextFailureId: () => 1 };
  let now = 0, reads = 0; const ports: string[] = [];
  expect(typeof winrmRuntime.configureWindowsFirewallRules).toBe("function");
  await expect(winrmRuntime.configureWindowsFirewallRules({
    id: "synthetic-firewall", label: "omp-winqual-11111111-1111-4111-8111-111111111111", environment: {}, execution, allocationDeadline: 100, now: () => now,
    read: async () => {
      if (++reads === 2) { if (kind === "abort") controller.abort(); else now = 100; }
      return { id: "synthetic-firewall", description: "omp-winqual-11111111-1111-4111-8111-111111111111" };
    },
    post: async port => { ports.push(port); },
  })).rejects.toThrow("deadline_exceeded");
  expect(ports).toEqual(["3389"]);
});
test("reconnect accounts for command time in its 90-second budget", async () => {
  let now = 0; const budgets: number[] = []; const sleeps: number[] = [];
  const clock = { now: () => now, sleep: async (ms: number) => { sleeps.push(ms); now += ms; } };
  await expect(reconnectWindowsTransport(async budget => {
    budgets.push(budget); now += Math.min(60_000, budget);
    return windowsWinrmResult(transportResult(), true);
  }, clock)).rejects.toBeInstanceOf(QualificationFailure);
  expect(budgets).toEqual([90_000, 28_000]);
  expect(sleeps).toEqual([2_000]);
  expect(now).toBe(90_000);
});
test("a reboot that outlasts the 90-second budget gets capped probes and 30-second retries in its own window", async () => {
  // 2026-12-18: after the reboot, the guest going down held the first probe for the whole budget.
  const reboot = async (bounds?: WindowsReconnectBounds, answersAt = 240_000) => {
    let now = 0; const budgets: number[] = [], sleeps: number[] = [];
    const clock = { now: () => now, sleep: async (ms: number) => { sleeps.push(ms); now += ms; } };
    const result = await reconnectWindowsTransport(async budget => {
      budgets.push(budget);
      if (budgets.length === 1) { now += budget; return windowsWinrmResult(transportResult("read_timeout"), true); }
      now += 1_000;
      if (now < answersAt) return windowsWinrmResult(transportResult("connection_reset"), true);
      return { answeredAt: now };
    }, clock, undefined, bounds).catch((error: unknown) => error);
    return { result, budgets, sleeps, now };
  };
  const transient = await reboot();
  expect(transient.result).toBeInstanceOf(QualificationFailure);
  expect((transient.result as QualificationFailure).evidence.reason).toBe("deadline_exceeded");
  expect(transient.budgets).toEqual([90_000]);
  const rebooted = await reboot(WINDOWS_REBOOT_RECONNECT);
  expect(rebooted.result).toEqual({ answeredAt: 247_000 });
  expect(rebooted.budgets[0]).toBe(120_000);
  expect(rebooted.sleeps).toEqual([2_000, 4_000, 8_000, 16_000, 30_000, 30_000, 30_000]);
  const silent = await reboot(WINDOWS_REBOOT_RECONNECT, Infinity);
  expect(silent.result).toBeInstanceOf(QualificationFailure);
  expect(silent.now).toBeLessThanOrEqual(15 * 60_000);
  expect(silent.budgets.every(budget => budget <= 120_000)).toBe(true);
});
test("493 R2 reconnect refuses success exactly at its deadline", async () => {
  let now = 0;
  await expect(reconnectWindowsTransport(async () => { now = 90_000; return {}; },
    { now: () => now, sleep: async ms => { now += ms; } })).rejects.toThrow("deadline_exceeded");
});
test.each(["provider Windows allocation", "certificate-pinned interactive RDP"])("493 R2 %s polling refuses late success", async name => {
  let now = 0;
  expect(typeof winrmRuntime.pollWindows).toBe("function");
  await expect(winrmRuntime.pollWindows(async () => { now = 100; return true; }, 100, name, undefined,
    { now: () => now, sleep: async ms => { now += ms; } })).rejects.toThrow("timed out");
});
test.each(["write", "end"] as const)("493 R2 FreeRDP %s failure still kills and awaits its child", async operation => {
  const calls: string[] = []; let settle!: (code: number) => void;
  const child = {
    stdin: { write: (_input: string) => { calls.push("write"); if (operation === "write") throw new Error("synthetic input failure"); },
      end: () => { calls.push("end"); if (operation === "end") throw new Error("synthetic input failure"); } },
    exitCode: null as number | null,
    kill: () => { calls.push("kill"); child.exitCode = 143; settle(143); },
    exited: new Promise<number>(resolve => { settle = resolve; }).then(code => { calls.push("exit"); return code; }),
  };
  expect(typeof winrmRuntime.settleWindowsRdp).toBe("function");
  await expect(winrmRuntime.settleWindowsRdp(child, "synthetic-only", async () => { calls.push("observe"); })).rejects.toThrow("synthetic input failure");
  expect(calls).toContain("kill"); expect(calls).toContain("exit"); expect(calls).not.toContain("observe");
});
test("493 R2 admitted transport requires durable stability observations, not a boolean marker", () => {
  expect(typeof winrmRuntime.windowsTransportStability).toBe("function");
  expect(winrmRuntime.windowsTransportStability(undefined)).toBeUndefined();
  expect(winrmRuntime.windowsTransportStability({ transportAdmitted: true })).toBeUndefined();
  expect(winrmRuntime.windowsTransportStability({ transportStabilitySamples: 3, transportStabilityDurationMs: 60_000 }))
    .toEqual({ transportStabilitySamples: 3, transportStabilityDurationMs: 60_000 });
  expect(winrmRuntime.windowsTransportStability({ transportStabilitySamples: 2, transportStabilityDurationMs: 60_000 })).toBeUndefined();
});
test("493 R2 allocation guard checks both clocks at the creation boundary", () => {
  const controller = new AbortController();
  const execution = { signal: controller.signal, deadline: performance.now() + 60_000, nextFailureId: () => 1 };
  expect(() => assertWindowsAllocation(execution, 100, 99)).not.toThrow();
  expect(() => assertWindowsAllocation(execution, 100, 100)).toThrow("deadline_exceeded");
  controller.abort();
  expect(() => assertWindowsAllocation(execution, 100, 99)).toThrow("deadline_exceeded");
  expect(() => assertWindowsAllocation(undefined, undefined, 99)).toThrow("helper_failed");
});
test("493 R2 firewall-only vault is not guest access", () => {
  expect(winrmRuntime.windowsGuestAccessAvailable({ firewall: "synthetic-firewall" })).toBe(false);
  expect(winrmRuntime.windowsGuestAccessAvailable({ instance: "synthetic-owned" })).toBe(false);
  expect(winrmRuntime.windowsGuestAccessAvailable({ instance: "synthetic-owned", password: "synthetic-only" })).toBe(true);
});
test("496 R1 delayed reconnect backoff cannot start an expired probe", async () => {
  let now = 0, attempts = 0;
  await expect(reconnectWindowsTransport(async () => { attempts += 1; return windowsWinrmResult(transportResult(), true); },
    { now: () => now, sleep: async () => { now = 90_001; } })).rejects.toThrow("deadline_exceeded");
  expect(attempts).toBe(1);
});
test.each(["allocation", "stability-probe", "stability-sleep"])("496 R1 %s expiry has typed controller origin, never last transient", async origin => {
  let now = 0;
  const clock = { now: () => now, sleep: async () => { now = 100; } };
  const operation = origin === "allocation"
    ? winrmRuntime.pollWindows(async () => { now = 100; return false; }, 100, "provider Windows allocation", undefined, clock)
    : winrmRuntime.waitForStableWindowsTransport(async () => {
      if (origin === "stability-probe") now = 100;
      return windowsWinrmResult(transportResult(), true);
    }, clock, 100);
  const failure = await operation.catch(error => error);
  expect(failure.evidence).toMatchObject({ class: "harness", reason: "deadline_exceeded",
    observations: { controllerDeadline: true, readOnlyProbe: true, timeoutMs: 100 } });
});
test("496 R1 expired creation authority cannot consume the private creation counter", async () => {
  const root = await mkdtemp(join(tmpdir(), "windows-counter-"));
  const path = join(root, "counter.json");
  try {
    await writeFile(path, "2", { mode: 0o600 });
    expect(typeof winrmRuntime.windowsCreationClaim).toBe("function");
    await expect(winrmRuntime.windowsCreationClaim(path, 2, undefined, Date.now() - 1)).rejects.toThrow("deadline_exceeded");
    expect(await readFile(path, "utf8")).toBe("2");
  } finally { await rm(root, { recursive: true, force: true }); }
});
test("reconnect uses exactly the four backoffs and refuses late success or untyped errors", async () => {
  let now = 0; const sleeps: number[] = [];
  const clock = { now: () => now, sleep: async (ms: number) => { sleeps.push(ms); now += ms; } };
  let attempts = 0;
  await expect(reconnectWindowsTransport(async () => { attempts += 1; return windowsWinrmResult(transportResult(), true); }, clock)).rejects.toBeInstanceOf(QualificationFailure);
  expect(attempts).toBe(5); expect(sleeps).toEqual([2_000, 4_000, 8_000, 16_000]);
  await expect(reconnectWindowsTransport(async () => { now += 90_001; return {}; }, clock)).rejects.toThrow("deadline_exceeded");
  attempts = 0;
  await expect(reconnectWindowsTransport(async () => { attempts += 1; throw new Error("ConnectTimeout HTTP 503"); }, clock)).rejects.toThrow("ConnectTimeout");
  expect(attempts).toBe(1);
});
test("interrupted upload reconciles matching bytes without replay; a locked writer blocks removal", async () => {
  const events: string[] = [];
  const run = (matches: boolean, writerEnded: boolean) => reconcileWindowsUpload({
    stream: async () => { events.push("stream"); return windowsWinrmResult(transportResult("connection_reset"), false, undefined, true); },
    inspect: async () => { events.push("inspect"); return { exists: true, matches, writerEnded }; },
    remove: async () => { events.push("remove"); },
  });
  await run(true, true); expect(events).toEqual(["stream", "inspect"]);
  events.length = 0;
  await expect(run(false, false)).rejects.toBeInstanceOf(QualificationFailure);
  expect(events).toEqual(["stream", "inspect"]);
  events.length = 0;
  await expect(run(false, true)).rejects.toBeInstanceOf(QualificationFailure);
  expect(events).toEqual(["stream", "inspect", "remove"]);
});
test("an encoding/helper failure cannot be disguised as successful upload reconciliation", async () => {
  let reads = 0;
  const failure = windowsFailure("helper_failed", "upload", "unknown");
  await expect(reconcileWindowsUpload({
    stream: async () => { throw failure; },
    inspect: async () => { reads += 1; return { exists: true, matches: true, writerEnded: true }; },
    remove: async () => {},
  })).rejects.toBe(failure);
  expect(reads).toBe(0);
});
test("R1 unowned upload termination stays terminal even when inspection could find matching bytes", async () => {
  let inspected = false;
  const failure = classifyWindowsCommandFailure(new winrmRuntime.WindowsCommandFailure(143, null, 0, 10, 100), false, false);
  await expect(reconcileWindowsUpload({
    stream: async () => { throw failure; },
    inspect: async () => { inspected = true; return { exists: true, matches: true, writerEnded: true }; },
    remove: async () => {},
  })).rejects.toBe(failure);
  expect(inspected).toBe(false);
});
test("R1 a started upload is single-shot across development re-entry", async () => {
  expect(typeof winrmRuntime.windowsUploadOnce).toBe("function");
  let state: "started" | "complete" | undefined; let streams = 0;
  const operations = {
    allowFresh: true,
    state: async () => state,
    checkpoint: async (next: "started" | "complete") => { state = next; },
    upload: async () => { streams += 1; throw windowsFailure("mutation_unconfirmed", "upload", "unknown"); },
    verify: async () => true,
  };
  await expect(winrmRuntime.windowsUploadOnce(operations)).rejects.toBeInstanceOf(QualificationFailure);
  await expect(winrmRuntime.windowsUploadOnce(operations)).rejects.toBeInstanceOf(QualificationFailure);
  expect(streams).toBe(1);
});
test.each(["cancel", "expire"] as const)("R1 reconnect rejects %s after a successful probe", async kind => {
  const controller = new AbortController();
  const execution = { signal: controller.signal, deadline: performance.now() + 5_000, nextFailureId: () => 1 };
  await expect(reconnectWindowsTransport(async () => {
    if (kind === "cancel") controller.abort(); else execution.deadline = performance.now() - 1;
    return { ready: true };
  }, { now: () => 0, sleep: async () => {} }, execution)).rejects.toThrow("deadline_exceeded");
});
test("R1 cancelled transient probe cannot start backoff and long backoff observes cancellation promptly", async () => {
  const controller = new AbortController(); let slept = 0;
  const execution = { signal: controller.signal, deadline: performance.now() + 5_000, nextFailureId: () => 1 };
  await expect(reconnectWindowsTransport(async () => {
    controller.abort(); return windowsWinrmResult(transportResult(), true);
  }, { now: () => 0, sleep: async ms => { slept += ms; } }, execution)).rejects.toThrow("deadline_exceeded");
  expect(slept).toBe(0);
});
test("R1 cancellation during backoff settles the owned sleep before refusing another probe", async () => {
  const controller = new AbortController(); let sleeps = 0; let probes = 0;
  await expect(reconnectWindowsTransport(async () => { probes += 1; return windowsWinrmResult(transportResult(), true); },
    { now: () => 0, sleep: async ms => { expect(ms).toBeLessThanOrEqual(100); sleeps += 1; controller.abort(); } },
    { signal: controller.signal, deadline: performance.now() + 5_000, nextFailureId: () => 1 })).rejects.toThrow("deadline_exceeded");
  expect(sleeps).toBe(1); expect(probes).toBe(1);
});
test("R1 cancellation after process exit but before checkpoint settlement cannot return success", async () => {
  const controller = new AbortController();
  await expect(command([process.execPath, "-e", "process.stdout.write('ok')"], {
    execution: { signal: controller.signal, deadline: performance.now() + HANG_DEADLINE_MS, nextFailureId: () => 1 },
    transportProbe: async probe => { if (probe.exitedAt !== null) controller.abort(); },
  })).rejects.toThrow("deadline_exceeded");
});
test("R1 typed helper conversion retains bounded redacted diagnostics only in its in-memory cause", () => {
  let failure: unknown;
  try { windowsWinrmResult({ ...transportResult(), diagnostic: "LookupError",
    failure: { ...transportResult().failure, kind: "helper", condition: "helper_failure" },
    exception: { type: "LookupError", message: "unknown encoding: synthetic-codec; [REDACTED]", uploadStep: null,
      frames: [{ file: "protocol.py", line: 197, function: "open_shell" }] },
  }, true); } catch (error) { failure = error; }
  expect(failure).toBeInstanceOf(QualificationFailure);
  expect((failure as Error).cause).toBeInstanceOf(Error);
  expect(((failure as Error).cause as Error).message).toContain("synthetic-codec");
  expect(JSON.stringify(failure)).not.toContain("synthetic-codec");
});
test("565 a malformed helper frame keeps the exception class in the private chain", () => {
  // Shape observed on the v0.9.1-prealpha.2 admission probe: the request's "transport" action
  // redacted winrm's transport.py frames, and the controller dropped the whole diagnostic.
  let failure: unknown;
  try { windowsWinrmResult({ ...transportResult(), diagnostic: "ConnectionError",
    failure: { ...transportResult().failure, kind: "helper", condition: "helper_failure" },
    exception: { type: "ConnectionError", message: "synthetic refusal", uploadStep: null,
      frames: [{ file: "protocol.py", line: 193, function: "open_shell" }, { file: "[REDACTED].py", line: 323, function: "send_message" }] },
  }, true); } catch (error) { failure = error; }
  expect(normalizeQualificationFailures(failure)).toMatchObject([{ reason: "helper_failed", operation: "read_only" }]);
  const messages = privateQualificationFailureDiagnostic(failure).map(entry => entry.message);
  expect(messages).toContain('ConnectionError; {"type":"ConnectionError"}');
  expect(messages.join("\n")).not.toContain("synthetic refusal");
});
test("R2 a resumed legacy staging phase cannot turn an absent upload claim into fresh authority", async () => {
  let writes = 0;
  await expect(winrmRuntime.windowsUploadOnce({
    allowFresh: false, state: async () => undefined, checkpoint: async () => { writes += 1; },
    upload: async () => { writes += 1; }, verify: async () => true,
  })).rejects.toThrow("mutation_unconfirmed");
  expect(writes).toBe(0);
});
test("R2 exit zero without a real command/shell transcript is refused", () => {
  expect(() => windowsWinrmResult({ exitCode: 0, stdout: '{"ready":true}', failure: null,
    teardown: { commandAttempted: false, commandStopped: false, shellAttempted: false, shellClosed: false },
  }, true)).toThrow("helper_failed");
  expect(windowsWinrmResult({ exitCode: 0, stdout: '{"ready":true}', failure: null,
    teardown: { commandAttempted: true, commandStopped: false, shellAttempted: true, shellClosed: false },
  }, true)).toEqual({ ready: true });
});
test("R2 completed upload claims may verify on resume without fresh upload authority", async () => {
  let streamed = false;
  await winrmRuntime.windowsUploadOnce({
    allowFresh: false, state: async () => "complete", checkpoint: async () => {},
    upload: async () => { streamed = true; }, verify: async () => true,
  });
  expect(streamed).toBe(false);
});
test("R2 live launch predicate violations are product failures, but transport exceptions are harness", async () => {
  expect(typeof winrmRuntime.verifyWindowsLaunchContracts).toBe("function");
  const session = { instanceId: "synthetic-session", generation: 1 };
  const failure = await winrmRuntime.verifyWindowsLaunchContracts("https://synthetic.invalid", session,
    async () => new Response('{"mode":"wrong","generation":1,"capability":"synthetic-never-real"}', { status: 200, headers: { "cache-control": "no-store" } })).catch(error => error);
  expect(failure.evidence).toMatchObject({ class: "product", reason: "assertion_failed" });
  const transport = await winrmRuntime.verifyWindowsLaunchContracts("https://synthetic.invalid", session,
    async () => { throw new Error("synthetic transport error"); }).catch(error => error);
  expect(transport.evidence.class).toBe("harness");
});
test("R2 live View and Control preserve the shared launch contract and scrub capability values", async () => {
  const modes: string[] = [];
  await winrmRuntime.verifyWindowsLaunchContracts("https://synthetic.invalid", { instanceId: "synthetic-session", generation: 2 },
    async (_url, options) => {
      const { mode, generation } = JSON.parse(String(options.body));
      modes.push(mode);
      return new Response(JSON.stringify({ mode, generation, capability: "synthetic-never-real" }), { status: 200, headers: { "cache-control": "no-store" } });
    });
  expect(modes).toEqual(["view", "control"]);
});

test("WinRM failures preserve legacy classification and actionable sanitized helper evidence", () => {
  const diagnostic = windowsWinrmDiagnostic({
    diagnostic: "LookupError",
    exception: {
      type: "LookupError", message: "unknown encoding: synthetic-codec; [REDACTED]", uploadStep: "stream",
      frames: [{ file: "protocol.py", line: 197, function: "open_shell" }],
    },
  });
  expect(diagnostic).toContain("LookupError");
  expect(diagnostic).toContain("unknown encoding: synthetic-codec");
  expect(diagnostic).toContain('"file":"protocol.py"');
  expect(diagnostic).toContain('"uploadStep":"stream"');
  expect(windowsWinrmDiagnostic({ diagnostic: "ConnectionError HTTP 400" })).toBe("ConnectionError HTTP 400");
});

test("each upload failure names its exact sub-step without replaying the operation", async () => {
  for (const step of ["existence/hash", "remove", "stream"] as const) {
    let attempts = 0;
    await expect(windowsUploadStep(step, async observed => {
      expect(observed).toBe(step);
      attempts += 1;
      throw new Error("WinRM transport not yet ready: LookupError");
    })).rejects.toThrow("helper_failed");
    expect(attempts).toBe(1);
  }
});

// The WinRM adapter is Python, so its standard-library suite (fake transport, no pywinrm or network)
// runs from here to join every `bun test` instead of depending on someone running it by hand.
test("the WinRM adapter's standard-library suite passes", async () => {
  const interpreter = process.platform === "win32" ? "python" : "python3";
  const child = Bun.spawn([interpreter, join(import.meta.dir, "windows-winrm.test.py")], { stdout: "pipe", stderr: "pipe" });
  const [code, , stderr] = await Promise.all([child.exited, new Response(child.stdout).text(), new Response(child.stderr).text()]);
  expect({ code, summary: stderr.trim().split(/\r?\n/u).at(-1) }).toEqual({ code: 0, summary: "OK" });
});
