import { afterEach, describe, expect, test, vi, setDefaultTimeout } from "bun:test";
import { chmod, mkdir, mkdtemp, readFile, realpath, rename, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { TernCli, matchingTernBasename, parseTernInspection, parseTernJson, sessionBasenameMatches, validateTernRuntime } from "../src/tern-cli.ts";
import type { TernProfile } from "../src/config.ts";
import { validateCreationLedger } from "../src/tern-creation.ts";
import { HANG_DEADLINE_MS } from "./test-support.ts";

setDefaultTimeout(2 * HANG_DEADLINE_MS);

const roots: string[] = [];
afterEach(async () => { await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true }))); });
const bytes = (text: string): Uint8Array => new TextEncoder().encode(text);
const spawnTime = { monotonicMs: expect.any(Number), wallTimeMs: expect.any(Number) };
const inspect = (id = "317827580031", extra = ""): string => `{"sessions":[{"tabs":[{"blocks":[{"id":${id},"command":"SYNTHETIC_COMMAND_SECRET"}]}]}],"panes":[{"pane":${id},"omp_session_file":"/SYNTHETIC_PATH_SECRET/2026-10-24T00-00-00-000Z_session-one.jsonl"}]${extra}}`;
// Verbatim receipt observed from Tern 0.9.5 on the execution host.
const realReceipt = `{
  "session": 4,
  "tab": 515396075521,
  "block": 515396075522
}
`;
async function fake(mode = "success", receipt = realReceipt, inspection = inspect()) {
  const root = await mkdtemp(join(tmpdir(), "tern-boundary-")); roots.push(root);
  const executable = join(root, "tern");
  await writeFile(executable, `#!${process.execPath}\nimport * as fs from 'node:fs/promises';
await fs.writeFile(process.env.HOME + '/pid', String(process.pid));
await fs.writeFile(process.env.HOME + '/received', JSON.stringify({argv:process.argv.slice(2),env:process.env}));
const mode = process.env.MODE;
if(mode === 'timeout') {
  await fetch(process.env.READY_URL);
  await Bun.sleep(30000);
}
else if(mode === 'nonzero') process.exit(4);
else if(mode === 'overflow') process.stdout.write('x'.repeat(1100000));
else if(mode === 'malformed') console.log('{');
else if(mode === 'duplicate') console.log('{"block":1,"block":2}');
else if(mode === 'remote') console.log('{"block":72057594037927936}');
else if(process.argv[2] === 'inspect') console.log(${JSON.stringify(inspection)});
else process.stdout.write(${JSON.stringify(receipt)});\n`);
  await chmod(executable, 0o700);
  const profile: TernProfile = { id: "omp", label: "Synthetic profile", argv: [process.execPath, "$(SYNTHETIC_ARG_SECRET)", "literal;argument"],
    env: { HOME: root, PATH: dirname(process.execPath), MODE: mode } };
  return { root, executable, profile, copy: { id: "main", label: "Main", path: await realpath(root) } };
}

