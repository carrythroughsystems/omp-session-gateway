import { readFile, rename, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

/** Structural subset of the documented interactive OMP extension API; no private OMP imports. */
interface Context {
  readonly hasUI: boolean;
  readonly sessionManager: { getSessionId(): string };
  readonly ui: {
    askDialog(questions: { id: string; question: string; options: { label: string }[] }[], options: { signal: AbortSignal }): Promise<unknown>;
  };
  isIdle(): boolean;
  shutdown(): void;
  newSession(): Promise<{ cancelled: boolean }>;
}
interface ExtensionApi {
  registerCommand(name: string, command: { description: string; handler(args: string, context: Context): Promise<void> }): void;
  on(name: "before_agent_start", handler: () => Promise<void>): void;
  setSessionName(name: string): Promise<void>;
}

export const PUSH_FIXTURE_ASK_TITLE = "Qualification input canary";
export const PUSH_FIXTURE_ASK_BODY = "Qualification answer canary";
export const PUSH_FIXTURE_SESSION_NAME = "Push qualification session";
export const PUSH_FIXTURE_COMMANDS = ["ask", "answer", "replace", "stop"] as const;
export type PushFixtureCommand = (typeof PUSH_FIXTURE_COMMANDS)[number];
export interface FixtureCommand { readonly sequence: number; readonly operation: PushFixtureCommand; readonly expectedSessionId?: string }

export function parseFixtureCommand(value: unknown, epoch: string, previous: number): FixtureCommand {
  if (typeof value !== "object" || value === null || Array.isArray(value)) throw new Error("invalid fixture command");
  const record = value as Record<string, unknown>;
  const guarded = record.expectedSessionId !== undefined;
  if (Object.keys(record).sort().join(",") !== (guarded ? "epoch,expectedSessionId,operation,sequence" : "epoch,operation,sequence") || record.epoch !== epoch ||
    typeof record.sequence !== "number" || !Number.isSafeInteger(record.sequence) || record.sequence <= previous ||
    !PUSH_FIXTURE_COMMANDS.includes(record.operation as PushFixtureCommand) ||
    guarded && (record.operation !== "ask" || typeof record.expectedSessionId !== "string" ||
      !/^[A-Za-z0-9_-]{1,128}$/u.test(record.expectedSessionId))) throw new Error("invalid fixture command");
  return { sequence: record.sequence, operation: record.operation as PushFixtureCommand,
    ...(guarded ? { expectedSessionId: record.expectedSessionId as string } : {}) };
}

/** Explicitly loaded only into an owned fixture. Control files are NOT discovery files. */
export default function pushQualificationExtension(api: ExtensionApi): void {
  const root = process.env.OMP_PUSH_FIXTURE_ROOT;
  const epoch = process.env.OMP_PUSH_FIXTURE_EPOCH;
  if (root === undefined || epoch === undefined || !/^[0-9a-f-]{36}$/u.test(epoch)) throw new Error("qualification fixture requires an owned control directory");
  let ask: AbortController | undefined;
  let sequence = 0;
  let previousCommand: string | undefined;
  let running = false;
  let sessionId: (() => string) | undefined;
  const acknowledge = async (phase: "ready" | "accepted" | "settled" | "failed"): Promise<void> => {
    const path = join(root, "ack.json");
    await writeFile(`${path}.tmp`, JSON.stringify({ epoch, sequence, phase, sessionId: sessionId?.() }), { mode: 0o600 });
    await rename(`${path}.tmp`, path);
  };
  api.on("before_agent_start", async () => {
    throw new Error("qualification fixture refuses provider work");
  });
  api.registerCommand("push-qualification", {
    description: "Run the explicitly armed disposable Push qualification fixture",
    async handler(_args, context) {
      if (running || !context.hasUI) throw new Error("qualification fixture requires one interactive owner");
      running = true;
      sessionId = () => context.sessionManager.getSessionId();
      await api.setSessionName(PUSH_FIXTURE_SESSION_NAME);
      await acknowledge("ready");
      while (running) {
        await Bun.sleep(100);
        const path = join(root, "command.json");
        let raw: string;
        try {
          const metadata = await stat(path);
          if (metadata.size > 1_024 || (metadata.mode & 0o077) !== 0) throw new Error("unsafe fixture command");
          raw = await readFile(path, "utf8");
        } catch (error) {
          const filesystemError = error as NodeJS.ErrnoException;
          if (filesystemError.code === "ENOENT") continue;
          await acknowledge("failed");
          break;
        }
        let command: FixtureCommand;
        try {
          if (raw === previousCommand) continue;
          const value: unknown = JSON.parse(raw);
          command = parseFixtureCommand(value, epoch, sequence);
        } catch {
          await acknowledge("failed");
          break;
        }
        sequence = command.sequence;
        previousCommand = raw;
        try {
          switch (command.operation) {
            case "ask": {
              if (ask !== undefined || !context.isIdle()) throw new Error("fixture is not idle");
              if (command.expectedSessionId !== undefined && context.sessionManager.getSessionId() !== command.expectedSessionId) {
                throw new Error("fixture session changed before ask");
              }
              const controller = new AbortController();
              ask = controller;
              // OMP mirrors a plain select as a silent dialog. A single-choice question keeps
              // the same answer button in Control while exercising the real ask alert path.
              void context.ui.askDialog([{
                id: "qualification", question: PUSH_FIXTURE_ASK_TITLE, options: [{ label: PUSH_FIXTURE_ASK_BODY }],
              }], { signal: controller.signal })
                .then(() => { if (ask === controller) ask = undefined; }, () => { running = false; });
              break;
            }
            case "answer":
              ask?.abort();
              ask = undefined;
              break;
            case "replace":
              if (ask !== undefined || !context.isIdle()) throw new Error("fixture is not idle");
              if ((await context.newSession()).cancelled) throw new Error("fixture replacement cancelled");
              await api.setSessionName(PUSH_FIXTURE_SESSION_NAME);
              break;
            case "stop":
              ask?.abort();
              running = false;
              await acknowledge("settled");
              context.shutdown();
              return;
          }
          await acknowledge("accepted");
        } catch {
          await acknowledge("failed");
          break;
        }
      }
      ask?.abort();
      context.shutdown();
    },
  });
}