describe("lossless bounded Tern metadata", () => {
  test("parses sanitized Tern 0.9.12 selected-window metadata, ignoring clients and private fields", async () => {
    // Read-only `inspect --json --window ""` on 0.9.12 (e498b49); all values are synthetic.
    const fixture = new Uint8Array(await Bun.file(new URL("./fixtures/tern-inspect-0.9.12-window-first.json", import.meta.url)).arrayBuffer());
    const parsed = parseTernInspection(fixture);
    expect(parsed.blocks).toHaveLength(3);
    expect(parsed.panes).toHaveLength(3);
    expect(parseTernJson(fixture)).toMatchObject({ clients: [
      { window: "" }, { window: "" }, { window: "" },
    ] });
    for (const block of parsed.blocks) {
      expect(BigInt(block)).toBeGreaterThan(9007199254740991n);
      const file = matchingTernBasename(parsed, block)!;
      expect(file).toMatch(/^2026-11-06T00-00-00-000Z_synthetic-session-[1-3]\.jsonl$/u);
      expect(sessionBasenameMatches(file, file.slice(25, -6))).toBe(true);
    }
    expect(JSON.stringify(parsed)).not.toContain("/synthetic/");
    expect(JSON.stringify(parsed)).not.toContain("identity");
    expect(JSON.stringify(parsed)).not.toContain("clients");
  });
  test("parses sanitized Tern 0.9.33 terminal and file blocks with lossless basename matching", async () => {
    const fixture = new Uint8Array(await Bun.file(new URL("./fixtures/tern-inspect-0.9.33-mixed-blocks.json", import.meta.url)).arrayBuffer());
    const parsed = parseTernInspection(fixture);
    const fileBlock = "9007199254741027";
    expect(parsed.blocks).toHaveLength(9);
    expect(parsed.panes).toHaveLength(8);
    expect(parsed.blocks.filter(id => !parsed.panes.some(({ paneId }) => paneId === id))).toEqual([fileBlock]);
    for (const [id, token] of [
      ["9007199254740997", "synthetic-session-1"],
      ["9007199254741001", "synthetic-session-2"],
    ] as const) {
      const file = matchingTernBasename(parsed, id)!;
      expect(file).toBe(`2026-11-24T00-00-00-000Z_${token}.jsonl`);
      expect(sessionBasenameMatches(file, token)).toBe(true);
    }
    for (const id of [
      "9007199254741007", // exited: null
      "9007199254741011", // exited: 0
      "9007199254741015", // exited: 1, keep_open: true
      "9007199254741019", // exited: 1, keep_open: false
      "9007199254741023", // exited: null
      fileBlock,
      "9007199254741031", // exited: 127
    ]) {
      expect(parsed.blocks).toContain(id);
      expect(matchingTernBasename(parsed, id)).toBeUndefined();
    }
  });
  test.skipIf(process.platform === "win32")("adopts the local block from a sanitized Tern 0.9.33 receipt", async () => {
    const receipt = await Bun.file(new URL("./fixtures/tern-new-tab-0.9.33.json", import.meta.url)).text();
    const fixture = await fake("success", receipt);
    const cli = new TernCli(fixture.executable, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS });
    expect(await cli.createTab(fixture.copy, fixture.profile, new AbortController().signal))
      .toEqual({ kind: "started", blockId: "9007199254741105", spawnedAt: spawnTime });
  });
  test.each(["args", "title"] as const)("parses and discards a 9,000-byte inspection %s", field => {
    const value = "界".repeat(3_000); // 9,000 UTF-8 bytes.
    const withMetadata = (metadata: Record<string, string | string[]>) => bytes(JSON.stringify({
      sessions: [{ tabs: [{ blocks: [{ id: 1 }, { id: 2, ...metadata }] }] }],
      panes: [{ pane: 1, omp_session_file: "/synthetic/session-one.jsonl" }, { pane: 2, ...metadata }],
    }));
    const baseline = parseTernInspection(withMetadata({}));
    const parsed = parseTernInspection(withMetadata({ [field]: field === "args" ? [value] : value }));
    expect(parsed.blocks).toEqual(baseline.blocks);
    expect(parsed.panes).toEqual(baseline.panes);
    expect(JSON.stringify(parsed)).not.toContain(value);
  });
  test("parses an inspection tab with deeply nested splits", () => {
    const tree = '{"Split":{"children":[{"Leaf":1},'.repeat(14) + '{"Leaf":1}' + ']}}'.repeat(14);
    const text = `{"sessions":[{"tabs":[{"blocks":[{"id":1}],"splits":${tree}}]}],"panes":[{"pane":1}]}`;
    expect(parseTernInspection(bytes(text))).toMatchObject({ blocks: ["1"], panes: [{ paneId: "1" }] });
  });
  test("enforces inspection byte and depth bounds without overflowing the stack", () => {
    const maxBytes = 1024 * 1024;
    const document = (depth: number): string => {
      // The root is depth zero; the final string occupies the requested depth.
      const start = '{"sessions":[],"panes":[],"ignored":' + '{"nested":'.repeat(depth - 1) + '"';
      const end = '"' + "}".repeat(depth);
      return start + "x".repeat(maxBytes - start.length - end.length) + end;
    };
    const bounded = document(512);
    expect(parseTernInspection(bytes(bounded))).toMatchObject({ blocks: [], panes: [] });
    expect(() => parseTernInspection(bytes(bounded + " "))).toThrow("invalid Tern metadata");
    for (const depth of [513, 10_000]) {
      expect(() => parseTernInspection(bytes(document(depth)))).toThrow("invalid Tern metadata");
    }
  });
  test("bounds inspection work to 50,000 JSON values", () => {
    const prefix = '{"sessions":[],"panes":[],"ignored":[';
    const items = "null,".repeat(49_995) + "null"; // Array items plus the root and three arrays.
    expect(parseTernInspection(bytes(prefix + items + "]}"))).toMatchObject({ blocks: [], panes: [] });
    expect(() => parseTernInspection(bytes(prefix + items + ",null]}"))).toThrow("invalid Tern metadata");
  });
  test("still caps inspection omp_session_file paths at 4,096 bytes", () => {
    const withFile = (omp_session_file: string) => bytes(JSON.stringify({
      sessions: [{ tabs: [{ blocks: [{ id: 1 }] }] }],
      panes: [{ pane: 1, omp_session_file }],
    }));
    const suffix = "/session-two.jsonl";
    const path = "/" + "x".repeat(4096 - 1 - suffix.length) + suffix;
    expect(parseTernInspection(withFile(path)).panes[0]?.sessionBasename).toBe("session-two.jsonl");
    expect(() => parseTernInspection(withFile(path + "x"))).toThrow("invalid Tern metadata");
  });
  test("retains the creation ledger's 8,192-byte string and depth-32 bounds", () => {
    for (const metadata of [JSON.stringify("x".repeat(8193)), "[".repeat(32) + "null" + "]".repeat(32)]) {
      const ledger = `{"version":1,"operations":[],"metadata":${metadata}}`;
      expect(() => validateCreationLedger(ledger)).toThrow("invalid Tern metadata");
    }
  });
  test("preserves unsafe-number neighbors and projects only basenames, with exact one-to-one equality", () => {
    const parsed = parseTernInspection(bytes(inspect("9007199254740993")));
    expect(parsed.blocks).toEqual(["9007199254740993"]);
    expect(parsed.panes[0]!.paneId).toBe("9007199254740993");
    expect(matchingTernBasename(parsed, "9007199254740993")).toBe("2026-10-24T00-00-00-000Z_session-one.jsonl");
    expect(matchingTernBasename(parsed, "9007199254740992")).toBeUndefined();
    expect(matchingTernBasename({ ...parsed, blocks: [...parsed.blocks, ...parsed.blocks] }, parsed.blocks[0]!)).toBeUndefined();
    expect(matchingTernBasename({ ...parsed, panes: [...parsed.panes, ...parsed.panes] }, parsed.blocks[0]!)).toBeUndefined();
    expect(JSON.stringify(parsed)).not.toContain("SYNTHETIC_");
    const remote = parseTernInspection(bytes(inspect("72057594037927936")));
    expect(matchingTernBasename(remote, "72057594037927936")).toBeUndefined();
  });
  test("rejects malformed UTF-8, duplicate decoded keys, unsupported numbers, nesting and collection bounds", () => {
    for (const text of ['{"x":1,"\\u0078":2}', '{"x":01}', '{"x":NaN}', '{} trailing', '[1,]',
      '['.repeat(34) + '0' + ']'.repeat(34), JSON.stringify({ text: "x".repeat(8193) }),
      '[' + Array(50001).fill('0').join(',') + ']']) expect(() => parseTernJson(bytes(text))).toThrow();
    expect(() => parseTernJson(new Uint8Array([0xff]))).toThrow();
    for (const id of ["-1", "1.0", "1e3", "18446744073709551616"])
      expect(() => parseTernInspection(bytes(inspect(id)))).toThrow();
    for (const object of [
      { sessions: Array.from({ length: 65 }, () => ({ tabs: [] })), panes: [] },
      { sessions: [{ tabs: Array.from({ length: 257 }, () => ({ blocks: [] })) }], panes: [] },
      { sessions: [{ tabs: [{ blocks: Array.from({ length: 4097 }, () => ({ id: 1 })) }] }], panes: [] },
      { sessions: [], panes: Array.from({ length: 4097 }, () => ({ pane: 1 })) },
    ]) expect(() => parseTernInspection(bytes(JSON.stringify(object)))).toThrow();
    expect(() => parseTernInspection(bytes(inspect().replace('/SYNTHETIC_PATH_SECRET/', 'relative/')))).toThrow();
  });
  test("matches only maximal complete session-id tokens in a JSONL basename", () => {
    expect(sessionBasenameMatches("2026-10-24T00-00-00-000Z_session-one.jsonl", "session-one")).toBe(true);
    for (const id of ["session", "one", "session-on", "session-one-extra", "session_one", ""]) {
      expect(sessionBasenameMatches("2026-10-24T00-00-00-000Z_session-one.jsonl", id)).toBe(false);
    }
    expect(sessionBasenameMatches("session-one.txt", "session-one")).toBe(false);
  });
});

describe("created block exit metadata", () => {
  function inspection(blocks: string, createdBlockId?: string) {
    return parseTernInspection(bytes(`{"sessions":[{"tabs":[{"blocks":[${blocks}]}]}],"panes":[]}`), createdBlockId);
  }
  test.skipIf(process.platform === "win32")("the CLI reports exit only when asked about the created block", async () => {
    const fixture = await fake("success", realReceipt, '{"sessions":[{"tabs":[{"blocks":[{"id":42,"exited":0}]}]}],"panes":[]}');
    const cli = new TernCli(fixture.executable, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS });
    const signal = new AbortController().signal;
    expect(await cli.inspect(fixture.profile, signal)).toEqual({ blocks: ["42"], panes: [] });
    expect(await cli.inspect(fixture.profile, signal, "42")).toMatchObject({ commandExited: true });
  });
  test("projects only the exit fact of the single requested local block", () => {
    const id = "9007199254740993", block = `{"id":${id},"exited":-12345}`;
    expect(inspection(block)).not.toHaveProperty("commandExited");
    const selected = inspection(block, id);
    expect(selected.commandExited).toBe(true);
    expect(JSON.stringify(selected)).not.toContain("12345");
    expect(inspection(block, "9007199254740992").commandExited).toBe(false);
    const duplicate = `{"id":${id},"exited":null}`;
    for (const blocks of [`${block},${duplicate}`, `${duplicate},${block}`, `${block},${block}`]) {
      expect(inspection(blocks, id).commandExited).toBe(false);
    }
    expect(inspection('{"id":72057594037927936,"exited":0}', "72057594037927936").commandExited).toBe(false);
  });
  test("treats non-integer lexemes and unknown shapes as no exit, not an invalid inspection", () => {
    for (const exited of ["1.0", "1e0", "0.2", '"1"', "{}", "[]", "true", "null"]) {
      expect(inspection(`{"id":42,"exited":${exited}}`, "42").commandExited).toBe(false);
    }
    expect(inspection('{"id":42}', "42").commandExited).toBe(false);
  });
});

// The fake Tern executable is a shebang script, which Windows cannot execute directly; Tern session
// creation is exercised on POSIX hosts only (docs/OPERATIONS.md), so the subprocess boundary is too.
describe.skipIf(process.platform === "win32")("bounded Tern subprocess", () => {
  test("requires canonical directory working copies while preserving literal POSIX backslashes", async () => {
    const fixture = await fake(), root = fixture.copy.path;
    const copy = { ...fixture.copy, path: join(root, "work\\copy") };
    await mkdir(copy.path);
    const config = { executable: fixture.executable,
      projects: [{ id: "main", label: "Main", workingCopies: [copy] }], profiles: [fixture.profile] };
    expect(await validateTernRuntime(config)).toBe(true);
    const alias = join(root, "alias");
    await symlink(copy.path, alias);
    for (const path of [alias, `${alias}/..`, `${copy.path}/..`, `${copy.path}/`, fixture.executable]) {
      expect(await validateTernRuntime({ ...config,
        projects: [{ ...config.projects[0]!, workingCopies: [{ ...copy, path }] }] })).toBe(false);
    }
  });
  test("canonicalizes executable and profile symlink-parent paths and refuses trailing file slashes", async () => {
    const fixture = await fake(), root = fixture.copy.path, commands = join(root, "commands");
    await mkdir(join(commands, "nested"), { recursive: true });
    await rename(fixture.executable, join(commands, "tern"));
    const link = join(root, "link");
    await symlink(join(commands, "nested"), link);
    const path = `${link}/../tern`, executable = join(commands, "tern");
    const profile = { ...fixture.profile, argv: [path, ...fixture.profile.argv.slice(1)] };
    expect(await validateTernRuntime({ executable: path,
      projects: [{ id: "main", label: "Main", workingCopies: [fixture.copy] }], profiles: [profile] })).toBe(true);
    const cli = new TernCli(path, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS });
    expect(await cli.inspect(profile, new AbortController().signal)).toEqual(parseTernInspection(bytes(inspect())));
    expect(await cli.createTab(fixture.copy, profile, new AbortController().signal))
      .toEqual({ kind: "started", blockId: "515396075522", spawnedAt: spawnTime });
    const received = JSON.parse(await readFile(join(fixture.root, "received"), "utf8"));
    expect(received.argv[7]).toBe(executable);
    const invalid = `${path}/`, invalidProfile = { ...profile, argv: [invalid] };
    expect(await validateTernRuntime({ executable: invalid,
      projects: [{ id: "main", label: "Main", workingCopies: [fixture.copy] }], profiles: [invalidProfile] })).toBe(false);
    expect(await new TernCli(invalid, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS }).inspect(profile, new AbortController().signal)).toBeUndefined();
    expect(await cli.createTab(fixture.copy, invalidProfile, new AbortController().signal)).toEqual({ kind: "not_started" });
  });
  test("uses literal argv, keep-open, canonical executable and only the configured environment", async () => {
    const fixture = await fake();
    const cli = new TernCli(fixture.executable, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS });
    const before = { monotonicMs: performance.now(), wallTimeMs: Date.now() };
    const result = await cli.createTab(fixture.copy, fixture.profile, new AbortController().signal);
    expect(result).toEqual({ kind: "started", blockId: "515396075522", spawnedAt: spawnTime });
    if (result.kind !== "started") throw new Error("expected confirmed start");
    expect(result.spawnedAt.monotonicMs).toBeGreaterThanOrEqual(before.monotonicMs);
    expect(result.spawnedAt.monotonicMs).toBeLessThanOrEqual(performance.now());
    expect(result.spawnedAt.wallTimeMs).toBeGreaterThanOrEqual(before.wallTimeMs);
    expect(result.spawnedAt.wallTimeMs).toBeLessThanOrEqual(Date.now());
    const received = JSON.parse(await readFile(join(fixture.root, "received"), "utf8"));
    expect(received.argv).toEqual(["new", "tab", "--json", "--keep-open", "--cwd", fixture.copy.path, "--",
      await realpath(process.execPath), "$(SYNTHETIC_ARG_SECRET)", "literal;argument"]);
    expect(received.env.HOME).toBe(fixture.root);
    expect(received.env.MODE).toBe("success");
    expect(received.env.USER).toBeUndefined();
    expect(await cli.inspect(fixture.profile, new AbortController().signal)).toEqual(parseTernInspection(bytes(inspect())));
    expect(JSON.parse(await readFile(join(fixture.root, "received"), "utf8")).argv).toEqual(["inspect", "--json"]);
    expect(await cli.keepAwake(fixture.profile, "515396075522", new AbortController().signal)).toBe(true);
    expect(JSON.parse(await readFile(join(fixture.root, "received"), "utf8")).argv).toEqual(["keep-awake", "515396075522", "on"]);
    expect(await validateTernRuntime({ executable: fixture.executable,
      projects: [{ id: "main", label: "Main", workingCopies: [fixture.copy] }], profiles: [fixture.profile] })).toBe(true);
  });
  for (const window of ["", "2", "999"]) {
    test(`binds literal window slot ${JSON.stringify(window)} to both create and inspect argv`, async () => {
      const fixture = await fake();
      const cli = new TernCli(fixture.executable, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS }, window);
      expect(await cli.createTab(fixture.copy, fixture.profile, new AbortController().signal))
        .toEqual({ kind: "started", blockId: "515396075522", spawnedAt: spawnTime });
      expect(JSON.parse(await readFile(join(fixture.root, "received"), "utf8")).argv).toEqual([
        "new", "tab", "--window", window, "--json", "--keep-open", "--cwd", fixture.copy.path, "--",
        await realpath(process.execPath), "$(SYNTHETIC_ARG_SECRET)", "literal;argument",
      ]);
      expect(await cli.inspect(fixture.profile, new AbortController().signal)).toEqual(parseTernInspection(bytes(inspect())));
      expect(JSON.parse(await readFile(join(fixture.root, "received"), "utf8")).argv).toEqual(["inspect", "--json", "--window", window]);
      expect(await cli.keepAwake(fixture.profile, "515396075522", new AbortController().signal)).toBe(true);
      expect(JSON.parse(await readFile(join(fixture.root, "received"), "utf8")).argv)
        .toEqual(["keep-awake", "--window", window, "515396075522", "on"]);
    });
  }
  test("reports a refused keep-awake, as from a Tern without the command", async () => {
    const fixture = await fake("nonzero");
    const cli = new TernCli(fixture.executable, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS });
    expect(await cli.keepAwake(fixture.profile, "515396075522", new AbortController().signal)).toBe(false);
  });
  test("accepts the verbatim pretty-printed three-key Tern 0.9.5 receipt", async () => {
    const fixture = await fake();
    expect(await new TernCli(fixture.executable, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS }).createTab(fixture.copy, fixture.profile, new AbortController().signal))
      .toEqual({ kind: "started", blockId: "515396075522", spawnedAt: spawnTime });
  });
  test("discards bounded additive receipt metadata while preserving a lossless local block", async () => {
    for (const receipt of [
      '{"block":9007199254740993}',
      '{"session":18446744073709551615,"tab":9007199254740995,"block":9007199254740993,"extra":{"nested":["TERN_RECEIPT_PRIVATE_CANARY",1e30]}}',
    ]) {
      const fixture = await fake("success", receipt);
      const result = await new TernCli(fixture.executable, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS }).createTab(fixture.copy, fixture.profile, new AbortController().signal);
      expect(result).toEqual({ kind: "started", blockId: "9007199254740993", spawnedAt: spawnTime });
      expect(JSON.stringify(result)).not.toContain("TERN_RECEIPT_PRIVATE_CANARY");
    }
  });
  test("requires block and validates optional session/tab unsigned integer lexemes without weakening unknown outcomes", async () => {
    const invalid = ['{"session":4,"tab":515396075521}', '{"block":1,"extra":"x","extra":"y"}'];
    for (const key of ["session", "tab", "block"]) {
      for (const value of ['null', '"4"', '-1', '1.0', '1e3', '18446744073709551616']) {
        invalid.push(`{"${key}":${value}${key === "block" ? "" : ',"block":515396075522'}}`);
      }
    }
    for (const receipt of invalid) {
      const fixture = await fake("success", receipt);
      expect(await new TernCli(fixture.executable, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS }).createTab(fixture.copy, fixture.profile, new AbortController().signal))
        .toEqual({ kind: "unknown" });
    }
  });
  test("classifies malformed, oversized, duplicate, nonzero and remote results as uncertain, never retrying", async () => {
    for (const mode of ["malformed", "overflow", "duplicate", "nonzero", "remote"]) {
      const fixture = await fake(mode);
      const cli = new TernCli(fixture.executable, { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS });
      expect(await cli.createTab(fixture.copy, fixture.profile, new AbortController().signal)).toEqual({ kind: "unknown" });
      expect(await cli.inspect(fixture.profile, new AbortController().signal)).toBeUndefined();
    }
    const fixture = await fake();
    expect(await new TernCli(join(fixture.root, "absent"), { inspect: HANG_DEADLINE_MS, create: HANG_DEADLINE_MS }).createTab(fixture.copy, fixture.profile, new AbortController().signal))
      .toEqual({ kind: "not_started" });
  });
  test("timeout and cancellation kill and reap children and release the exclusive CLI slot", async () => {
    const fixture = await fake("timeout");
    // hang-deadline: behavior-under-test -- fake timers expire only after real child readiness.
    const cli = new TernCli(fixture.executable, { inspect: 100, create: 100 });
    // Drive only the parent's deadline, after the child's loopback readiness handshake.
    // File-watch notifications can be coalesced; neither they nor a short wall delay prove readiness.
    vi.useFakeTimers();
    try {
      for (const interrupt of ["timeout", "cancellation"]) {
        const ready = Promise.withResolvers<void>();
        const server = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: () => {
          ready.resolve();
          return new Response(null);
        } });
        const controller = new AbortController();
        const profile = { ...fixture.profile, env: { ...fixture.profile.env, READY_URL: server.url.href } };
        const pending = cli.createTab(fixture.copy, profile, controller.signal);
        try {
          await ready.promise;
          const pid = Number(await readFile(join(fixture.root, "pid"), "utf8"));
          expect(await cli.inspect(fixture.profile, new AbortController().signal)).toBeUndefined();
          if (interrupt === "timeout") {
            vi.advanceTimersByTime(99);
            expect(() => process.kill(pid, 0)).not.toThrow();
            vi.advanceTimersByTime(1);
          } else controller.abort();
          expect(await pending).toEqual({ kind: "unknown" });
          expect(() => process.kill(pid, 0)).toThrow();
        } finally {
          controller.abort();
          await pending;
          await server.stop(true);
        }
      }
      expect(await cli.createTab(fixture.copy, { ...fixture.profile, env: { ...fixture.profile.env, MODE: "success" } }, new AbortController().signal))
        .toEqual({ kind: "started", blockId: "515396075522", spawnedAt: spawnTime });
    } finally {
      vi.useRealTimers();
    }
  });
});
