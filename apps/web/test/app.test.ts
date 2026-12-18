import { afterAll, describe, expect, mock, test } from "bun:test";
import { MAX_FRAME_BYTES, MAX_LOCAL_TRIAGE_RECORDS, fleetSourceBinding, type FleetSourceStatus, type SessionMetadata } from "@omp-session-gateway/protocol";
import fc, { type AsyncCommand } from "fast-check";
import type { CollabEmbedOptions } from "../../../packages/collab-client/upstream/src/embed-contract";
import { validInitialPromptDraft } from "../src/session-creation";
import { sourceAvailability } from "../src/availability";

let embedStart: (options: CollabEmbedOptions) => () => void;
mock.module("fleet-test-collab", () => ({
  startCollabWithCapability(_container: unknown, _capability: string, _dispose: () => void, options: CollabEmbedOptions): () => void {
    return embedStart(options);
  },
}));

const GLOBAL_NAMES = [
  "window",
  "document",
  "location",
  "navigator",
  "Notification",
  "MessageChannel",
  "PushManager",
  "history",
  "EventSource",
  "fetch",
  "localStorage",
  "HTMLElement",
  "__COLLAB_CLIENT_MODULE__",
  "__COLLAB_CLIENT_STYLESHEET__",
] as const;
const nativeGlobals = Object.fromEntries(
  GLOBAL_NAMES.map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]),
) as Record<(typeof GLOBAL_NAMES)[number], PropertyDescriptor | undefined>;

// A frozen renderer runs no timers while wall-clock time keeps moving, so the test clock has to
// advance independently of the fake timers.
const nativeNow = Date.now;
let clockOffset = 0;

Date.now = (): number => nativeNow() + clockOffset;
class FakeStorage implements Storage {
  readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

class FakeElement extends EventTarget {
  readonly attributes = new Map<string, string>();
  readonly children: FakeElement[] = [];
  readonly dataset: Record<string, string> = {};
  /** Inline properties the app sets through CSSOM (transition names); read back by tests. */
  readonly style = {
    overflow: "",
    height: "",
    bottom: "",
    transform: "",
    minHeight: "",
    maxHeight: "",
    properties: new Map<string, string>(),
    setProperty(name: string, value: string): void {
      if (value === "") this.properties.delete(name);
      else this.properties.set(name, value);
    },
    getPropertyValue(name: string): string {
      return this.properties.get(name) ?? "";
    },
  };
  checked = false;
  className = "";
  disabled = false;
  hidden = false;
  inert = false;
  tabIndex = 0;
  id = "";
  open = false;
  title = "";
  type = "";
  value = "";
  parent: FakeElement | undefined;

  constructor(readonly tagName: string, private ownText = "") {
    super();
  }

  /** Text lives in `#text` children, as in the DOM, so mixed text and element children read back whole. */
  get textContent(): string | null {
    if (this.tagName === "#text") return this.ownText;
    return this.children.map(child => child.textContent ?? "").join("");
  }

  set textContent(value: string | null) {
    this.children.splice(0, this.children.length);
    if (value !== null && value !== "") this.append(value);
  }

  /** Equality of serialized directory elements, without listeners or circular parent pointers. */
  get outerHTML(): string {
    return JSON.stringify(this, (_key, value: unknown) => value instanceof FakeElement
      ? [value.tagName, value.ownText, value.className, value.title, value.type, value.disabled,
        [...value.attributes], value.dataset, [...value.style.properties], value.children]
      : value);
  }

  get childElementCount(): number {
    return this.children.filter(child => child.tagName !== "#text").length;
  }

  get offsetHeight(): number {
    return this.className === "tray-grip" ? 24 : 300;
  }

  append(...nodes: (FakeElement | string)[]): void {
    for (const node of nodes) {
      const child = typeof node === "string" ? new FakeElement("#text", node) : node;
      child.remove();
      this.children.push(child);
      child.parent = this;
      if (child.tagName === "link") queueMicrotask(() => child.dispatchEvent(new Event("load")));
    }
  }

  replaceChildren(...children: FakeElement[]): void {
    this.children.splice(0, this.children.length);
    this.append(...children);
  }

  prepend(...children: FakeElement[]): void {
    for (const child of [...children].reverse()) {
      child.remove();
      this.children.unshift(child);
      child.parent = this;
      // A stylesheet link loads wherever it is inserted.
      if (child.tagName === "link") queueMicrotask(() => child.dispatchEvent(new Event("load")));
    }
  }

  cloneNode(deep = false): FakeElement {
    const clone = new FakeElement(this.tagName, this.ownText);
    clone.className = this.className;
    for (const [key, value] of this.attributes) clone.setAttribute(key, value);
    if (deep) clone.append(...this.children.map(child => child.cloneNode(true)));
    return clone;
  }

  remove(): void {
    const index = this.parent?.children.indexOf(this) ?? -1;
    if (index >= 0) this.parent?.children.splice(index, 1);
    this.parent = undefined;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  getAttribute(name: string): string | null {
    return this.attributes.get(name) ?? null;
  }

  removeAttribute(name: string): void {
    this.attributes.delete(name);
  }

  toggleAttribute(name: string, force?: boolean): void {
    const present = force ?? !this.attributes.has(name);
    if (present) this.attributes.set(name, "");
    else this.attributes.delete(name);
  }

  showModal(): void {
    this.open = true;
  }

  show(): void { this.open = true; }
  focus(): void { (document as unknown as FakeDocument).activeElement = this; }
  contains(node: FakeElement): boolean {
    return node === this || this.children.some(child => child.contains(node));
  }
  getBoundingClientRect(): { height: number; width: number; top: number; bottom: number; left: number; right: number } {
    return { height: this.className === "tray-grip" ? 24 : 300, width: 396, top: 615, bottom: 915, left: 8, right: 404 };
  }

  close(): void {
    this.open = false;
  }

  querySelector(selector: string): FakeElement | null {
    return this.querySelectorAll(selector)[0] ?? null;
  }

  /** Simple selectors only (class, id, tag, the two attribute forms), optionally comma-separated. */
  matches(selector: string): boolean {
    return selector.split(",").map(part => part.trim()).some(part => {
      if (part.startsWith(".")) return this.className.split(/\s+/u).includes(part.slice(1));
      if (part.startsWith("#")) return this.id === part.slice(1);
      if (part === "[data-instance-id]") return this.dataset.instanceId !== undefined;
      if (part === "dialog[open]") return this.tagName === "dialog" && this.open;
      if (part === "link[data-omp-collab-styles]") return this.tagName === "link" && this.dataset.ompCollabStyles !== undefined;
      return this.tagName.toLowerCase() === part.toLowerCase();
    });
  }

  closest(selector: string): FakeElement | null {
    let element: FakeElement | undefined = this;
    while (element !== undefined) {
      if (element.tagName !== "#text" && element.matches(selector)) return element;
      element = element.parent;
    }
    return null;
  }

  querySelectorAll(selector: string): FakeElement[] {
    const found: FakeElement[] = [];
    const visit = (element: FakeElement): void => {
      if (element.tagName !== "#text" && element.matches(selector)) found.push(element);
      for (const child of element.children) visit(child);
    };
    for (const child of this.children) visit(child);
    return found;
  }
}

class FakeMessagePort {
  peer: FakeMessagePort | undefined;
  onmessage: ((event: { data: unknown }) => void) | null = null;

  close(): void {}

  start(): void {}

  postMessage(data: unknown): void {
    queueMicrotask(() => this.peer?.onmessage?.({ data }));
  }
}

class FakeMessageChannel {
  readonly port1 = new FakeMessagePort();
  readonly port2 = new FakeMessagePort();

  constructor() {
    this.port1.peer = this.port2;
    this.port2.peer = this.port1;
  }
}

class FakeWindow extends EventTarget {
  readonly opened: string[] = [];
  readonly timers = new Map<number, { readonly callback: () => void; readonly delay: number }>();
  scrollY = 0;
  innerHeight = 915;
  #nextTimer = 1;

  matchMedia(): { matches: boolean; addEventListener(): void } {
    return { matches: false, addEventListener(): void {} };
  }

  clearTimeout(handle: number): void {
    this.timers.delete(handle);
  }

  setTimeout(callback: () => void, delay = 0): number {
    const handle = this.#nextTimer;
    this.#nextTimer += 1;
    this.timers.set(handle, { callback, delay });
    return handle;
  }

  runTimers(): void {
    const pending = [...this.timers.values()];
    this.timers.clear();
    for (const timer of pending) timer.callback();
  }

  runTimersWithDelay(delay: number): void {
    for (const [handle, timer] of [...this.timers]) {
      if (timer.delay !== delay) continue;
      this.timers.delete(handle);
      timer.callback();
    }
  }

  pendingDelays(): number[] {
    return [...this.timers.values()].map(timer => timer.delay);
  }

  /** Handles are monotonic, so a mark separates timers armed before an action from those it armed. */
  timerMark(): number {
    return this.#nextTimer;
  }

  pendingDelaysSince(mark: number): number[] {
    return [...this.timers].filter(([handle]) => handle >= mark).map(([, timer]) => timer.delay);
  }

  runTimersSince(mark: number): void {
    for (const [handle, timer] of [...this.timers]) {
      if (handle < mark) continue;
      this.timers.delete(handle);
      timer.callback();
    }
  }

  scrollTo(_x: number, y: number): void {
    this.scrollY = y;
  }

  open(url?: string | URL): null {
    this.opened.push(String(url));
    return null;
  }
}

class FakeDocument extends EventTarget {
  readonly head = new FakeElement("head");
  readonly body = new FakeElement("body");
  title = "OMP Sessions";
  readonly documentElement = {
    dataset: {} as Record<string, string>,
    style: {} as Record<string, string>,
  };
  visibilityState: "visible" | "hidden" = "visible";
  activeElement: FakeElement | null = null;

  constructor(
    readonly bySelector: Record<string, FakeElement>,
    readonly detailInputs: readonly FakeElement[],
  ) {
    super();
    this.body.append(...Object.values(bySelector));
  }

  querySelector(selector: string): FakeElement | null {
    return this.bySelector[selector] ?? this.head.querySelector(selector) ?? this.body.querySelector(selector);
  }

  querySelectorAll(selector: string): FakeElement[] {
    return selector === 'input[name="notification-detail"]' ? [...this.detailInputs] : [];
  }

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName);
  }

  createElementNS(_namespace: string, tagName: string): FakeElement {
    return new FakeElement(tagName);
  }

  /** Chrome on Android hides a backgrounded page at once and freezes it about a minute later. */
  setVisibility(state: "visible" | "hidden"): void {
    this.visibilityState = state;
    this.dispatchEvent(new Event("visibilitychange"));
  }

  freeze(): void {
    this.dispatchEvent(new Event("freeze"));
  }
}

class FakeEventSource extends EventTarget {
  static readonly instances: FakeEventSource[] = [];
  onerror: (() => void) | null = null;
  onopen: (() => void) | null = null;
  closed = false;

  constructor(readonly url: string) {
    super();
    FakeEventSource.instances.push(this);
    queueMicrotask(() => this.onopen?.());
  }

  close(): void {
    this.closed = true;
  }

  emit(type: "snapshot" | "session_upsert" | "session_remove" | "keepalive", payload: unknown): void {
    const event = new Event(type);
    Object.defineProperty(event, "data", { value: JSON.stringify(payload) });
    this.dispatchEvent(event);
  }
}

class FakeBrowserNotification {
  closed = false;

  constructor(
    readonly tag: string,
    readonly data: unknown,
  ) {}

  close(): void {
    this.closed = true;
  }
}

interface BrowserHarness {
  readonly elements: {
    readonly sessionList: FakeElement;
    readonly notificationButton: FakeElement;
    readonly notificationDisclosure: FakeElement;
    readonly trayHost: FakeElement;
    readonly alertDetailButton: FakeElement;
    readonly settingsButton: FakeElement;
    readonly notificationDetailOptions: FakeElement;
    readonly emptyState: FakeElement;
    readonly notificationDetailInputs: readonly FakeElement[];
    readonly statusBanner: FakeElement;
    readonly directoryTitle: FakeElement;
    readonly directoryCount: FakeElement;
    readonly hostPicker: FakeElement;
    readonly fleetStatus: FakeElement;
    readonly notificationHosts: FakeElement;
    readonly undoCopy: FakeElement;
    readonly undoButton: FakeElement;
  };
  disconnectEvents(): void;
  expireEventLiveness(): void;
  runTimers(): void;
  runUndoTimer(): void;
  pendingDelays(): number[];
  timerMark(): number;
  pendingDelaysSince(mark: number): number[];
  runTimersSince(mark: number): void;
  setVisibility(state: "visible" | "hidden"): void;
  freeze(): void;
  advanceClock(milliseconds: number): void;
  hangNextListRequest(): void;
  failNextListRequest(): void;
  setOnline(online: boolean): void;
  activateWorker(): void;
  readonly reloads: { count: number };
  readonly fetchPaths: string[];
  readonly fetchLocations: string[];
  readonly permissionRequests: { count: number };
  readonly subscriptionRequests: unknown[];
  readonly unsubscribeRequests: unknown[];
  readonly subscriptionCalls: { subscribe: number; unsubscribe: number };
  readonly workerMessages: unknown[];
  readonly appBadge: { count: number | undefined; updates: (number | undefined)[] };
  readonly replacedPaths: readonly string[];
  readonly window: FakeWindow;
  readonly localStorage: FakeStorage;
  readonly notifications: readonly FakeBrowserNotification[];
  readonly body: FakeElement;
  readonly launchRequests: { path: string; init: RequestInit }[];
  readonly embedCalls: CollabEmbedOptions[];
  readonly disposals: { count: number };
  setRemoteStatus(status: number): void;
  notify(data: unknown): void;
  addNotification(tag: string, data: unknown): FakeBrowserNotification;
  emit(type: "snapshot" | "session_upsert" | "session_remove" | "keepalive", payload: unknown): void;
  setList(revision: number, sessions: readonly SessionMetadata[], status?: number): void;
}

function session(
  instanceId: string,
  overrides: Partial<SessionMetadata> = {},
): SessionMetadata {
  const merged = {
    instanceId,
    generation: 1,
    title: instanceId,
    cwdLabel: "project",
    model: "provider/model",
    startedAt: "2026-07-21T10:00:00.000Z",
    lastSeenAt: "2026-07-21T10:00:01.000Z",
    canView: true,
    canControl: true,
    inputRequired: false,
    ...overrides,
  };
  if (!merged.inputRequired || merged.ask !== undefined) return merged;
  return {
    ...merged,
    ask: {
      requestId: `request-${instanceId.replaceAll(/[^A-Za-z0-9_-]/gu, "-")}`,
      since: merged.lastSeenAt,
    },
  };
}

function openHeroOptions(harness: BrowserHarness): FakeElement | null {
  harness.elements.sessionList.querySelector(".hero-options")?.dispatchEvent(new Event("click"));
  return harness.elements.trayHost.querySelector(".hero-hold");
}

async function settleUntil(predicate: () => boolean, attempts = 20): Promise<void> {
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    if (predicate()) return;
    await Promise.resolve();
  }
  throw new Error("dashboard state did not settle");
}

async function bootApp(options: {
  readonly permission: NotificationPermission;
  readonly initialSessions: readonly SessionMetadata[];
  readonly initialListStatus?: number;
  readonly listResponse?: (init: RequestInit) => Promise<Response>;
  readonly workerResponse?: unknown;
  readonly workerReply?: (message: unknown) => unknown;
  readonly workerV3?: boolean;
  readonly beforeNotificationReady?: (clock: FakeWindow) => Promise<void>;
  readonly notificationTrace?: string[];
  readonly fleetResponse?: (path: string, init: RequestInit) => Promise<Response>;
  readonly permissionResult?: NotificationPermission;
  readonly existingSubscription?: boolean;
  /** WebKit's `toJSON()` omits `expirationTime` when it is null; Chromium includes it. */
  readonly webkitSubscriptionJson?: boolean;
  readonly pathname?: string;
  readonly search?: string;
  readonly storage?: FakeStorage;
  readonly firstRun?: boolean;
  readonly clientConfig?: unknown;
  readonly clientConfigStatus?: number;
  readonly clientConfigResponse?: () => Response | Promise<Response>;
  readonly remoteSessions?: readonly SessionMetadata[];
  readonly remotePayload?: unknown;
  readonly remoteResponse?: (init: RequestInit) => Promise<Response>;
  readonly pushResponse?: (path: string, init: RequestInit) => Promise<Response>;
  readonly launchGate?: Promise<void>;
  readonly launchResponse?: (path: string, init: RequestInit) => Promise<Response>;
  readonly creationResponse?: (path: string, init: RequestInit) => Promise<Response>;
  readonly suffix: string;
}): Promise<BrowserHarness> {
  FakeEventSource.instances.length = 0;
  clockOffset = 0;
  const sessionList = new FakeElement("section");
  const emptyState = new FakeElement("section");
  const statusBanner = new FakeElement("div");
  const notificationButton = new FakeElement("button");
  notificationButton.textContent = "Checking background alerts…";
  notificationButton.disabled = true;
  const notificationDisclosure = new FakeElement("p");
  const trayHost = new FakeElement("dialog");
  const alertDetailButton = new FakeElement("button");
  const settingsButton = new FakeElement("button");
  const notificationDetailOptions = new FakeElement("fieldset");
  notificationDetailOptions.hidden = true;
  const undoCopy = new FakeElement("span");
  const undoButton = new FakeElement("button");
  const notificationDetailInputs = (["private", "session", "preview"] as const).map(value => {
    const input = new FakeElement("input");
    input.type = "radio";
    input.value = value;
    input.checked = value === "session";
    return input;
  });
  const directoryTitle = new FakeElement("h1");
  directoryTitle.textContent = "Sessions";
  const directoryCount = new FakeElement("p");
  directoryCount.hidden = true;
  const hostPicker = new FakeElement("select");
  const fleetStatus = new FakeElement("section");
  const bySelector: Record<string, FakeElement> = {
    "#session-list": sessionList,
    "#empty-state": emptyState,
    "#status-banner": statusBanner,
    "#notify": notificationButton,
    "#notify-note": notificationDisclosure,
    "#directory-title": directoryTitle,
    "#directory-count": directoryCount,
    "#host-picker": hostPicker,
    "#host-picker-label": new FakeElement("label"),
    "#fleet-status": fleetStatus,
    "#alert-scope": new FakeElement("p"),
    "#tray": trayHost,
    "#alerts-panel": new FakeElement("section"),
    "#notification-hosts": new FakeElement("section"),
    "#detail-panel": new FakeElement("section"),
    "#alert-detail": alertDetailButton,
    "#undo-panel": new FakeElement("section"),
    "#undo-copy": undoCopy,
    "#undo-dismissal": undoButton,
    "#settings": settingsButton,
    "#notification-detail-options": notificationDetailOptions,
    "#recovery-panel": new FakeElement("section"),
    "#gateway-mark": new FakeElement("svg"),
    "#new-session": new FakeElement("button"),
    "#empty-new-session": new FakeElement("button"),
  };
  const document = new FakeDocument(bySelector, notificationDetailInputs);
  const window = new FakeWindow();
  const localStorage = options.storage ?? new FakeStorage();
  if (!options.firstRun) localStorage.setItem("omp.sessions.first-run.v1", JSON.stringify({
    version: 1, step: "done", updatedAt: "2026-10-24T00:00:00.000Z",
  }));
  const reloads = { count: 0 };
  const location = {
    origin: "https://sessions.example",
    pathname: options.pathname ?? "/",
    search: options.search ?? "",
    get href(): string { return `${this.origin}${this.pathname}${this.search}`; },
    reload(): void { reloads.count += 1; },
    replace(path: string): void {
      location.pathname = path;
      location.search = "";
    },
  };
  const history = {
    replaced: [] as string[],
    state: null as unknown,
    replaceState(data: unknown, _unused: string, path: string): void {
      this.replaced.push(path);
      this.state = data;
      location.pathname = path;
      location.search = "";
    },
    pushState(data: unknown, _unused: string, path: string): void {
      this.state = data;
      location.pathname = path;
      location.search = "";
    },
    back(): void {},
  };
  const fetchPaths: string[] = [];
  const fetchLocations: string[] = [];
  let listRevision = 1;
  let listSessions = [...options.initialSessions];
  let listStatus = options.initialListStatus ?? 200;
  let remoteStatus = 200;
  const launchRequests: { path: string; init: RequestInit }[] = [];
  const embedCalls: CollabEmbedOptions[] = [];
  const disposals = { count: 0 };
  embedStart = options => {
    embedCalls.push(options);
    return () => { disposals.count += 1; };
  };
  const workerMessages: unknown[] = [];
  const appBadge = { count: 0 as number | undefined, updates: [] as (number | undefined)[] };
  let hangingListRequests = 0;
  let failedListRequests = 0;
  const permissionRequests = { count: 0 };
  const subscriptionRequests: unknown[] = [];
  const unsubscribeRequests: unknown[] = [];
  const subscriptionCalls = { subscribe: 0, unsubscribe: 0 };
  const notificationApi = {
    permission: options.permission,
    async requestPermission(): Promise<NotificationPermission> {
      permissionRequests.count += 1;
      this.permission = options.permissionResult ?? "granted";
      return this.permission;
    },
  };
  const pushSubscriptionJson = {
    endpoint: "https://push.example.test/send/browser-device",
    expirationTime: null,
    keys: { p256dh: "P".repeat(88), auth: "A".repeat(22) },
  };
  let currentSubscription: PushSubscription | null = null;
  const createPushSubscription = (): PushSubscription => ({
    endpoint: pushSubscriptionJson.endpoint,
    expirationTime: null,
    options: { userVisibleOnly: true, applicationServerKey: null },
    getKey(): ArrayBuffer | null {
      return null;
    },
    toJSON(): PushSubscriptionJSON {
      if (options.webkitSubscriptionJson !== true) return pushSubscriptionJson;
      const { expirationTime: _omitted, ...webkit } = pushSubscriptionJson;
      return webkit;
    },
    async unsubscribe(): Promise<boolean> {
      subscriptionCalls.unsubscribe += 1;
      currentSubscription = null;
      return true;
    },
  });
  if (options.existingSubscription === true) currentSubscription = createPushSubscription();
  const pushManager = {
    async getSubscription(): Promise<PushSubscription | null> {
      return currentSubscription;
    },
    async subscribe(): Promise<PushSubscription> {
      subscriptionCalls.subscribe += 1;
      currentSubscription = createPushSubscription();
      return currentSubscription;
    },
  };
  const notifications: FakeBrowserNotification[] = [];
  const registration = {
    active: {
      postMessage(message: unknown, transfer: readonly MessagePort[] = []): void {
        workerMessages.push(message);
        const request = message as { type: string; version: number };
        options.notificationTrace?.push(`worker:${request.type}`);
        const response = options.workerResponse ?? (options.workerV3 && request.version === 3
          ? request.type === "omp-notification-mode" ? { type: "omp-notification-mode-set", version: 3 }
            : { type: "omp-notification-support-response", version: 3, received: 0 }
          : { type: "omp-notification-support-response", version: 2 });
        if (typeof response === "object" && response !== null && "received" in response) options.notificationTrace?.push("receipt");
        const reply = options.workerReply === undefined ? response : options.workerReply(message);
        if (reply instanceof Promise) void reply.then(value => { if (value !== undefined) transfer[0]?.postMessage(value); });
        else if (reply !== undefined) transfer[0]?.postMessage(reply);
      },
    },
    pushManager,
    async getNotifications(options: { readonly tag?: string } = {}): Promise<FakeBrowserNotification[]> {
      return notifications.filter(notification =>
        !notification.closed && (options.tag === undefined || notification.tag === options.tag),
      );
    },
    async showNotification(): Promise<void> {},
  };
  const serviceWorker = new EventTarget() as EventTarget & {
    controller: object | null;
    readonly ready: Promise<typeof registration>;
    register(): Promise<typeof registration>;
    startMessages(): void;
  };
  serviceWorker.controller = {};
  Object.defineProperties(serviceWorker, {
    ready: { value: Promise.resolve(registration) },
    register: {
      async value(): Promise<typeof registration> {
        return registration;
      },
    },
    startMessages: { value(): void {} },
  });
  const navigator = {
    serviceWorker, onLine: true,
    async setAppBadge(count?: number): Promise<void> { appBadge.count = count; appBadge.updates.push(count); },
    async clearAppBadge(): Promise<void> { appBadge.count = 0; appBadge.updates.push(0); },
  };
  const fetch = async (input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> => {
    const path = typeof input === "string" ? input : input instanceof URL ? input.pathname : new URL(input.url).pathname;
    fetchPaths.push(path);
    options.notificationTrace?.push(`fetch:${path}`);
    fetchLocations.push(location.pathname + location.search);
    if (path.includes("/push/fleet/") || path.includes("/notification-grants")) {
      return options.fleetResponse === undefined ? new Response(null, { status: 404 }) : await options.fleetResponse(path, init);
    }
    if (path.includes("/session-creation")) {
      return options.creationResponse === undefined ? new Response(null, { status: 404 }) : await options.creationResponse(path, init);
    }
    if (path === "/api/v1/client-config") {
      if (options.clientConfigResponse !== undefined) return options.clientConfigResponse();
      if (options.clientConfigStatus !== undefined) return new Response(null, { status: options.clientConfigStatus });
      return options.clientConfig === undefined ? new Response(null, { status: 404 }) : Response.json(options.clientConfig);
    }
    if (path.startsWith("https://") && path.endsWith("/api/v1/sessions")) {
      if (options.remoteResponse !== undefined) return await options.remoteResponse(init);
      if (remoteStatus !== 200) return new Response(null, { status: remoteStatus });
      return Response.json(options.remotePayload ?? { revision: 1, sessions: options.remoteSessions ?? [] });
    }
    if (path.endsWith("/launch")) {
      launchRequests.push({ path, init });
      if (options.launchResponse !== undefined) return await options.launchResponse(path, init);
      await options.launchGate;
      const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
      return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
    }
    if (path === "/api/v1/push/config") {
      if (options.pushResponse !== undefined) return await options.pushResponse(path, init);
      return Response.json({ version: 2, applicationServerKey: "V".repeat(87), subscriptionCount: 0 });
    }
    if (path === "/api/v1/push/subscription") {
      if (options.pushResponse !== undefined) return await options.pushResponse(path, init);
      const body = typeof init.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
      if (init.method === "DELETE") {
        unsubscribeRequests.push(body);
        return new Response(null, { status: 204 });
      }
      subscriptionRequests.push(body);
      return Response.json({
        version: 2,
        detailLevel: body.detailLevel ?? "session",
      });
    }
    if (path !== "/api/v1/sessions") throw new Error(`unexpected fetch: ${path}`);
    if (options.listResponse !== undefined) return await options.listResponse(init);
    if (failedListRequests > 0) {
      failedListRequests -= 1;
      throw new TypeError("network request failed");
    }
    if (hangingListRequests > 0) {
      hangingListRequests -= 1;
      return await new Promise<Response>((_resolve, reject) => {
        const signal = init.signal;
        const abort = (): void => reject(new DOMException("snapshot timed out", "AbortError"));
        if (signal?.aborted === true) abort();
        else signal?.addEventListener("abort", abort, { once: true });
      });
    }
    if (listStatus !== 200) return new Response("", { status: listStatus });
    return Response.json({ revision: listRevision, sessions: listSessions });
  };

  Object.defineProperties(globalThis, {
    window: { configurable: true, value: window },
    document: { configurable: true, value: document },
    location: { configurable: true, value: location },
    history: { configurable: true, value: history },
    navigator: { configurable: true, value: navigator },
    localStorage: { configurable: true, value: localStorage },
    Notification: { configurable: true, value: notificationApi },
    PushManager: { configurable: true, value: class {} },
    MessageChannel: { configurable: true, value: FakeMessageChannel },
    EventSource: { configurable: true, value: FakeEventSource },
    fetch: { configurable: true, value: fetch },
    isSecureContext: { configurable: true, value: true },
    HTMLElement: { configurable: true, value: class extends EventTarget {} },
    __COLLAB_CLIENT_MODULE__: {
      configurable: true,
      value: "fleet-test-collab",
    },
    __COLLAB_CLIENT_STYLESHEET__: { configurable: true, value: "/test-client.css" },
  });

  // app.ts bootstraps at import time, so a cache-busted test module is required for an isolated page.
  await import(`../src/app.ts?${options.suffix}`);
  await options.beforeNotificationReady?.(window);
  await settleUntil(() => notificationButton.textContent !== "Checking background alerts…");
  if (options.initialListStatus === undefined || options.initialListStatus === 200) {
    await settleUntil(() => FakeEventSource.instances.length === 1);
  }
  if (options.pathname?.startsWith("/collab/") === true) {
    await settleUntil(() => statusBanner.dataset.kind === "expired", 100);
  }

  return {
    elements: {
      sessionList,
      statusBanner,
      notificationButton,
      notificationDisclosure,
      trayHost,
      alertDetailButton,
      settingsButton,
      notificationDetailOptions,
      emptyState,
      notificationDetailInputs,
      directoryTitle,
      directoryCount,
      hostPicker,
      fleetStatus,
      notificationHosts: bySelector["#notification-hosts"]!,
      undoCopy,
      undoButton,
    },
    fetchPaths,
    fetchLocations,
    permissionRequests,
    subscriptionRequests,
    unsubscribeRequests,
    subscriptionCalls,
    workerMessages,
    appBadge,
    replacedPaths: history.replaced,
    reloads,
    window,
    localStorage,
    notifications,
    body: document.body,
    launchRequests,
    embedCalls,
    disposals,
    setRemoteStatus(status): void { remoteStatus = status; },
    notify(data): void {
      serviceWorker.dispatchEvent(new MessageEvent("message", { data: { type: "omp-notification-route", version: 2, data } }));
    },
    addNotification(tag, data): FakeBrowserNotification {
      const notification = new FakeBrowserNotification(tag, data);
      notifications.push(notification);
      return notification;
    },
    emit(type, payload): void {
      const source = FakeEventSource.instances.at(-1);
      if (source === undefined) throw new Error("missing event source");
      source.emit(type, payload);
    },
    disconnectEvents(): void {
      const source = FakeEventSource.instances.at(-1);
      if (source === undefined) throw new Error("missing event source");
      source.onerror?.();
    },
    expireEventLiveness(): void {
      window.runTimers();
    },
    runTimers(): void {
      window.runTimers();
    },
    runUndoTimer(): void {
      window.runTimersWithDelay(5_000);
      window.runTimersWithDelay(350);
    },
    pendingDelays(): number[] {
      return window.pendingDelays();
    },
    timerMark(): number {
      return window.timerMark();
    },
    pendingDelaysSince(mark): number[] {
      return window.pendingDelaysSince(mark);
    },
    runTimersSince(mark): void {
      window.runTimersSince(mark);
    },
    setVisibility(state): void {
      document.setVisibility(state);
    },
    freeze(): void {
      document.freeze();
    },
    advanceClock(milliseconds): void {
      clockOffset += milliseconds;
    },
    hangNextListRequest(): void {
      hangingListRequests += 1;
    },
    failNextListRequest(): void {
      failedListRequests += 1;
    },
    setOnline(online): void {
      navigator.onLine = online;
    },
    activateWorker(): void {
      serviceWorker.controller = {};
      serviceWorker.dispatchEvent(new Event("controllerchange"));
    },
    setList(revision, sessions, status = 200): void {
      listRevision = revision;
      listSessions = [...sessions];
      listStatus = status;
    },
  };
}

afterAll(() => {
  for (const name of GLOBAL_NAMES) {
    const descriptor = nativeGlobals[name];
    if (descriptor === undefined) Reflect.deleteProperty(globalThis, name);
    else Object.defineProperty(globalThis, name, descriptor);
  }
  Date.now = nativeNow;
});

describe("source-bound session creation", () => {
  const revision = "88330a3a-cc71-4de3-941a-33012d026f14";
  const operationId = "88330a3a-cc71-4de3-941a-33012d026f15";
  const choices = { version: 1, revision, available: true, projects: [
    { id: "synthetic", label: "Synthetic project", workingCopies: [{ id: "main", label: "Main" }] },
  ], profiles: [{ id: "omp", label: "OMP" }] };
  const currentPanel = (harness: BrowserHarness): FakeElement => harness.elements.trayHost.querySelectorAll("section")
    .find(element => !element.inert && element.dataset.panel === harness.elements.trayHost.dataset.panel)!;
  const click = (harness: BrowserHarness, label: string): void => {
    const target = currentPanel(harness)?.querySelectorAll("button").find(button => button.textContent === label);
    expect(target).toBeDefined();
    target!.dispatchEvent(new Event("click"));
  };
  const open = async (harness: BrowserHarness): Promise<void> => {
    document.querySelector("#new-session")!.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.elements.trayHost.dataset.panel === "creation-project", 100);
    click(harness, "Synthetic project");
    expect(harness.elements.trayHost.dataset.panel).toBe("creation-profile");
    click(harness, "OMP");
    expect(harness.elements.trayHost.dataset.panel).toBe("creation-review");
  };
  const seed = (harness: BrowserHarness, value: string): void => {
    const textarea = currentPanel(harness).querySelector("textarea")!;
    textarea.value = value;
    textarea.dispatchEvent(new Event("input"));
  };

  for (const firstLaunchFails of [false, true]) {
    test(`counterexample: bootstrap recovery preserves an accepted creation intent (${firstLaunchFails ? "check again" : "open"})`, async () => {
      const ready = session("creation-bootstrap-bound", { generation: 7 });
      let configRecovered = false;
      let recoveredReads = 0;
      let launches = 0;
      const posted: string[] = [];
      const harness = await bootApp({
        permission: "denied", initialSessions: [], suffix: `creation-bootstrap-${firstLaunchFails}`,
        clientConfigResponse: () => {
          if (!configRecovered) return new Response(null, { status: 503 });
          recoveredReads++;
          return Response.json({
            version: 1, local: { id: "local", label: "Recovered host", origin: "https://sessions.example" },
            targets: [], speech: { browserRecognition: false },
          });
        },
        creationResponse: async (path, init) => {
          if (path.endsWith("options")) return Response.json(choices);
          if (init.method === "POST") {
            posted.push(String(init.body));
            return Response.json({ operationId, state: "accepted" });
          }
          configRecovered = true;
          return Response.json({ operationId, state: "ready", updatedAt: new Date().toISOString(),
            session: { instanceId: ready.instanceId, generation: ready.generation } });
        },
        launchResponse: async () => {
          if (++launches === 1 && firstLaunchFails) return new Response(null, { status: 503 });
          return Response.json({ mode: "control", generation: 7, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
        },
      });
      await open(harness);
      harness.setList(2, [ready]);
      click(harness, "Create and open Control");
      await settleUntil(() => recoveredReads === 1, 100);
      for (let i = 0; i < 200; i++) await Promise.resolve();
      expect(launches).toBe(1);
      if (firstLaunchFails) {
        expect(harness.elements.trayHost.dataset.panel).toBe("creation-terminal");
        currentPanel(harness).querySelector(".tray-leading")!.dispatchEvent(new Event("click"));
        harness.window.runTimersWithDelay(350);
        document.querySelector("#new-session")!.dispatchEvent(new Event("click"));
        expect(harness.elements.trayHost.dataset.panel).toBe("creation-terminal");
        click(harness, "Check creation");
        await settleUntil(() => harness.embedCalls.length === 1, 200);
        expect(launches).toBe(2);
      }
      expect(harness.embedCalls).toHaveLength(1);
      expect(posted).toHaveLength(1);
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  test("refreshes and opens only the exact ready Control binding, draining its volatile draft once", async () => {
    const ready = session("created-session-001", { generation: 7 });
    const posted: unknown[] = [];
    const harness = await bootApp({
      permission: "denied", initialSessions: [], suffix: "creation-ready",
      creationResponse: async (path, init) => {
        if (path.endsWith("options")) return Response.json(choices);
        if (init.method === "POST") {
          posted.push(JSON.parse(String(init.body)));
          return Response.json({ operationId, state: "accepted" }, { status: 202 });
        }
        return Response.json({ operationId, state: "ready", updatedAt: new Date().toISOString(), session: { instanceId: ready.instanceId, generation: 7 } });
      },
    });
    await open(harness);
    const draft = ["SYNTHETIC", "FIRST_TASK", "CANARY"].join("_");
    seed(harness, draft);
    harness.setList(2, [ready]);
    click(harness, "Create and open Control");
    await settleUntil(() => harness.embedCalls.length === 1, 200);
    expect(harness.launchRequests).toHaveLength(1);
    expect(JSON.parse(String(harness.launchRequests[0]!.init.body))).toEqual({ mode: "control", generation: 7 });
    expect(harness.body.querySelector(".gateway-shell")?.dataset.presentation).not.toBe("request-tray");
    expect(harness.embedCalls[0]!.takeInitialPromptDraft?.()).toBe(draft);
    expect(harness.embedCalls[0]!.takeInitialPromptDraft?.()).toBeUndefined();
    const sinks = JSON.stringify({ posted, storage: [...harness.localStorage.values], history: history.state, requests: harness.fetchPaths });
    expect(sinks).not.toContain(draft);
    expect(sinks).not.toContain("CANARY_VALUE");
    harness.window.dispatchEvent(new Event("pagehide"));
    expect(harness.embedCalls[0]!.takeInitialPromptDraft?.()).toBeUndefined();
  });

  for (const kind of ["generation", "control", "missing"] as const) {
    test(`refuses ready handoff after ${kind} changed`, async () => {
      const ready = session("created-session-002", { generation: 2 });
      const harness = await bootApp({
        permission: "denied", initialSessions: [], suffix: `creation-stale-${kind}`,
        creationResponse: async (path, init) => Response.json(path.endsWith("options") ? choices
          : init.method === "POST" ? { operationId, state: "accepted" }
            : { operationId, state: "ready", updatedAt: new Date().toISOString(), session: { instanceId: ready.instanceId, generation: 2 } }),
      });
      await open(harness);
      harness.setList(2, kind === "missing" ? [] : [{ ...ready, generation: kind === "generation" ? 3 : 2, canControl: kind !== "control" }]);
      click(harness, "Create and open Control");
      await settleUntil(() => harness.elements.trayHost.dataset.panel === "creation-terminal", 200);
      expect(harness.launchRequests).toHaveLength(0);
      expect(currentPanel(harness).textContent).toContain("exact Control session");
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  test("lost acknowledgement requires explicit identical replay and never generates another UUID", async () => {
    const posted: string[] = [];
    const harness = await bootApp({
      permission: "denied", initialSessions: [], suffix: "creation-lost-ack",
      creationResponse: async (path, init) => {
        if (path.endsWith("options")) return Response.json(choices);
        if (init.method === "POST") {
          posted.push(String(init.body));
          if (posted.length === 1) throw new TypeError("synthetic acknowledgement lost");
          return Response.json({ operationId, state: "accepted" });
        }
        return Response.json({ operationId, state: "failed", error: "spawn_failed", updatedAt: new Date().toISOString() });
      },
    });
    await open(harness);
    click(harness, "Create and open Control");
    await settleUntil(() => harness.elements.trayHost.dataset.panel === "creation-terminal", 100);
    expect(posted).toHaveLength(1);
    expect(currentPanel(harness).textContent).toContain("response was lost");
    click(harness, "Check creation");
    await settleUntil(() => currentPanel(harness).textContent!.includes("did not start a command"), 100);
    expect(posted).toHaveLength(2);
    expect(posted[0]).toBe(posted[1]);
    expect(harness.launchRequests).toHaveLength(0);
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  for (const age of [3_599_999, 3_600_000, 25 * 60 * 60 * 1_000]) {
    test(`creation replay is bounded at ${age}ms after a lost acknowledgement`, async () => {
      const previousNow = Date.now;
      let now = previousNow();
      Date.now = () => now;
      let harness: BrowserHarness | undefined;
      try {
        const posted: string[] = [];
        let statuses = 0;
        harness = await bootApp({
          permission: "denied", initialSessions: [], suffix: `creation-replay-age-${age}`,
          creationResponse: async (path, init) => {
            if (path.endsWith("options")) return Response.json(choices);
            if (init.method === "POST") {
              posted.push(String(init.body));
              if (posted.length === 1) throw new TypeError("synthetic acknowledgement lost");
              return Response.json({ operationId, state: "accepted" });
            }
            statuses++;
            return Response.json({ operationId, state: "failed", error: "spawn_failed", updatedAt: new Date().toISOString() });
          },
        });
        await open(harness);
        click(harness, "Create and open Control");
        await settleUntil(() => harness!.elements.trayHost.dataset.panel === "creation-terminal", 100);
        const listsBefore = harness.fetchPaths.filter(path => path === "/api/v1/sessions").length;
        now += age;
        click(harness, "Check creation");
        await settleUntil(() => harness!.elements.trayHost.dataset.panel === "creation-terminal", 200);
        if (age < 3_600_000) {
          expect(posted).toHaveLength(2);
          expect(posted[1]).toBe(posted[0]);
          expect(statuses).toBe(1);
        } else {
          expect(posted).toHaveLength(1);
          expect(statuses).toBe(0);
          expect(harness.fetchPaths.filter(path => path === "/api/v1/sessions").length).toBe(listsBefore + 1);
          expect(currentPanel(harness).textContent).toContain("acknowledgement was lost");
          expect(currentPanel(harness).textContent).toContain("session may already exist");
          click(harness, "Check creation");
          await settleUntil(() => harness!.elements.trayHost.dataset.panel === "creation-terminal", 200);
          expect(posted).toHaveLength(1);
        }
        expect(harness.pendingDelays()).not.toContain(1_000);
        expect(harness.launchRequests).toHaveLength(0);
      } finally {
        harness?.window.dispatchEvent(new Event("pagehide"));
        Date.now = previousNow;
      }
    });
  }

  test("creation replay stays GET-only for an acknowledged intent older than one hour", async () => {
    let statuses = 0;
    const harness = await bootApp({
      permission: "denied", initialSessions: [], suffix: "creation-old-known-operation",
      creationResponse: async (path, init) => {
        if (path.endsWith("options")) return Response.json(choices);
        if (init.method === "POST") return Response.json({ operationId, state: "accepted" });
        statuses++;
        return statuses === 1
          ? Response.json({ operationId, state: "awaiting_omp", updatedAt: new Date().toISOString() })
          : new Response(null, { status: 404 });
      },
    });
    await open(harness);
    click(harness, "Create and open Control");
    await settleUntil(() => statuses === 1 && harness.pendingDelays().includes(1_000), 100);
    currentPanel(harness).querySelector(".tray-leading")!.dispatchEvent(new Event("click"));
    harness.window.runTimersWithDelay(350);
    harness.advanceClock(25 * 60 * 60 * 1_000);
    document.querySelector("#new-session")!.dispatchEvent(new Event("click"));
    click(harness, "Check creation");
    await settleUntil(() => harness.elements.trayHost.dataset.panel === "creation-terminal", 100);
    expect(statuses).toBe(2);
    expect(harness.fetchPaths.filter(path => path === "/api/v1/session-creations")).toHaveLength(1);
    expect(currentPanel(harness).textContent).toContain("no longer available");
    expect(harness.pendingDelays()).not.toContain(1_000);
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("fresh creation after backgrounded review starts with an empty first task", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [], suffix: "creation-fresh-background-review",
      creationResponse: async () => Response.json(choices),
    });
    await open(harness);
    seed(harness, "SYNTHETIC_ABANDONED_REVIEW_TASK");
    harness.setVisibility("hidden");
    harness.setVisibility("visible");
    await open(harness);
    expect(currentPanel(harness).querySelector("textarea")!.value).toBe("");
    expect(harness.fetchPaths.filter(path => path === "/api/v1/session-creations")).toHaveLength(0);
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("fresh creation discards the failed ready holder even if that binding is observed again", async () => {
    let launches = 0;
    const posted: string[] = [];
    const ready = session("creation-abandoned-draft");
    const harness = await bootApp({
      permission: "denied", initialSessions: [], suffix: "creation-fresh-failed-holder",
      creationResponse: async (path, init) => {
        if (path.endsWith("options")) return Response.json(choices);
        if (init.method === "POST") {
          posted.push(String(init.body));
          return Response.json({ operationId, state: "accepted" });
        }
        return Response.json({ operationId, state: "ready", updatedAt: new Date().toISOString(),
          session: { instanceId: ready.instanceId, generation: 1 } });
      },
      launchResponse: async () => ++launches === 1 ? new Response(null, { status: 503 }) : Response.json({
        generation: 1, mode: "control", capability: ["FRESH", "CREATION", "CANARY", "0000000000000000"].join("__"),
      }),
    });
    await open(harness);
    seed(harness, "SYNTHETIC_ABANDONED_READY_TASK");
    harness.setList(2, [ready]);
    click(harness, "Create and open Control");
    await settleUntil(() => launches === 1 && harness.elements.trayHost.dataset.panel === "creation-terminal", 200);
    click(harness, "Start another session");
    await settleUntil(() => harness.elements.trayHost.dataset.panel === "creation-project", 100);
    click(harness, "Synthetic project");
    click(harness, "OMP");
    expect(currentPanel(harness).querySelector("textarea")!.value).toBe("");
    click(harness, "Create and open Control");
    await settleUntil(() => harness.embedCalls.length === 1, 200);
    expect(posted).toHaveLength(2);
    expect(JSON.parse(posted[0]!).clientOperationId).not.toBe(JSON.parse(posted[1]!).clientOperationId);
    expect(harness.embedCalls[0]!.takeInitialPromptDraft?.()).toBeUndefined();
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  for (const reason of ["close", "hidden", "discard", "offline"] as const) {
    test(`creation handoff status settles after ${reason} without replacing a newer failure`, async () => {
      const gate = Promise.withResolvers<void>();
      const ready = session("creation-banner-0001");
      const harness = await bootApp({
        permission: "denied", initialSessions: [], suffix: `creation-banner-${reason}`, launchGate: gate.promise,
        creationResponse: async (path, init) => Response.json(path.endsWith("options") ? choices
          : init.method === "POST" ? { operationId, state: "accepted" }
            : { operationId, state: "ready", updatedAt: new Date().toISOString(), session: { instanceId: ready.instanceId, generation: 1 } }),
      });
      await open(harness);
      harness.setList(2, [ready]);
      click(harness, "Create and open Control");
      await settleUntil(() => harness.launchRequests.length === 1, 200);
      expect(harness.elements.statusBanner.dataset.kind).toBe("loading");
      if (reason === "discard") {
        harness.emit("session_upsert", { type: "session_upsert", revision: 3, session: { ...ready, generation: 2 } });
        expect(harness.elements.statusBanner.dataset.kind).toBe("ready");
      } else if (reason === "hidden") harness.setVisibility("hidden");
      else {
        if (reason === "offline") harness.window.dispatchEvent(new Event("offline"));
        currentPanel(harness).querySelector(".tray-leading")!.dispatchEvent(new Event("click"));
      }
      gate.resolve();
      if (reason === "discard") await settleUntil(() => harness.elements.trayHost.dataset.panel === "creation-terminal", 200);
      else for (let i = 0; i < 100; i++) await Promise.resolve();
      expect(harness.elements.statusBanner.dataset.kind).toBe(reason === "offline" ? "offline" : "ready");
      expect(harness.elements.statusBanner.hidden).toBe(reason !== "offline");
      expect(harness.embedCalls).toHaveLength(0);
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  for (const reason of ["hidden", "scope", "close", "pagehide", "competing"] as const) {
    test(`${reason} invalidates a late ready status and clears or suspends its draft`, async () => {
      const pending = Promise.withResolvers<Response>();
      let statusSignal: AbortSignal | null | undefined;
      const ready = session("created-session-003");
      const harness = await bootApp({
        permission: "denied", initialSessions: [], suffix: `creation-cancel-${reason}`,
        creationResponse: async (path, init) => {
          if (path.endsWith("options")) return Response.json(choices);
          if (init.method === "POST") return Response.json({ operationId, state: "accepted" });
          statusSignal = init.signal;
          return pending.promise;
        },
      });
      await open(harness);
      seed(harness, "SYNTHETIC_SUSPENDED_TASK");
      harness.setList(2, [ready]);
      click(harness, "Create and open Control");
      await settleUntil(() => statusSignal !== undefined, 100);
      if (reason === "hidden") harness.setVisibility("hidden");
      else if (reason === "scope") harness.elements.hostPicker.dispatchEvent(new Event("change"));
      else if (reason === "close") currentPanel(harness).querySelector(".tray-leading")!.dispatchEvent(new Event("click"));
      else if (reason === "competing") harness.elements.settingsButton.dispatchEvent(new Event("click"));
      else harness.window.dispatchEvent(new Event("pagehide"));
      expect(statusSignal!.aborted).toBeTrue();
      pending.resolve(Response.json({ operationId, state: "ready", updatedAt: new Date().toISOString(), session: { instanceId: ready.instanceId, generation: 1 } }));
      for (let i = 0; i < 100; i++) await Promise.resolve();
      if (reason === "hidden") harness.setVisibility("visible");
      expect(harness.launchRequests).toHaveLength(0);
      expect(harness.embedCalls).toHaveLength(0);
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  test("polling waits for completion, stops at 120 seconds, and a late manual Check is one GET", async () => {
    let statuses = 0;
    const harness = await bootApp({
      permission: "denied", initialSessions: [], suffix: "creation-deadline",
      creationResponse: async (path, init) => {
        if (path.endsWith("options")) return Response.json(choices);
        if (init.method === "POST") return Response.json({ operationId, state: "accepted" });
        statuses++;
        return Response.json({ operationId, state: "awaiting_omp", updatedAt: new Date().toISOString() });
      },
    });
    await open(harness);
    click(harness, "Create and open Control");
    await settleUntil(() => statuses === 1 && harness.pendingDelays().includes(1_000), 100);
    harness.window.runTimersWithDelay(1_000);
    await settleUntil(() => statuses === 2 && harness.pendingDelays().includes(1_000), 100);
    harness.advanceClock(120_001);
    const deadline = harness.pendingDelays().find(delay => delay > 110_000)!;
    harness.window.runTimersWithDelay(deadline);
    expect(currentPanel(harness).textContent).toContain("Stopped watching");
    click(harness, "Check creation");
    await settleUntil(() => statuses === 3 && harness.elements.trayHost.dataset.panel === "creation-terminal", 100);
    expect(harness.pendingDelays()).not.toContain(1_000);
    expect(harness.fetchPaths.filter(path => path === "/api/v1/session-creations")).toHaveLength(1);
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("first-task limits count Unicode code points, not UTF-16 code units", () => {
    expect(validInitialPromptDraft("𐐀".repeat(8_000))).toBeTrue();
    expect(validInitialPromptDraft("𐐀".repeat(8_001))).toBeFalse();
    expect(validInitialPromptDraft("a".repeat(8_001))).toBeFalse();
  });

  test("creation progress advances three steps and keeps Opening Control cancellable until mount", async () => {
    for (const close of [false, true]) {
      const gate = Promise.withResolvers<void>();
      const ready = session("creation-progress-001");
      let statusReads = 0;
      const states = ["accepted", "launching", "awaiting_omp", "ready"];
      const harness = await bootApp({
        permission: "denied", initialSessions: [], suffix: `creation-progress-steps-${close}`, launchGate: gate.promise,
        clientConfig: { version: 1, local: { id: "local", label: "Synthetic execution host", origin: "https://sessions.example" },
          targets: [], speech: { browserRecognition: false } },
        creationResponse: async (path, init) => {
          if (path.endsWith("options")) return Response.json(choices);
          if (init.method === "POST") return Response.json({ operationId, state: "accepted" });
          const state = states[statusReads++]!;
          return Response.json({ operationId, state, updatedAt: new Date().toISOString(),
            ...(state === "ready" ? { session: { instanceId: ready.instanceId, generation: 1 } } : {}) });
        },
      });
      await open(harness);
      expect(currentPanel(harness).querySelectorAll("dd").map(value => value.textContent)).toContain("Synthetic execution host");
      seed(harness, "SYNTHETIC_PROGRESS_DRAFT");
      harness.setList(2, [ready]);
      click(harness, "Create and open Control");
      await settleUntil(() => statusReads === 1 && harness.pendingDelays().includes(1_000), 100);
      const initial = currentPanel(harness);
      expect(initial.textContent).toContain("Starting on Synthetic execution host.");
      const stepStates = (): (string | undefined)[] => currentPanel(harness).querySelectorAll("li").map(step => step.dataset.state);
      const drawnChecks = (): boolean[] => currentPanel(harness).querySelectorAll("li").map(step => step.querySelector("svg") !== null);
      expect(initial.querySelectorAll("li").map(step => step.textContent)).toEqual(["Starting in Tern", "Waiting for OMP", "Opening Control"]);
      expect(stepStates()).toEqual(["active", "future", "future"]);
      harness.window.runTimersWithDelay(1_000);
      await settleUntil(() => statusReads === 2 && harness.pendingDelays().includes(1_000), 100);
      expect(currentPanel(harness)).toBe(initial);
      harness.window.runTimersWithDelay(1_000);
      await settleUntil(() => stepStates()[1] === "active", 100);
      expect(stepStates()).toEqual(["done", "active", "future"]);
      expect(drawnChecks()).toEqual([true, false, false]);
      harness.window.runTimersWithDelay(1_000);
      await settleUntil(() => harness.launchRequests.length === 1, 200);
      expect(stepStates()).toEqual(["done", "done", "active"]);
      expect(drawnChecks()).toEqual([true, true, false]);
      expect(harness.elements.trayHost.open).toBeTrue();
      if (close) {
        currentPanel(harness).querySelector(".tray-leading")!.dispatchEvent(new Event("click"));
        expect(harness.launchRequests[0]!.init.signal!.aborted).toBeTrue();
      }
      gate.resolve();
      if (close) {
        for (let i = 0; i < 100; i++) await Promise.resolve();
        expect(harness.embedCalls).toHaveLength(0);
      } else {
        await settleUntil(() => harness.embedCalls.length === 1, 200);
        expect(harness.elements.trayHost.open).toBeFalse();
        expect(harness.embedCalls[0]!.takeInitialPromptDraft?.()).toBe("SYNTHETIC_PROGRESS_DRAFT");
      }
      harness.window.dispatchEvent(new Event("pagehide"));
    }
  });

  test("a failed pre-mount launch retries the same binding with its draft, while explicit Close discards it", async () => {
    for (const close of [false, true]) {
      let launches = 0;
      const ready = session("created-retry-0001");
      const harness = await bootApp({
        permission: "denied", initialSessions: [], suffix: `creation-open-retry-${close}`,
        creationResponse: async (path, init) => Response.json(path.endsWith("options") ? choices
          : init.method === "POST" ? { operationId, state: "accepted" }
            : { operationId, state: "ready", updatedAt: new Date().toISOString(), session: { instanceId: ready.instanceId, generation: 1 } }),
        launchResponse: async () => ++launches === 1 ? new Response(null, { status: 503 }) : Response.json({
          generation: 1, mode: "control", capability: ["CREATION", "CANARY", "0000000000000000"].join("__"),
        }),
      });
      await open(harness);
      seed(harness, "SYNTHETIC_RETRY_DRAFT");
      harness.setList(2, [ready]);
      click(harness, "Create and open Control");
      await settleUntil(() => launches === 1 && harness.elements.trayHost.dataset.panel === "creation-terminal", 200);
      if (close) {
        currentPanel(harness).querySelector(".tray-leading")!.dispatchEvent(new Event("click"));
        harness.window.runTimersWithDelay(350);
        document.querySelector("#new-session")!.dispatchEvent(new Event("click"));
      }
      click(harness, "Check creation");
      await settleUntil(() => harness.embedCalls.length === 1, 200);
      expect(harness.embedCalls[0]!.takeInitialPromptDraft?.()).toBe(close ? undefined : "SYNTHETIC_RETRY_DRAFT");
      expect(harness.fetchPaths.filter(path => path === "/api/v1/session-creations")).toHaveLength(1);
      harness.window.dispatchEvent(new Event("pagehide"));
    }
  });

  test("readable creation authorization loss clears the source and stops tracking", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [session("creation-forbidden-01")], suffix: "creation-forbidden",
      creationResponse: async (path, init) => path.endsWith("options") ? Response.json(choices)
        : init.method === "POST" ? Response.json({ operationId, state: "accepted" }) : new Response(null, { status: 403 }),
    });
    await open(harness);
    seed(harness, "SYNTHETIC_REVOKED_DRAFT");
    click(harness, "Create and open Control");
    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "unauthorized", 100);
    expect(harness.elements.trayHost.open).toBeFalse();
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(0);
    expect(harness.launchRequests).toHaveLength(0);
    expect(harness.pendingDelays()).not.toContain(1_000);
    expect(JSON.stringify([...harness.localStorage.values])).not.toContain("SYNTHETIC_REVOKED_DRAFT");
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("council476: creation denial invalidates the pre-denial stream and observation", async () => {
    const oldSession = session("creation-denied-stream");
    const harness = await bootApp({
      permission: "denied", initialSessions: [oldSession], suffix: "creation-denied-old-stream",
      creationResponse: async (path, init) => path.endsWith("options") ? Response.json(choices)
        : init.method === "POST" ? Response.json({ operationId, state: "accepted" }) : new Response(null, { status: 403 }),
    });
    const oldStream = FakeEventSource.instances.at(-1)!;
    await open(harness);
    click(harness, "Create and open Control");
    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "unauthorized", 100);
    oldStream.emit("session_upsert", { type: "session_upsert", revision: 99, session: oldSession });
    oldStream.emit("keepalive", {});
    oldStream.onerror?.();
    expect(harness.elements.statusBanner.dataset.kind).toBe("unauthorized");
    expect(oldStream.closed).toBeTrue();
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(0);
    harness.setOnline(false);
    harness.window.dispatchEvent(new Event("offline"));
    expect(harness.elements.statusBanner.textContent).toContain("The previous session list was withdrawn.");
    harness.window.dispatchEvent(new Event("pagehide"));
  });
});

describe("dashboard attention and notifications", () => {
  test("first-run writes only bounded step/timestamp records, resumes, and persists native Back and skip", async () => {
    const storage = new FakeStorage();
    const options = { permission: "denied" as const, firstRun: true, storage, initialSessions: [session("intro-session-0001")] };
    const first = await bootApp({ ...options, suffix: "first-run-fresh" });
    const host = first.elements.trayHost;
    expect(host.dataset.panel).toBe("first-run-connected");
    expect(host.querySelector(".first-run-copy")?.textContent).toBe("This phone is on your tailnet. 1 live session is listed across the checked hosts.");
    expect(host.querySelector(".tray-leading")?.getAttribute("aria-label")).toBe("Skip introduction");
    expect(first.permissionRequests.count).toBe(0);
    expect(first.launchRequests).toEqual([]);
    host.querySelector(".first-run-next")?.dispatchEvent(new Event("click"));
    expect(host.dataset.panel).toBe("first-run-alerts");
    const record = JSON.parse(storage.getItem("omp.sessions.first-run.v1")!);
    expect(record).toEqual({ version: 1, step: "alerts", updatedAt: expect.any(String) });
    expect(new Date(record.updatedAt).toISOString()).toBe(record.updatedAt);
    expect(storage.getItem("omp.sessions.first-run.v1")!.length).toBeLessThanOrEqual(128);

    const resumed = await bootApp({ ...options, suffix: "first-run-resumed" });
    expect(resumed.elements.trayHost.dataset.panel).toBe("first-run-alerts");
    resumed.elements.trayHost.querySelector(".first-run-not-now")?.dispatchEvent(new Event("click"));
    expect(JSON.parse(storage.getItem("omp.sessions.first-run.v1")!).step).toBe("modes");
    resumed.elements.trayHost.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(resumed.elements.trayHost.dataset.panel).toBe("first-run-alerts");
    expect(JSON.parse(storage.getItem("omp.sessions.first-run.v1")!).step).toBe("alerts");
    resumed.elements.trayHost.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(resumed.elements.trayHost.dataset.panel).toBe("first-run-connected");
    expect(storage.getItem("omp.sessions.first-run.v1")).toBeNull();
    resumed.elements.trayHost.dispatchEvent(new Event("cancel", { cancelable: true }));
    expect(JSON.parse(storage.getItem("omp.sessions.first-run.v1")!).step).toBe("done");
    resumed.window.runTimersWithDelay(350);
    const done = await bootApp({ ...options, suffix: "first-run-done" });
    expect(done.elements.trayHost.open).toBeFalse();
  });

  test("first-run treats corrupt, oversized, unsupported and extra-field records as done", async () => {
    for (const [index, value] of [
      "{", "null", "[]", "x".repeat(129),
      JSON.stringify({ version: 2, step: "alerts", updatedAt: "2026-10-24T00:00:00.000Z" }),
      JSON.stringify({ version: 1, step: "connected", updatedAt: "2026-10-24T00:00:00.000Z" }),
      JSON.stringify({ version: 1, step: ["alerts"], updatedAt: "2026-10-24T00:00:00.000Z" }),
      JSON.stringify({ version: 1, step: "alerts", updatedAt: "invalid" }),
      JSON.stringify({ version: 1, step: "alerts", updatedAt: "2026-02-30T00:00:00.000Z" }),
      JSON.stringify({ version: 1, step: "alerts", updatedAt: "2026-10-24T00:00:00.000Z", instanceId: "not-allowed" }),
    ].entries()) {
      const storage = new FakeStorage();
      storage.setItem("omp.sessions.first-run.v1", value);
      const harness = await bootApp({ permission: "denied", firstRun: true, storage, initialSessions: [], suffix: `first-run-corrupt-${index}` });
      expect(harness.elements.trayHost.open).toBeFalse();
      expect(storage.getItem("omp.sessions.first-run.v1")).toBe(value);
    }
  });

  test("all-clear arrival is consumed once for same-scope queue clearance, including held and ended requests", async () => {
    const waiting = session("arrival-session-0001", { inputRequired: true });
    const working = session(waiting.instanceId);
    const harness = await bootApp({ permission: "denied", initialSessions: [working], suffix: "arrival-gate",
      clientConfig: { version: 1, local: { id: "local", label: "Home", origin: "https://sessions.example" }, targets: [], speech: { browserRecognition: false } },
    });
    const arrived = (): string | undefined => harness.elements.sessionList.querySelector(".all-clear-summary")?.dataset.arrived;
    expect(arrived()).toBeUndefined();
    const fakeDocument = globalThis.document as unknown as Record<string, unknown>;
    class FakeViewTransition { get types(): Set<string> { return new Set(); } }
    Object.defineProperty(globalThis, "ViewTransition", { configurable: true, value: FakeViewTransition });
    fakeDocument.startViewTransition = (options: { update: () => void }) => {
      options.update();
      return { ready: Promise.resolve(), finished: Promise.resolve(), updateCallbackDone: Promise.resolve() };
    };
    let revision = 1;
    const upsert = (value: SessionMetadata): void => harness.emit("session_upsert", { type: "session_upsert", revision: ++revision, session: value });
    try {
      upsert(waiting);
      upsert(working);
      expect(arrived()).toBe("true");
      upsert({ ...working, lastSeenAt: "2026-07-21T10:06:00.000Z" });
      expect(arrived()).toBeUndefined();
      upsert(waiting);
      openHeroOptions(harness)?.dispatchEvent(new Event("click"));
      harness.window.runTimersWithDelay(350);
      expect(harness.elements.sessionList.querySelector(".held-row")).not.toBeNull();
      upsert(working);
      expect(arrived()).toBe("true");
      // Changing scope while the queue disappears is not an answered-request arrival.
      upsert(waiting);
      harness.elements.hostPicker.value = "local\0https://sessions.example";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      expect(arrived()).toBeUndefined();
      upsert(working);
      expect(arrived()).toBe("true");
      harness.elements.hostPicker.value = "all";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      expect(arrived()).toBeUndefined();
      upsert(waiting);
      harness.emit("session_remove", { type: "session_remove", revision: ++revision, instanceId: waiting.instanceId, generation: 1 });
      expect(arrived()).toBe("true");
      upsert(waiting);
      harness.setVisibility("hidden");
      upsert(working);
      expect(arrived()).toBeUndefined();
    } finally {
      delete fakeDocument.startViewTransition;
      delete (globalThis as Record<string, unknown>).ViewTransition;
    }
  });

  test("switching from an all-hosts queue to an already-clear host never arrives", async () => {
    const harness = await bootApp({
      permission: "denied", suffix: "arrival-scope",
      initialSessions: [session("arrival-local-0001")],
      remoteSessions: [session("arrival-remote-0001", { inputRequired: true })],
      clientConfig: {
        version: 1, local: { id: "local", label: "Home", origin: "https://sessions.example" },
        targets: [{ id: "remote", label: "Remote", origin: "https://remote.example" }],
        speech: { browserRecognition: false },
      },
    });
    await settleUntil(() => harness.elements.sessionList.querySelector(".queue-hero") !== null, 100);
    const fakeDocument = globalThis.document as unknown as Record<string, unknown>;
    class FakeViewTransition { get types(): Set<string> { return new Set(); } }
    Object.defineProperty(globalThis, "ViewTransition", { configurable: true, value: FakeViewTransition });
    const calls: string[] = [];
    fakeDocument.startViewTransition = (options: { update: () => void; types: string[] }) => {
      calls.push(...options.types);
      options.update();
      return { ready: Promise.resolve(), finished: Promise.resolve(), updateCallbackDone: Promise.resolve() };
    };
    try {
      harness.elements.hostPicker.value = "local\0https://sessions.example";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      expect(calls).toEqual(["list"]);
      expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("All clear");
      expect(harness.elements.sessionList.querySelector(".all-clear-summary")?.dataset.arrived).toBeUndefined();
    } finally {
      delete fakeDocument.startViewTransition;
      delete (globalThis as Record<string, unknown>).ViewTransition;
    }
  });

  test("renders the boolean-only triage queue without prompting or notifying on the initial list", async () => {
    const harness = await bootApp({
      permission: "default",
      suffix: "initial-attention",
      initialSessions: [
        session("ordinary-newest-0003", { startedAt: "2026-07-21T12:00:00.000Z" }),
        session("attention-viewonly-002", {
          startedAt: "2026-07-21T09:00:00.000Z",
          canControl: false,
          inputRequired: true,
        }),
        session("attention-control-0001", { inputRequired: true }),
      ],
    });

    expect(harness.elements.directoryTitle.textContent).toBe("Needs you");
    expect(harness.elements.directoryCount.textContent).toBe("2 waiting");
    expect(harness.elements.directoryCount.className).toContain("count-pill-waiting");
    const hero = harness.elements.sessionList.querySelector(".queue-hero");
    expect(hero?.querySelector("h2")?.textContent).toBe("attention-control-0001");
    expect(hero?.querySelector(".ask-preview")?.textContent).toBe("Waiting for your input");
    expect(hero?.querySelector(".action-request")?.textContent).toBe("Open request");
    expect(hero?.querySelector(".hero-options")?.textContent).toBe("Options");
    hero?.querySelector(".hero-options")?.dispatchEvent(new Event("click"));
    expect(harness.elements.trayHost.querySelectorAll(".tray-choice").map(action => action.textContent)).toEqual([
      "Hold for desk", "View transcript",
    ]);
    const waitingRows = harness.elements.sessionList.querySelectorAll(".queue-row");
    expect(waitingRows.map(row => row.querySelector(".row-title")?.textContent)).toEqual([
      "attention-viewonly-002",
    ]);
    expect(waitingRows[0]?.getAttribute("aria-label")).toBe("View attention-viewonly-002");
    expect(
      harness.elements.sessionList.querySelectorAll(".working-row").map(
        row => row.querySelector(".row-title")?.textContent,
      ),
    ).toEqual(["ordinary-newest-0003"]);
    expect(harness.elements.sessionList.querySelector(".attention")).toBeNull();
    expect(harness.permissionRequests.count).toBe(0);
    expect(harness.workerMessages).toEqual([
      { type: "omp-notification-support-request", version: 2 },
      { type: "omp-notification-support-request", version: 3 },
    ]);
    expect(harness.elements.notificationButton.textContent).toBe("Enable background alerts");
    expect(harness.elements.notificationButton.dataset.state).toBe("idle");
    expect(harness.elements.notificationDisclosure.hidden).toBeFalse();
  });

  test("renders the exact all-clear resting state", async () => {
    const harness = await bootApp({
      permission: "denied",
      suffix: "all-clear",
      initialSessions: [
        session("working-session-0001", { startedAt: "2026-07-21T10:00:00.000Z" }),
        session("working-session-0002", { startedAt: "2026-07-21T11:00:00.000Z" }),
      ],
    });

    expect(harness.elements.directoryTitle.textContent).toBe("Sessions");
    expect(harness.elements.directoryCount.textContent).toBe("Live · 2");
    expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("All clear");
    // Blocked alerts must not promise a ping; the hint chip routes to Settings instead.
    expect(harness.elements.sessionList.querySelector(".all-clear-copy")?.textContent).toBe(
      "Nothing needs you.",
    );
    expect(harness.elements.sessionList.querySelector(".alerts-hint")?.textContent).toBe(
      "Alerts blocked · Settings",
    );
    expect(
      harness.elements.sessionList
        .querySelectorAll(".working-row")
        .map(row => row.querySelector(".row-title")?.textContent),
    ).toEqual(["working-session-0002", "working-session-0001"]);
    const firstWorking = harness.elements.sessionList.querySelector(".working-row");
    expect(firstWorking?.querySelector(".session-tile")?.dataset.state).toBe("unknown");
    expect(firstWorking?.querySelector(".tile-monogram")?.textContent).toBe("W");
    expect(
      firstWorking?.querySelector(".row-meta")?.querySelectorAll(".fact").map(fact => [fact.className, fact.textContent]),
    ).toEqual([
      ["fact working-context", "project"],
      ["fact session-activity", "Activity unknown"],
      ["fact row-time", expect.stringMatching(/^up \d+d/u)],
      ["fact working-model", "model"],
    ]);
    const hide = harness.elements.sessionList.querySelector(".dismiss-session");
    expect(hide?.querySelector("svg")).not.toBeNull();
    expect(hide?.textContent).toBe("");
    expect(hide?.getAttribute("aria-label")).toBe("Hide working-session-0002 on this device");
  });

  test("lifts a leading Nerd Font icon into the tile and keeps icons out of spoken names", async () => {
    const iconTitle = "\u{F04E6} SYNC: fix the \u{E0B0} catalogue parsing";
    const minutesAgo = (minutes: number): string => new Date(Date.now() - minutes * 60_000).toISOString();
    const harness = await bootApp({
      permission: "denied",
      suffix: "tile-icons",
      initialSessions: [
        session("tile-icons-0001", { title: iconTitle, busy: true, startedAt: minutesAgo(5) }),
        session("tile-icons-0002", { title: "omp-session-gateway", cwdLabel: "omp-session-gateway", busy: false, startedAt: minutesAgo((3 * 24 + 4) * 60 + 7) }),
      ],
    });
    const [iconRow, plainRow] = harness.elements.sessionList.querySelectorAll(".working-row");
    const iconTile = iconRow?.querySelector(".session-tile");
    expect(iconTile?.querySelector(".glyph")?.textContent).toBe("\u{F04E6}");
    expect(iconTile?.getAttribute("aria-hidden")).toBe("true");
    expect(iconTile?.dataset.state).toBe("working");
    const title = iconRow?.querySelector(".row-title");
    expect(title?.textContent).toBe("SYNC: fix the \u{E0B0}catalogue parsing");
    expect(title?.querySelector(".glyph")?.textContent).toBe("\u{E0B0}");
    expect(iconRow?.getAttribute("aria-label")).toBe("View SYNC: fix the catalogue parsing");
    expect(harness.elements.sessionList.querySelector(".dismiss-session")?.getAttribute("aria-label")).toBe(
      "Hide SYNC: fix the catalogue parsing on this device",
    );
    expect(iconRow?.querySelector(".row-meta")?.querySelectorAll(".fact").map(fact => fact.textContent)).toEqual(["project", "Working", "up 5m", "model"]);
    // A title that already names the project does not repeat it; days replace long hour counts.
    expect(plainRow?.querySelector(".tile-monogram")?.textContent).toBe("O");
    expect(plainRow?.querySelector(".session-tile")?.dataset.state).toBe("idle");
    expect(plainRow?.querySelector(".row-meta")?.querySelectorAll(".fact").map(fact => fact.textContent)).toEqual(["Idle", "up 3d 4h", "model"]);
  });

  test("bounds a host-controlled icon run to one tile cell and keeps icon-only labels out of spoken names", async () => {
    const run = "\u{F04E6}".repeat(64);
    const harness = await bootApp({
      permission: "denied",
      suffix: "icon-runs",
      initialSessions: [
        session("icon-runs-0001", { title: `${run} Flooded`, startedAt: "2026-07-21T12:00:00.000Z" }),
        session("icon-runs-0002", { title: "\u{F011C}", cwdLabel: "\u{F0493} tools", startedAt: "2026-07-21T11:00:00.000Z" }),
      ],
    });
    const [flooded, iconsOnly] = harness.elements.sessionList.querySelectorAll(".working-row");
    expect(flooded?.querySelector(".session-tile")?.querySelector(".glyph")?.textContent).toBe("\u{F04E6}");
    expect(flooded?.querySelector(".row-title")?.textContent).toBe("Flooded");
    expect(flooded?.getAttribute("aria-label")).toBe("View Flooded");
    expect(iconsOnly?.querySelector(".session-tile")?.querySelector(".glyph")?.textContent).toBe("\u{F011C}");
    expect(iconsOnly?.querySelector(".row-title")?.textContent).toBe("tools");
    expect(iconsOnly?.getAttribute("aria-label")).toBe("View tools");
    expect(harness.elements.sessionList.querySelectorAll(".dismiss-session")[1]?.getAttribute("aria-label")).toBe("Hide tools on this device");
  });

  test("animates only genuine list changes and user actions, never routine refreshes or hidden pages", async () => {
    const first = session("motion-gate-0001", { busy: true, startedAt: "2026-07-21T11:00:00.000Z" });
    const second = session("motion-gate-0002", { busy: true, startedAt: "2026-07-21T10:00:00.000Z" });
    const harness = await bootApp({ permission: "denied", suffix: "motion-gate", initialSessions: [first, second] });
    const calls: string[] = [];
    const fakeDocument = globalThis.document as unknown as Record<string, unknown>;
    class FakeViewTransition {
      get types(): Set<string> { return new Set(); }
    }
    Object.defineProperty(globalThis, "ViewTransition", { configurable: true, value: FakeViewTransition });
    fakeDocument.startViewTransition = (options: { update: () => void; types: readonly string[] }) => {
      calls.push(options.types.join());
      options.update();
      return { ready: Promise.resolve(), finished: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition(): void {} };
    };
    try {
      // Routine refresh: only lastSeenAt moved.
      harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: { ...first, lastSeenAt: "2026-07-21T10:05:00.000Z" } });
      expect(calls).toEqual([]);
      // Genuine state change: Working → Idle.
      harness.emit("session_upsert", { type: "session_upsert", revision: 3, session: { ...first, busy: false } });
      expect(calls).toEqual(["list"]);
      const rows = harness.elements.sessionList.querySelectorAll(".working-row-frame");
      expect(rows.map(row => row.style.getPropertyValue("view-transition-class"))).toEqual(["omp-row", "omp-row"]);
      const names = rows.map(row => row.style.getPropertyValue("view-transition-name"));
      expect(new Set(names).size).toBe(2);
      // User action: Hide, then Undo; the row keeps the same opaque name across both.
      harness.elements.sessionList.querySelector(".dismiss-session")?.dispatchEvent(new Event("click"));
      expect(calls).toEqual(["list", "list"]);
      harness.elements.undoButton.dispatchEvent(new Event("click"));
      expect(calls).toEqual(["list", "list", "list"]);
      const restored = harness.elements.sessionList.querySelectorAll(".working-row-frame");
      expect(restored.map(row => row.style.getPropertyValue("view-transition-name"))).toEqual(names);
      // Group change: the first session asks for input and becomes the hero.
      harness.emit("session_upsert", { type: "session_upsert", revision: 4, session: session(first.instanceId, { ...first, busy: false, inputRequired: true }) });
      expect(calls).toEqual(["list", "list", "list", "list"]);
      expect(harness.elements.sessionList.querySelector(".queue-hero")?.style.getPropertyValue("view-transition-class")).toBe("omp-row");
      // Hidden page: the same kind of change renders without motion.
      harness.setVisibility("hidden");
      harness.emit("session_upsert", { type: "session_upsert", revision: 5, session: { ...second, busy: false } });
      expect(calls).toHaveLength(4);
      expect(harness.elements.sessionList.querySelector(".working-row-frame")?.querySelector(".session-tile")?.dataset.state).toBe("idle");
    } finally {
      delete fakeDocument.startViewTransition;
      delete (globalThis as Record<string, unknown>).ViewTransition;
    }
  });

  test("shows host facts only while several hosts are in view", async () => {
    const single = await bootApp({
      permission: "denied",
      suffix: "host-facts-single",
      initialSessions: [session("host-facts-0001")],
    });
    expect(single.elements.sessionList.querySelector(".host-label")).toBeNull();
    const fleet = await bootApp({
      permission: "denied",
      suffix: "host-facts-fleet",
      initialSessions: [session("host-facts-0002")],
      clientConfig: {
        version: 1,
        local: { id: "local", label: "Home", origin: "https://sessions.example" },
        targets: [{ id: "remote", label: "Remote", origin: "https://remote.example" }],
        speech: { browserRecognition: false },
      },
    });
    await settleUntil(() => fleet.elements.sessionList.querySelector(".host-label") !== null, 100);
    const facts = fleet.elements.sessionList.querySelector(".row-meta")?.querySelectorAll(".fact").map(fact => fact.textContent);
    expect(facts).toEqual(["Home", "project", "Activity unknown", expect.stringMatching(/^up /u), "model"]);
    fleet.setVisibility("hidden");
  });

  test("shows the empty state instead of a zero-count all-clear when nothing is live", async () => {
    const harness = await bootApp({
      permission: "denied",
      suffix: "empty-directory",
      initialSessions: [],
    });

    expect(harness.elements.emptyState.hidden).toBeFalse();
    expect(harness.elements.directoryTitle.textContent).toBe("Sessions");
    expect(harness.elements.directoryCount.hidden).toBeTrue();
    expect(harness.elements.sessionList.querySelector(".all-clear-title")).toBeNull();

    harness.emit("session_upsert", {
      type: "session_upsert",
      revision: 2,
      session: session("empty-then-live-0001"),
    });
    expect(harness.elements.emptyState.hidden).toBeTrue();
    expect(harness.elements.directoryCount.hidden).toBeFalse();

    harness.emit("session_remove", {
      type: "session_remove",
      revision: 3,
      instanceId: "empty-then-live-0001",
      generation: 1,
    });
    expect(harness.elements.emptyState.hidden).toBeFalse();
    expect(harness.elements.directoryCount.hidden).toBeTrue();
  });

  test("unknown alerts keep normal empty guidance without allowing All clear until checking settles", async () => {
    const support = Promise.withResolvers<unknown>();
    const quiet = session("checking-empty-quiet");
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, initialSessions: [], suffix: "checking-empty-guidance",
      workerReply: () => support.promise,
      beforeNotificationReady: async () => {
        try {
          await settleUntil(() => FakeEventSource.instances.length === 1, 100);
          const page = document as unknown as FakeDocument;
          const empty = page.querySelector("#empty-state")!;
          const list = page.querySelector("#session-list")!;
          expect(page.querySelector("#notify")!.textContent).toBe("Checking background alerts…");
          expect(empty.hidden).toBeFalse();
          expect(empty.dataset.state).toBe("empty");
          expect(empty.querySelector(".empty-state-detail")).toBeNull();
          FakeEventSource.instances[0]!.emit("session_upsert", { type: "session_upsert", revision: 2, session: quiet });
          expect(list.querySelector(".all-clear-title")?.textContent).not.toBe("All clear");
          FakeEventSource.instances[0]!.emit("session_remove", {
            type: "session_remove", revision: 3, instanceId: quiet.instanceId, generation: quiet.generation,
          });
          expect(empty.dataset.state).toBe("empty");
        } finally { support.resolve({ type: "omp-notification-support-response", version: 2 }); }
      },
    });
    try {
      expect(harness.elements.emptyState.dataset.state).toBe("empty");
      expect(harness.elements.emptyState.querySelector(".empty-state-detail")).toBeNull();
      harness.emit("session_upsert", { type: "session_upsert", revision: 4, session: quiet });
      expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("All clear");
    } finally { harness.setVisibility("hidden"); }
  });

  test("activity samples distinguish working, idle, and unknown across metadata updates", async () => {
    const base = session("activity-samples-0001", { busy: true });
    const harness = await bootApp({
      permission: "denied", suffix: "activity-samples", initialSessions: [base],
    });
    const activity = (): string | null | undefined =>
      harness.elements.sessionList.querySelector(".session-activity")?.textContent;
    expect(activity()).toContain("Working");
    harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: { ...base, busy: false } });
    expect(activity()).toContain("Idle");
    harness.emit("session_upsert", { type: "session_upsert", revision: 3, session: session(base.instanceId) });
    expect(activity()).toContain("Activity unknown");
    expect(harness.elements.directoryCount.textContent).toBe("Live · 1");
    expect(harness.fetchPaths.some(path => path.endsWith("/launch"))).toBeFalse();
  });

  test("scrubs malformed notification routes before any fetch without attempting a launch", async () => {
    const harness = await bootApp({
      permission: "denied",
      pathname: "/collab/attention-session-0001",
      search: "?request=short",
      suffix: "malformed-notification-route",
      initialSessions: [session("attention-session-0001", { inputRequired: true })],
    });
    expect(harness.fetchLocations.every(path => path === "/")).toBeTrue();
    expect(harness.replacedPaths).toEqual(["/"]);
    expect(harness.fetchPaths.some(path => path.endsWith("/launch"))).toBeFalse();
    expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
    harness.emit("keepalive", { type: "keepalive", revision: 1 });
    expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
  });

  test("a retired notification route scrubs to the directory and cannot launch a live session", async () => {
    const current = session("retired-route-instance-0001", { busy: false });
    const harness = await bootApp({
      permission: "denied",
      pathname: `/collab/${current.instanceId}`,
      search: `?activity=stopped&generation=${current.generation}`,
      suffix: "retired-notification-route",
      initialSessions: [current],
    });
    expect(harness.replacedPaths).toEqual(["/"]);
    expect(harness.fetchLocations.every(path => path === "/")).toBeTrue();
    expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
    expect(harness.elements.statusBanner.textContent).toContain("That notification changed or expired. Choose a current session.");
    expect(harness.launchRequests).toEqual([]);
  });

  test("rejects changed, gone, and unavailable requests without launching", async () => {
    const previous = session("attention-session-0001", { inputRequired: true });
    for (const [name, current] of [
      ["changed", { ...previous, generation: 2, ask: { ...previous.ask!, requestId: "attention-replacement-0001" } }],
      ["gone", undefined],
      ["unavailable", { ...previous, canControl: false }],
    ] as const) {
      const harness = await bootApp({
        permission: "denied",
        pathname: `/collab/${previous.instanceId}`,
        search: `?request=${previous.ask!.requestId}`,
        suffix: `stale-request-${name}`,
        initialSessions: current === undefined ? [] : [current],
      });
      expect(harness.fetchLocations.every(path => path === "/")).toBeTrue();
      expect(harness.fetchPaths.some(path => path.endsWith("/launch"))).toBeFalse();
      expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
      harness.emit("keepalive", { type: "keepalive", revision: 1 });
      expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
    }
  });

  test("scrubs stale notification routes and keeps their expired state visible", async () => {
    const harness = await bootApp({
      permission: "denied",
      pathname: "/collab/stale-attention-0001",
      search: "?request=stale-request-0001",
      suffix: "stale-attention-route",
      initialSessions: [],
      listResponse: async () => Response.json({ revision: 2, sessions: [] }),
    });

    expect(harness.replacedPaths).toEqual(["/"]);
    expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
    harness.emit("snapshot", { type: "snapshot", revision: 2, sessions: [] });
    expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
  });

  test("reloads an idle directory after an updated worker activates", async () => {
    const harness = await bootApp({
      permission: "denied",
      suffix: "worker-activation",
      initialSessions: [session("worker-update-0001")],
    });

    harness.activateWorker();
    expect(harness.reloads.count).toBe(0);
    harness.runTimers();
    expect(harness.reloads.count).toBe(1);
  });

  test("closes a silent SSE stream and resyncs without manual refresh", async () => {
    const base = session("liveness-session-001");
    const harness = await bootApp({
      permission: "denied",
      suffix: "sse-liveness",
      initialSessions: [base],
    });

    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    harness.expireEventLiveness();
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    expect(harness.elements.statusBanner.dataset.kind).toBe("gateway");
    expect(harness.elements.statusBanner.querySelector(".status-title")?.textContent).toBe(
      "Gateway unavailable",
    );
    expect(FakeEventSource.instances[0]?.closed).toBeTrue();

    harness.setList(2, [base]);
    harness.runTimers();
    await settleUntil(() => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length === 2);
    await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 1);
    await settleUntil(() => FakeEventSource.instances.length === 2);
    expect(harness.elements.statusBanner.hidden).toBe(true);
  });
  test("recovers through the native event stream when browser timers are lost", async () => {
    const base = session("native-reconnect-0001");
    const recovered = session("native-reconnect-0001", { title: "Recovered natively" });
    const harness = await bootApp({
      permission: "denied",
      suffix: "native-eventsource-reconnect",
      initialSessions: [base],
    });
    const source = FakeEventSource.instances[0];
    if (source === undefined) throw new Error("missing initial event stream");

    harness.disconnectEvents();
    expect(source.closed).toBeFalse();

    source.onopen?.();
    source.emit("snapshot", { type: "snapshot", revision: 2, sessions: [recovered] });
    await settleUntil(() => harness.elements.statusBanner.hidden);

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(harness.elements.sessionList.querySelector(".row-title")?.textContent).toBe(
      "Recovered natively",
    );
  });



  test("keeps the last directory while distinguishing device and tailnet outages", async () => {
    const offlineBase = session("offline-session-0001");
    const offline = await bootApp({
      permission: "denied",
      suffix: "phone-offline",
      initialSessions: [offlineBase],
    });
    offline.setOnline(false);
    offline.window.dispatchEvent(new Event("offline"));
    expect(offline.elements.statusBanner.dataset.kind).toBe("offline");
    expect(offline.elements.statusBanner.querySelector(".status-title")?.textContent).toBe(
      "You're offline",
    );
    expect(offline.elements.statusBanner.querySelector(".status-detail")?.textContent).toContain(
      "Showing the list as of",
    );
    expect(offline.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);

    const tailnetBase = session("tailnet-session-0001");
    const tailnet = await bootApp({
      permission: "denied",
      suffix: "tailnet-offline",
      initialSessions: [tailnetBase],
    });
    tailnet.failNextListRequest();
    tailnet.disconnectEvents();
    tailnet.runTimers();
    await settleUntil(() => tailnet.elements.statusBanner.dataset.kind === "tailnet");
    expect(tailnet.elements.statusBanner.querySelector(".status-title")?.textContent).toBe(
      "Tailnet unreachable",
    );
    expect(tailnet.elements.statusBanner.querySelector(".status-detail")?.textContent).toBe(
      "This device is online, but your tailnet isn't answering. Check that Tailscale is connected.",
    );
    expect(tailnet.elements.statusBanner.querySelector(".status-freshness")?.textContent).toContain(
      "list as of",
    );
    expect(tailnet.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
  });

  test("releases the directory stream when the hidden page freezes and rebuilds it on return", async () => {
    const base = session("frozen-directory-0001");
    const harness = await bootApp({ permission: "denied", suffix: "frozen-directory", initialSessions: [base] });
    const source = FakeEventSource.instances.at(-1);
    if (source === undefined) throw new Error("missing event source");
    const listReads = (): number => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length;
    const readsBeforeFreeze = listReads();

    // A short app switch keeps the stream.
    harness.setVisibility("hidden");
    expect(source.closed).toBeFalse();

    harness.freeze();
    expect(source.closed).toBeTrue();
    expect(harness.pendingDelays()).toEqual([]);
    expect(harness.elements.statusBanner.hidden).toBeTrue();
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);

    harness.setVisibility("visible");
    await settleUntil(() => FakeEventSource.instances.at(-1) !== source);
    expect(listReads()).toBe(readsBeforeFreeze + 1);
    expect(FakeEventSource.instances.at(-1)?.closed).toBeFalse();
  });

  test("offers local browser recovery help only after a prolonged visible outage", async () => {
    const base = session("prolonged-outage-001");
    const harness = await bootApp({
      permission: "denied",
      suffix: "prolonged-outage",
      initialSessions: [base],
    });

    harness.failNextListRequest();
    harness.disconnectEvents();
    harness.runTimers();
    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "tailnet");
    expect(harness.elements.statusBanner.querySelector(".status-guidance")).toBeNull();

    harness.setVisibility("hidden");
    harness.advanceClock(45_000);
    harness.failNextListRequest();
    harness.setVisibility("visible");
    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "tailnet");
    expect(harness.elements.statusBanner.querySelector(".status-guidance")).toBeNull();

    harness.advanceClock(45_000);
    harness.failNextListRequest();
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.elements.statusBanner.querySelector(".status-guidance") !== null);
    expect(harness.elements.statusBanner.children).toHaveLength(1);
    expect(harness.elements.statusBanner.querySelector(".status-guidance")?.textContent).toContain(
      "The browser may be stuck after sleep or a network change",
    );
    const troubleshooting = harness.elements.statusBanner
      .querySelectorAll(".status-action")
      .find(element => element.tagName === "button" && element.textContent === "Troubleshooting");
    troubleshooting?.dispatchEvent(new Event("click"));
    expect(harness.elements.trayHost.open).toBeTrue();

    harness.setList(2, [base]);
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.elements.statusBanner.hidden);
    expect(harness.elements.statusBanner.querySelector(".status-guidance")).toBeNull();
    harness.window.runTimersWithDelay(350);
    expect(harness.elements.trayHost.open).toBeFalse();
  });
  test("times out a hung snapshot and keeps retrying automatically", async () => {
    const base = session("snapshot-timeout-001");
    const harness = await bootApp({
      permission: "denied",
      suffix: "snapshot-timeout",
      initialSessions: [base],
    });

    harness.hangNextListRequest();
    harness.disconnectEvents();
    harness.runTimers();
    await settleUntil(() => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length === 2);

    expect(harness.pendingDelays()).toContain(20_000);
    harness.runTimers();

    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "desktop");
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    expect(harness.elements.statusBanner.querySelector(".status-title")?.textContent).toBe(
      "Desktop unreachable",
    );

    harness.setList(2, [base]);
    harness.runTimers();
    await settleUntil(() => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length === 3);
    await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 1);
    expect(harness.elements.statusBanner.hidden).toBe(true);
  });
  test("backs off repeated visible network failures instead of churning connections", async () => {
    const nativeRandom = Math.random;
    Math.random = () => 0.999;
    try {
      const base = session("network-backoff-0001");
      const harness = await bootApp({
        permission: "denied",
        suffix: "network-backoff",
        initialSessions: [base],
      });
      const snapshots = (): number => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length;
      const retryDelays: number[] = [];

      harness.disconnectEvents();
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await settleUntil(() => harness.pendingDelays().some(delay => delay < 45_000));
        retryDelays.push(Math.min(...harness.pendingDelays().filter(delay => delay < 45_000)));
        harness.failNextListRequest();
        harness.runTimers();
        await settleUntil(() => snapshots() === attempt + 2);
      }

      expect(retryDelays).toEqual([999, 1_999, 3_998, 7_996, 15_992]);
    } finally {
      Math.random = nativeRandom;
    }
  });

  test("creates and removes a persistent push subscription only after explicit user actions", async () => {
    const base = session("transition-session-001", { title: "PROMPT_CONTENT_CANARY" });
    const harness = await bootApp({
      permission: "default",
      permissionResult: "granted",
      suffix: "background-subscription",
      initialSessions: [base],
    });

    expect(harness.subscriptionRequests).toHaveLength(0);
    harness.elements.notificationButton.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.elements.notificationButton.textContent === "Disable background alerts");
    expect(harness.elements.notificationButton.dataset.state).toBe("enabled");
    expect(harness.elements.notificationButton.disabled).toBeFalse();
    expect(harness.permissionRequests.count).toBe(1);
    expect(harness.subscriptionCalls.subscribe).toBe(1);
    expect(harness.subscriptionRequests).toHaveLength(1);
    expect(JSON.stringify(harness.subscriptionRequests)).not.toContain("CONTENT_CANARY");

    harness.emit("session_upsert", {
      type: "session_upsert",
      revision: 2,
      session: session(base.instanceId, { ...base, inputRequired: true }),
    });
    harness.emit("session_upsert", {
      type: "session_upsert",
      revision: 3,
      session: { ...base, inputRequired: false },
    });
    await Promise.resolve();
    expect(harness.subscriptionRequests).toHaveLength(1);

    // The toggle lives in the Settings sheet and now disables in place.
    expect(harness.elements.notificationDetailOptions.hidden).toBeFalse();
    harness.elements.notificationButton.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.elements.notificationButton.textContent === "Enable background alerts");
    expect(harness.subscriptionCalls.unsubscribe).toBe(1);
    expect(harness.unsubscribeRequests).toEqual([
      { version: 2, endpoint: "https://push.example.test/send/browser-device" },
    ]);
  });

  // #274: no iPhone or iPad could enable background alerts. WebKit omits a null `expirationTime`
  // from `PushSubscription.toJSON()`, and the exact subscription check rejected that shape before
  // any request, so the new subscription was removed and the control read unavailable.
  test("enables background alerts when WebKit omits a null subscription expiration", async () => {
    const harness = await bootApp({
      permission: "default",
      permissionResult: "granted",
      webkitSubscriptionJson: true,
      suffix: "webkit-subscription",
      initialSessions: [session("webkit-session-001")],
    });

    harness.elements.notificationButton.dispatchEvent(new Event("click"));
    const settled = () => harness.elements.notificationButton.dataset.state;
    await settleUntil(() => settled() === "enabled" || settled() === "unavailable");
    expect(settled()).toBe("enabled");
    expect(harness.subscriptionCalls.unsubscribe).toBe(0);
    expect(harness.subscriptionRequests).toEqual([
      expect.objectContaining({ subscription: expect.objectContaining({ expirationTime: null }) }),
    ]);
  });

  test("restores an existing browser subscription without requesting permission again", async () => {
    const base = session("reconnect-session-001");
    const harness = await bootApp({
      permission: "granted",
      existingSubscription: true,
      suffix: "background-subscription-restore",
      initialSessions: [base],
    });

    expect(harness.elements.notificationButton.textContent).toBe("Disable background alerts");
    expect(harness.permissionRequests.count).toBe(0);
    expect(harness.subscriptionCalls.subscribe).toBe(0);
    expect(harness.subscriptionRequests).toHaveLength(1);

    harness.disconnectEvents();
    harness.setList(2, [session(base.instanceId, { ...base, inputRequired: true })]);
    harness.runTimers();
    await settleUntil(() => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length >= 2);
    expect(harness.subscriptionRequests).toHaveLength(1);
  });


  test("updates notification detail for the existing device subscription", async () => {
    const harness = await bootApp({
      permission: "granted",
      existingSubscription: true,
      suffix: "notification-detail",
      initialSessions: [session("notification-detail-0001")],
    });

    expect(harness.subscriptionRequests).toHaveLength(1);
    harness.elements.settingsButton.dispatchEvent(new Event("click"));
    expect(harness.elements.trayHost.open).toBeTrue();
    harness.elements.alertDetailButton.dispatchEvent(new Event("click"));
    expect(harness.elements.notificationDetailOptions.hidden).toBeFalse();
    const preview = harness.elements.notificationDetailInputs.find(input => input.value === "preview");
    expect(preview).toBeDefined();
    if (preview === undefined) throw new Error("missing preview detail input");
    for (const input of harness.elements.notificationDetailInputs) input.checked = input === preview;
    preview.dispatchEvent(new Event("change"));
    await settleUntil(() => harness.subscriptionRequests.length === 2);
    expect(harness.subscriptionRequests[1]).toMatchObject({
      version: 2,
      detailLevel: "preview",
    });
  });
  test("uses only bounded metadata bodies and fails closed for denied or invalid worker support", async () => {
    const denied = await bootApp({
      permission: "denied",
      suffix: "notifications-denied",
      initialSessions: [session("denied-session-0001")],
    });
    expect(denied.elements.notificationButton.textContent).toBe("Notifications blocked");
    expect(denied.elements.notificationButton.dataset.state).toBe("blocked");
    expect(denied.elements.notificationButton.disabled).toBeTrue();
    expect(denied.elements.notificationDisclosure.textContent).toContain("browser settings");
    denied.elements.notificationButton.dispatchEvent(new Event("click"));
    expect(denied.permissionRequests.count).toBe(0);

    const unavailable = await bootApp({
      permission: "default",
      workerResponse: { type: "omp-notification-support-response", version: 2, extra: true },
      suffix: "notifications-invalid-worker",
      initialSessions: [session("unavailable-session-01")],
    });
    expect(unavailable.elements.notificationButton.textContent).toBe("Background alerts unavailable");
    expect(unavailable.elements.notificationButton.dataset.state).toBe("unavailable");
    expect(unavailable.elements.notificationButton.disabled).toBeTrue();
  });

  test("rebuilds a frozen directory connection on resume instead of trusting the old one", async () => {
    const base = session("resume-session-00001");
    const harness = await bootApp({
      permission: "denied",
      suffix: "frozen-resume",
      initialSessions: [base],
    });
    const snapshots = (): number => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length;

    expect(FakeEventSource.instances).toHaveLength(1);
    expect(snapshots()).toBe(1);
    const frozen = FakeEventSource.instances[0];

    // #65's reproduction recipe: display off freezes the renderer, so no timer runs and the liveness
    // watchdog never fires, while wall-clock time passes and the stream silently dies. The
    // EventSource still reports open because nothing in the page ran to notice otherwise.
    harness.setVisibility("hidden");
    harness.advanceClock(45_000);
    harness.setList(2, [base]);
    harness.setVisibility("visible");

    // No timer is flushed anywhere below: resume alone has to produce the fresh connection.
    expect(frozen?.closed).toBeTrue();
    await settleUntil(() => FakeEventSource.instances.length === 2);
    await settleUntil(() => snapshots() === 2);
    expect(FakeEventSource.instances[1]?.closed).toBeFalse();
    expect(harness.elements.statusBanner.hidden).toBeTrue();
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
  });

  test("keeps a bounded retry pending when the phone reports offline and no online event follows", async () => {
    const base = session("offline-retry-000001");
    const harness = await bootApp({
      permission: "denied",
      suffix: "offline-retry",
      initialSessions: [base],
    });
    const snapshots = (): number => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length;

    expect(snapshots()).toBe(1);
    harness.setOnline(false);
    harness.window.dispatchEvent(new Event("offline"));
    expect(harness.elements.statusBanner.querySelector(".status-title")?.textContent).toBe(
      "You're offline",
    );

    // The offline state must carry its own way out: #65 measured `navigator.onLine` reporting true
    // through a total outage, so an `online` event is not a wake-up the page can count on. One
    // retry is pending, and it is scheduled inside the backoff ceiling.
    expect(harness.pendingDelays()).toHaveLength(1);
    expect(harness.pendingDelays()[0]).toBeLessThanOrEqual(4_000);

    harness.setOnline(true);
    harness.setList(2, [base]);
    harness.runTimers();
    await settleUntil(() => snapshots() === 2);
    await settleUntil(() => FakeEventSource.instances.length === 2);
    expect(harness.elements.statusBanner.hidden).toBeTrue();
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
  });

  test("counterexample: a failed first snapshot keeps its fault banner while its retry is pending", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [], initialListStatus: 503, suffix: "first-failure-pending",
    });
    expect(harness.elements.statusBanner.dataset.kind).toBe("desktop");
    const copy = harness.elements.statusBanner.textContent;
    harness.setList(2, []);
    harness.hangNextListRequest();
    const retryDelay = Math.min(...harness.pendingDelays().filter(delay => delay <= 4_000));
    harness.window.runTimersWithDelay(retryDelay);
    await settleUntil(() => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length === 2);
    expect(harness.elements.statusBanner.dataset.kind).toBe("desktop");
    expect(harness.elements.statusBanner.textContent).toBe(copy);
    expect(harness.elements.statusBanner.children).toHaveLength(1);
    harness.setVisibility("hidden");
    harness.freeze();
  });

  for (const freeze of [false, true]) {
    test(`council476: first-snapshot fault survives hide/show${freeze ? " and freeze" : ""}`, async () => {
      const harness = await bootApp({
        permission: "denied", initialSessions: [], initialListStatus: 503, suffix: `first-fault-visibility-${freeze}`,
      });
      harness.hangNextListRequest();
      harness.setVisibility("hidden");
      if (freeze) harness.freeze();
      harness.setVisibility("visible");
      await settleUntil(() => harness.fetchPaths.filter(path => path === "/api/v1/sessions").length === 2);
      expect(harness.elements.statusBanner.dataset.kind).toBe("desktop");
      expect(harness.elements.statusBanner.children).toHaveLength(1);
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  for (const via of ["launch", "probe"] as const) {
    test(`council476: local ${via} denial withdraws metadata and rejects pre-denial events`, async () => {
      const oldSession = session(`local-${via}-denied`);
      const harness = await bootApp({
        permission: "denied", initialSessions: [oldSession], suffix: `local-${via}-withdrawal`,
        ...(via === "launch" ? { launchResponse: async () => new Response(null, { status: 403 }) } : {}),
      });
      const oldStream = FakeEventSource.instances.at(-1)!;
      harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
      if (via === "probe") {
        await settleUntil(() => harness.embedCalls.length === 1, 100);
        harness.setList(2, [], 403);
        await harness.embedCalls[0]!.probeGateway!(new AbortController().signal);
      } else await settleUntil(() => harness.elements.statusBanner.dataset.kind === "unauthorized", 100);
      oldStream.emit("session_upsert", { type: "session_upsert", revision: 99, session: oldSession });
      oldStream.emit("keepalive", {});
      oldStream.onerror?.();
      expect(harness.elements.statusBanner.dataset.kind).toBe("unauthorized");
      expect(oldStream.closed).toBeTrue();
      expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(0);
      harness.setOnline(false);
      harness.window.dispatchEvent(new Event("offline"));
      expect(harness.elements.statusBanner.textContent).toContain("The previous session list was withdrawn.");
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  test("council476: a retained empty single-host observation keeps its clock in All hosts", async () => {
    const harness = await bootApp({ permission: "denied", initialSessions: [], suffix: "all-retained-empty" });
    harness.disconnectEvents();
    expect(harness.elements.emptyState.textContent).toContain("No sessions as of");
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("does not count offline time toward browser recovery guidance", async () => {
    const base = session("offline-guidance-001");
    const harness = await bootApp({
      permission: "denied",
      suffix: "offline-guidance",
      initialSessions: [base],
    });

    harness.setOnline(false);
    harness.window.dispatchEvent(new Event("offline"));
    harness.advanceClock(60_000);
    harness.setOnline(true);
    harness.failNextListRequest();
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "tailnet");
    expect(harness.elements.statusBanner.querySelector(".status-guidance")).toBeNull();
  });

  test("holds an ask locally, closes only its notification, and preserves FIFO across reload", async () => {
    const storage = new FakeStorage();
    const first = session("hold-first-session-0001", {
      inputRequired: true,
      ask: {
        requestId: "hold-first-request-0001",
        since: "2026-07-21T10:00:00.000Z",
      },
    });
    const second = session("hold-second-session-002", {
      inputRequired: true,
      ask: {
        requestId: "hold-second-request-002",
        since: "2026-07-21T10:01:00.000Z",
      },
    });
    const harness = await bootApp({
      permission: "denied",
      suffix: "hold-local",
      storage,
      initialSessions: [second, first],
    });
    const tag = `omp-attention-${first.instanceId}`;
    const matching = harness.addNotification(tag, { version: 2, type: "attention", instanceId: first.instanceId, requestId: first.ask?.requestId });
    const unrelatedRequest = harness.addNotification(tag, { version: 2, type: "attention", instanceId: first.instanceId, requestId: second.ask?.requestId });
    const unrelatedTag = harness.addNotification("omp-attention-unrelated-session", {
      requestId: first.ask?.requestId,
    });

    openHeroOptions(harness)?.dispatchEvent(new Event("click"));
    await settleUntil(() => matching.closed);

    expect(unrelatedRequest.closed).toBeFalse();
    expect(unrelatedTag.closed).toBeFalse();
    expect(harness.elements.directoryCount.textContent).toBe("2 waiting · 1 held");
    expect(harness.elements.sessionList.querySelector(".queue-hero")?.dataset.instanceId).toBe(
      second.instanceId,
    );
    expect(harness.elements.sessionList.querySelector(".held-row")?.dataset.instanceId).toBe(
      first.instanceId,
    );
    const stored = JSON.parse(storage.getItem("omp.sessions.held-asks.v2") ?? "null") as unknown;
    expect(stored).toEqual([
      {
        instanceId: first.instanceId,
        requestId: first.ask?.requestId,
        heldAt: expect.any(String),
        sourceId: "local",
        sourceOrigin: "https://sessions.example",
      },
    ]);
    expect(Object.keys((stored as Record<string, unknown>[])[0] ?? {}).sort()).toEqual([
      "heldAt",
      "instanceId",
      "requestId",
      "sourceId",
      "sourceOrigin",
    ]);

    const reloaded = await bootApp({
      permission: "denied",
      suffix: "hold-local-reload",
      storage,
      initialSessions: [first, second],
    });
    expect(reloaded.elements.sessionList.querySelector(".queue-hero")?.dataset.instanceId).toBe(
      second.instanceId,
    );
    reloaded.elements.sessionList.querySelector(".held-requeue")?.dispatchEvent(new Event("click"));
    expect(reloaded.elements.sessionList.querySelector(".queue-hero")?.dataset.instanceId).toBe(
      first.instanceId,
    );
    expect(storage.getItem("omp.sessions.held-asks.v2")).toBe("[]");
  });

  test("shows an all-held queue and forgets a hold when the exact ask changes", async () => {
    const first = session("all-held-session-0001", {
      inputRequired: true,
      ask: {
        requestId: "all-held-request-0001",
        since: "2026-07-21T10:00:00.000Z",
      },
    });
    const second = session("all-held-session-0002", {
      inputRequired: true,
      ask: {
        requestId: "all-held-request-0002",
        since: "2026-07-21T10:01:00.000Z",
      },
    });
    const harness = await bootApp({
      permission: "denied",
      suffix: "all-held-local",
      initialSessions: [first, second],
    });

    const staleFirstHold = openHeroOptions(harness);
    openHeroOptions(harness)?.dispatchEvent(new Event("click"));
    openHeroOptions(harness)?.dispatchEvent(new Event("click"));
    expect(harness.elements.directoryCount.textContent).toBe("2 waiting · 2 held");
    expect(harness.elements.sessionList.querySelector(".queue-hero")).toBeNull();
    expect(harness.elements.sessionList.querySelector(".all-held-summary")?.querySelector("strong")?.textContent).toBe(
      "Queue clear · 2 on hold — handle at desk",
    );
    expect(harness.elements.sessionList.querySelectorAll(".held-row")).toHaveLength(2);

    const replacement = session(first.instanceId, {
      generation: first.generation,
      inputRequired: true,
      ask: {
        requestId: "replacement-request-0001",
        since: "2026-07-21T10:00:30.000Z",
      },
    });
    harness.emit("session_upsert", {
      type: "session_upsert",
      revision: 2,
      session: replacement,
    });

    expect(harness.elements.directoryCount.textContent).toBe("2 waiting · 1 held");
    expect(harness.elements.sessionList.querySelector(".queue-hero")?.dataset.instanceId).toBe(
      first.instanceId,
    );
    expect(JSON.parse(harness.localStorage.getItem("omp.sessions.held-asks.v2") ?? "null")).toEqual([
      expect.objectContaining({
        instanceId: second.instanceId,
        requestId: second.ask?.requestId,
      }),
    ]);
    expect(staleFirstHold).not.toBeNull();
    staleFirstHold?.dispatchEvent(new Event("click"));
    expect(harness.elements.directoryCount.textContent).toBe("2 waiting · 1 held");
    expect(harness.elements.sessionList.querySelector(".queue-hero")?.dataset.instanceId).toBe(
      first.instanceId,
    );
  });

  test("dismisses only on this device with undo, expiry, and an explicit restore surface", async () => {
    const first = session("dismiss-session-00001", { title: "Dismiss One" });
    const second = session("dismiss-session-00002", { title: "Keep Two" });
    const harness = await bootApp({
      permission: "denied",
      suffix: "dismiss-local",
      initialSessions: [first, second],
    });
    const networkCalls = harness.fetchPaths.length;

    harness.elements.sessionList.querySelectorAll(".dismiss-session")[0]?.dispatchEvent(new Event("click"));
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    expect(harness.elements.directoryCount.textContent).toBe("Live · 2");
    expect(harness.elements.sessionList.querySelector(".all-clear-copy")?.textContent).toBe("Nothing needs you.");
    expect(!harness.elements.trayHost.open).toBeFalse();
    expect(harness.elements.undoCopy.querySelector(".undo-label")?.textContent).toBe("Hidden on this device");
    expect(harness.elements.undoCopy.querySelector(".undo-session-title")?.textContent).toBe("Dismiss One");
    expect(harness.elements.trayHost.querySelector(".tray-header")).toBeNull();
    expect(harness.elements.trayHost.querySelector(".tray-grip")?.hidden).toBeTrue();
    const stored = JSON.parse(
      harness.localStorage.getItem("omp.sessions.dismissed.v2") ?? "null",
    ) as Record<string, unknown>[];
    expect(stored).toEqual([
      {
        instanceId: first.instanceId,
        generation: first.generation,
        dismissedAt: expect.any(String),
        sourceId: "local",
        sourceOrigin: "https://sessions.example",
      },
    ]);
    expect(Object.keys(stored[0] ?? {}).sort()).toEqual([
      "dismissedAt",
      "generation",
      "instanceId",
      "sourceId",
      "sourceOrigin",
    ]);

    harness.elements.undoButton.dispatchEvent(new Event("click"));
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(2);
    expect(harness.localStorage.getItem("omp.sessions.dismissed.v2")).toBe("[]");

    harness.elements.sessionList.querySelectorAll(".dismiss-session")[0]?.dispatchEvent(new Event("click"));
    harness.runUndoTimer();
    expect(!harness.elements.trayHost.open).toBeTrue();
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    expect(harness.fetchPaths).toHaveLength(networkCalls);
    const restore = harness.elements.sessionList
      .querySelector(".dismissed-control")
      ?.querySelector("button");
    expect(
      harness.elements.sessionList.querySelector(".dismissed-control")?.querySelector("span")?.textContent,
    ).toBe("1 hidden on this device");
    expect(restore?.textContent).toBe("Show all");
    restore?.dispatchEvent(new Event("click"));
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(2);
    expect(harness.localStorage.getItem("omp.sessions.dismissed.v2")).toBe("[]");
  });

  test("scopes dismissals to one generation and never hides a later attention request", async () => {
    const storage = new FakeStorage();
    const initial = session("generation-dismiss-001", { title: "Generation one" });
    const firstPage = await bootApp({
      permission: "denied",
      suffix: "dismiss-generation-first",
      storage,
      initialSessions: [initial],
    });
    firstPage.elements.sessionList.querySelector(".dismiss-session")?.dispatchEvent(new Event("click"));
    firstPage.runUndoTimer();

    const reloaded = await bootApp({
      permission: "denied",
      suffix: "dismiss-generation-reload",
      storage,
      initialSessions: [initial],
    });
    expect(reloaded.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(0);
    expect(reloaded.elements.sessionList.querySelector(".dismissed-control")).not.toBeNull();

    const replacement = session(initial.instanceId, {
      generation: 2,
      title: "Generation two",
    });
    reloaded.emit("session_upsert", {
      type: "session_upsert",
      revision: 2,
      session: replacement,
    });
    expect(reloaded.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    expect(storage.getItem("omp.sessions.dismissed.v2")).toBe("[]");

    reloaded.elements.sessionList.querySelector(".dismiss-session")?.dispatchEvent(new Event("click"));
    const attention = session(initial.instanceId, {
      generation: 2,
      inputRequired: true,
      ask: {
        requestId: "attention-after-dismiss-0001",
        since: "2026-07-21T11:00:00.000Z",
      },
    });
    reloaded.emit("session_upsert", {
      type: "session_upsert",
      revision: 3,
      session: attention,
    });
    expect(reloaded.elements.sessionList.querySelector(".queue-hero")?.dataset.instanceId).toBe(
      initial.instanceId,
    );
    expect(!reloaded.elements.trayHost.open).toBeTrue();
    expect(storage.getItem("omp.sessions.dismissed.v2")).toBe("[]");
  });

  test("sanitizes malformed, oversized, and excess local routing records", async () => {
    const heldSession = session("sanitized-hold-session-001", {
      inputRequired: true,
      ask: {
        requestId: "sanitized-hold-request-001",
        since: "2026-07-21T10:00:00.000Z",
      },
    });
    const dismissedSession = session("sanitized-dismiss-session-01");
    const heldRecord = {
      instanceId: heldSession.instanceId,
      requestId: heldSession.ask?.requestId,
      heldAt: "2026-07-21T10:01:00.000Z",
    };
    const dismissedRecord = {
      instanceId: dismissedSession.instanceId,
      generation: dismissedSession.generation,
      dismissedAt: "2026-07-21T10:01:00.000Z",
    };
    const sanitizedStorage = new FakeStorage();
    sanitizedStorage.setItem(
      "omp.sessions.held-asks.v1",
      JSON.stringify([
        heldRecord,
        { ...heldRecord, title: "LOCAL_STORAGE_TITLE_CANARY" },
        { ...heldRecord, heldAt: "not-canonical" },
      ]),
    );
    sanitizedStorage.setItem(
      "omp.sessions.dismissed.v1",
      JSON.stringify([dismissedRecord, { ...dismissedRecord, generation: 0 }]),
    );

    const sanitized = await bootApp({
      permission: "denied",
      suffix: "sanitize-local-records",
      storage: sanitizedStorage,
      initialSessions: [heldSession, dismissedSession],
    });
    expect(sanitized.elements.sessionList.querySelectorAll(".held-row")).toHaveLength(1);
    expect(sanitized.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(0);
    expect(JSON.parse(sanitizedStorage.getItem("omp.sessions.held-asks.v2") ?? "null")).toEqual([
      { ...heldRecord, sourceId: "local", sourceOrigin: "https://sessions.example" },
    ]);
    expect(JSON.parse(sanitizedStorage.getItem("omp.sessions.dismissed.v2") ?? "null")).toEqual([
      { ...dismissedRecord, sourceId: "local", sourceOrigin: "https://sessions.example" },
    ]);
    expect(sanitizedStorage.getItem("omp.sessions.held-asks.v1")).toBeNull();
    expect(sanitizedStorage.getItem("omp.sessions.dismissed.v1")).toBeNull();

    const oversizedStorage = new FakeStorage();
    oversizedStorage.setItem("omp.sessions.held-asks.v1", "x".repeat(512_001));
    const oversized = await bootApp({
      permission: "denied",
      suffix: "oversized-local-records",
      storage: oversizedStorage,
      initialSessions: [heldSession],
    });
    expect(oversizedStorage.getItem("omp.sessions.held-asks.v1")).toBeNull();
    expect(oversized.elements.sessionList.querySelector(".queue-hero")?.dataset.instanceId).toBe(
      heldSession.instanceId,
    );

    const excessStorage = new FakeStorage();
    excessStorage.setItem(
      "omp.sessions.dismissed.v1",
      JSON.stringify(Array.from({ length: MAX_LOCAL_TRIAGE_RECORDS + 1 }, () => dismissedRecord)),
    );
    const excess = await bootApp({
      permission: "denied",
      suffix: "excess-local-records",
      storage: excessStorage,
      initialSessions: [dismissedSession],
    });
    expect(excessStorage.getItem("omp.sessions.dismissed.v1")).toBeNull();
    // A set that outgrew the bound keeps its newest records: the dismissal survives migration.
    expect(excess.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(0);
    expect(JSON.parse(excessStorage.getItem("omp.sessions.dismissed.v2") ?? "null")).toEqual([
      { ...dismissedRecord, sourceId: "local", sourceOrigin: "https://sessions.example" },
    ]);
  });

  test("retains local routing choices when an authoritative refresh is unavailable", async () => {
    const waiting = session("transport-hold-session-001", {
      inputRequired: true,
      ask: {
        requestId: "transport-hold-request-001",
        since: "2026-07-21T10:00:00.000Z",
      },
    });
    const working = session("transport-dismiss-session-01");
    const harness = await bootApp({
      permission: "denied",
      suffix: "transport-local-records",
      initialSessions: [waiting, working],
    });
    openHeroOptions(harness)?.dispatchEvent(new Event("click"));
    harness.elements.sessionList.querySelector(".dismiss-session")?.dispatchEvent(new Event("click"));
    const heldBefore = harness.localStorage.getItem("omp.sessions.held-asks.v2");
    const dismissedBefore = harness.localStorage.getItem("omp.sessions.dismissed.v2");

    harness.failNextListRequest();
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "tailnet");

    expect(harness.localStorage.getItem("omp.sessions.held-asks.v2")).toBe(heldBefore);
    expect(harness.localStorage.getItem("omp.sessions.dismissed.v2")).toBe(dismissedBefore);
    expect(harness.elements.sessionList.querySelectorAll(".held-row")).toHaveLength(1);
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(0);
  });
});

describe("fleet directory bindings", () => {
  const config = {
    version: 1,
    local: { id: "local", label: "Home", origin: "https://sessions.example" },
    targets: [{ id: "remote", label: "Remote", origin: "https://remote.example" }],
    speech: { browserRecognition: false },
  };

  test("audit: unchanged remote polls preserve row identity", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [], remoteSessions: [session("audit-remote-row")],
      clientConfig: config, suffix: "audit-unchanged-poll",
    });
    try {
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      const row = harness.elements.sessionList.querySelector(".working-row");
      expect(row).not.toBeNull();
      harness.window.runTimersWithDelay(10_000);
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      expect(harness.elements.sessionList.querySelector(".working-row") === row).toBeTrue();
    } finally { harness.setVisibility("hidden"); }
  });

  test("audit: writing local triage evicts the oldest of 100 records and survives reload", async () => {
    const items = Array.from({ length: 101 }, (_, index) => session(`synthetic-bounded-${index}`));
    const storage = new FakeStorage();
    storage.setItem("omp.sessions.dismissed.v2", JSON.stringify(items.slice(0, 100).map(item => ({
      sourceId: "local", sourceOrigin: "https://sessions.example", instanceId: item.instanceId,
      generation: 1, dismissedAt: "2026-07-21T10:00:00.000Z",
    }))));
    const harness = await bootApp({ permission: "denied", initialSessions: items, storage, suffix: "audit-triage-write" });
    harness.elements.sessionList.querySelector(".dismiss-session")!.dispatchEvent(new Event("click"));
    const saved = JSON.parse(storage.getItem("omp.sessions.dismissed.v2")!) as { instanceId: string }[];
    expect(saved).toHaveLength(100);
    expect(saved[0]?.instanceId).toBe(items[1]!.instanceId);
    expect(saved.at(-1)?.instanceId).toBe(items[100]!.instanceId);
    harness.setVisibility("hidden");
    const reloaded = await bootApp({ permission: "denied", initialSessions: items, storage, suffix: "audit-triage-reload" });
    expect(reloaded.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    expect(reloaded.elements.sessionList.querySelector(".working-row")?.dataset.instanceId).toBe(items[0]!.instanceId);
    reloaded.setVisibility("hidden");
  });

  test("audit: removed session transition names are retired without colliding with live rows", async () => {
    const first = session("synthetic-name-first", { busy: true });
    const second = session("synthetic-name-second", { busy: true });
    const harness = await bootApp({ permission: "denied", initialSessions: [first, second], suffix: "audit-row-names" });
    const fakeDocument = document as unknown as Record<string, unknown>;
    class FakeViewTransition { get types(): Set<string> { return new Set(); } }
    Object.defineProperty(globalThis, "ViewTransition", { configurable: true, value: FakeViewTransition });
    fakeDocument.startViewTransition = (options: { update: () => void }) => {
      options.update();
      return { ready: Promise.resolve(), finished: Promise.resolve(), updateCallbackDone: Promise.resolve(), skipTransition(): void {} };
    };
    const names = (): string[] => harness.elements.sessionList.querySelectorAll(".working-row-frame")
      .map(row => row.style.getPropertyValue("view-transition-name"));
    try {
      harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: { ...first, busy: false } });
      const original = names();
      harness.emit("session_remove", { type: "session_remove", revision: 3, instanceId: first.instanceId, generation: 1 });
      harness.emit("session_upsert", { type: "session_upsert", revision: 4, session: first });
      expect(new Set(names()).size).toBe(2);
      expect(names()).not.toContain(original[0]!);
      const afterRemove = names();
      harness.emit("snapshot", { type: "snapshot", revision: 5, sessions: [second] });
      harness.emit("snapshot", { type: "snapshot", revision: 6, sessions: [first, second] });
      expect(names()).not.toContain(afterRemove[0]!);
      expect(new Set(names()).size).toBe(2);
    } finally {
      delete fakeDocument.startViewTransition;
      delete (globalThis as Record<string, unknown>).ViewTransition;
      harness.setVisibility("hidden");
    }
  });

  test("audit: three visibility notifications coalesce into one directory rebuild", async () => {
    let stall = false;
    const responses = Promise.withResolvers<Response>();
    const harness = await bootApp({
      permission: "denied", initialSessions: [session("audit-visible-home")],
      clientConfig: { ...config, targets: ["one", "two", "three"].map(id =>
        ({ id, label: id, origin: `https://${id}.example` })) },
      remoteResponse: async () => stall ? await responses.promise : Response.json({ revision: 1, sessions: [session("audit-visible-remote")] }),
      suffix: "audit-visible-coalesce",
    });
    try {
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      let rebuilds = 0;
      const list = harness.elements.sessionList;
      const replace = list.replaceChildren.bind(list);
      list.replaceChildren = (...children): void => { rebuilds++; replace(...children); };
      harness.setVisibility("hidden");
      await Promise.resolve();
      expect(rebuilds).toBe(1); // All three hosts' rows became non-actionable together.
      stall = true;
      harness.setVisibility("visible");
      await Promise.resolve();
      expect(rebuilds).toBe(1); // No new observation: no second commit.
    } finally {
      harness.setVisibility("hidden");
      responses.resolve(Response.json({ revision: 1, sessions: [] }));
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
    }
  });

  test("audit: working and secondary row controls retain exact focus after unrelated SSE updates", async () => {
    const first = session("audit-focused-row");
    const other = session("audit-other-row");
    const harness = await bootApp({ permission: "denied", initialSessions: [first, other], suffix: "audit-row-focus" });
    try {
      for (const [index, selector] of [".working-row", ".dismiss-session"].entries()) {
        const control = harness.elements.sessionList.querySelector(selector)!;
        const instanceId = control.closest("[data-instance-id]")?.dataset.instanceId ??
          control.parent!.querySelector("[data-instance-id]")!.dataset.instanceId;
        control.focus();
        harness.emit("session_upsert", { type: "session_upsert", revision: 2 + index, session: { ...other, title: `Changed ${index}` } });
        const rebuilt = harness.elements.sessionList.querySelectorAll(selector).find(candidate =>
          (candidate.closest("[data-instance-id]")?.dataset.instanceId ??
            candidate.parent!.querySelector("[data-instance-id]")!.dataset.instanceId) === instanceId)!;
        expect(rebuilt === control).toBeFalse();
        expect((document as unknown as FakeDocument).activeElement === rebuilt).toBeTrue();
      }
    } finally { harness.setVisibility("hidden"); }
  });

  test("a focused request survives a heartbeat and launches the current generation and ask", async () => {
    const first = session("stable-focused-request", { inputRequired: true });
    const harness = await bootApp({ permission: "denied", initialSessions: [first], suffix: "stable-request-action" });
    try {
      const list = harness.elements.sessionList;
      const control = list.querySelector(".action-request")!;
      control.focus();
      const heartbeat = { ...first, lastSeenAt: "2026-07-21T10:01:00.000Z" };
      harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: heartbeat });
      expect(list.querySelector(".action-request") === control).toBeTrue();
      expect((document as unknown as FakeDocument).activeElement === control).toBeTrue();
      const current = { ...heartbeat, generation: 2, ask: { ...first.ask!, requestId: "stable-replacement-ask" } };
      harness.emit("session_upsert", { type: "session_upsert", revision: 3, session: current });
      expect(list.querySelector(".action-request") === control).toBeTrue();
      control.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.launchRequests.length === 1, 100);
      expect(JSON.parse(String(harness.launchRequests[0]!.init.body))).toEqual({
        mode: "control", generation: 2, requestId: current.ask.requestId,
      });
    } finally { harness.setVisibility("hidden"); }
  });

  test("a kept Options button binds the tray to the current ask, not the one originally drawn", async () => {
    const first = session("stable-options-request", { inputRequired: true });
    const harness = await bootApp({ permission: "denied", initialSessions: [first], suffix: "stable-options-hold" });
    try {
      const options = harness.elements.sessionList.querySelector(".hero-options")!;
      const ask = { ...first.ask!, requestId: "stable-options-replacement" };
      harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: { ...first, ask } });
      expect(harness.elements.sessionList.querySelector(".hero-options") === options).toBeTrue();
      options.dispatchEvent(new Event("click"));
      harness.elements.trayHost.querySelector(".hero-hold")!.dispatchEvent(new Event("click"));
      expect(JSON.parse(harness.localStorage.getItem("omp.sessions.held-asks.v2") ?? "null")).toEqual([
        expect.objectContaining({ instanceId: first.instanceId, requestId: ask.requestId }),
      ]);
    } finally { harness.setVisibility("hidden"); }
  });

  test("a late queue click cannot open a preview after its ask or session disappears", async () => {
    const waiting = session("stable-obsolete-request", { inputRequired: true });
    const harness = await bootApp({ permission: "denied", initialSessions: [waiting], suffix: "stable-obsolete-click" });
    try {
      const control = harness.elements.sessionList.querySelector(".action-request")!;
      harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: session(waiting.instanceId) });
      control.dispatchEvent(new Event("click"));
      expect(harness.elements.trayHost.open).toBeFalse();
      harness.emit("session_remove", { type: "session_remove", revision: 3, instanceId: waiting.instanceId, generation: 1 });
      control.dispatchEvent(new Event("click"));
      expect(harness.elements.trayHost.open).toBeFalse();
      expect(harness.launchRequests).toHaveLength(0);
    } finally { harness.setVisibility("hidden"); }
  });

  test("a focused row control whose session is removed falls back to the directory title", async () => {
    const waiting = session("removed-focus-request", { inputRequired: true });
    const working = session("removed-focus-working");
    const harness = await bootApp({ permission: "denied", initialSessions: [waiting, working], suffix: "removed-row-focus" });
    try {
      for (const [index, [removed, selector]] of ([[waiting, ".action-request"], [working, ".working-row"]] as const).entries()) {
        harness.elements.sessionList.querySelector(selector)!.focus();
        harness.emit("session_remove", { type: "session_remove", revision: 2 + index, instanceId: removed.instanceId, generation: removed.generation });
        expect(harness.elements.sessionList.querySelector(selector)).toBeNull();
        expect((document as unknown as FakeDocument).activeElement === harness.elements.directoryTitle).toBeTrue();
      }
    } finally { harness.setVisibility("hidden"); }
  });

  test("audit: a pending launch stays busy across a changed remote poll and resets after failure", async () => {
    const gate = Promise.withResolvers<Response>();
    let revision = 0;
    const harness = await bootApp({
      permission: "denied", initialSessions: [session("audit-pending-local")], clientConfig: config,
      remoteResponse: async () => Response.json({
        revision: ++revision, sessions: revision === 1 ? [] : [session("audit-arriving-remote", { inputRequired: true })],
      }),
      launchResponse: async () => await gate.promise, suffix: "audit-pending-row",
    });
    try {
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      const old = harness.elements.sessionList.querySelector(".working-row")!;
      old.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.launchRequests.length === 1, 100);
      harness.window.runTimersWithDelay(10_000);
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      const rebuilt = harness.elements.sessionList.querySelector(".working-row")!;
      expect(rebuilt === old).toBeFalse();
      expect(rebuilt.disabled).toBeTrue();
      expect(rebuilt.dataset.busy).toBe("true");
      expect(rebuilt.getAttribute("aria-busy")).toBe("true");
      gate.resolve(new Response(null, { status: 503 }));
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      expect(harness.elements.sessionList.querySelector(".working-row")?.disabled).toBeFalse();
      expect(harness.elements.sessionList.querySelector(".working-row")?.dataset.busy).toBeUndefined();
    } finally {
      gate.resolve(new Response(null, { status: 503 }));
      harness.setVisibility("hidden");
    }
  });

  test("audit: keepalives preserve the unchanged configuration retry action", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [session("audit-banner-home")],
      clientConfigStatus: 503, suffix: "audit-banner-stability",
    });
    try {
      const action = harness.elements.statusBanner.querySelector(".status-action")!;
      expect(action).not.toBeNull();
      action.focus();
      harness.emit("keepalive", {});
      harness.emit("keepalive", {});
      expect(harness.elements.statusBanner.querySelector(".status-action") === action).toBeTrue();
      expect((document as unknown as FakeDocument).activeElement === action).toBeTrue();
    } finally { harness.setVisibility("hidden"); }
  });

  test("audit: an unchanged failing host row survives another host poll", async () => {
    let calls = 0;
    const harness = await bootApp({
      permission: "denied", initialSessions: [], suffix: "audit-fleet-status-stability",
      clientConfig: { ...config, targets: [...config.targets, { id: "other", label: "Other", origin: "https://other.example" }] },
      remoteResponse: async () => ++calls === 1 ? new Response(null, { status: 403 })
        : Response.json({ revision: calls, sessions: [] }),
    });
    try {
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      const row = harness.elements.fleetStatus.children[0];
      expect(row?.dataset.state).toBe("forbidden");
      harness.window.runTimersWithDelay(10_000);
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      expect(harness.elements.fleetStatus.children[0] === row).toBeTrue();
    } finally { harness.setVisibility("hidden"); }
  });

  async function failedControlLaunch(suffix: string) {
    const home = session(`followups-${suffix}`);
    const harness = await bootApp({
      permission: "denied", initialSessions: [home], suffix: `followups-${suffix}`,
      launchResponse: async (_path, init) => {
        const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
        return body.mode === "control" ? new Response(null, { status: 503 })
          : Response.json({ ...body, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
      },
    });
    harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.embedCalls.length === 1, 100);
    const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
    const live = { phase: "live" as const, endedReason: null, requestPending: false, responsePending: false,
      loading: null, gatewayHealth: health, relayHealth: health };
    harness.embedCalls[0]!.onStateChange!(live);
    harness.body.querySelector(".shell-control")!.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.body.querySelector(".triage-bar")?.dataset.kind === "launch-failed", 100);
    return { harness, home, live };
  }

  test("issue479: a local keepalive cannot release a failed Control notice", async () => {
    const { harness } = await failedControlLaunch("keepalive");
    try {
      const notice = harness.body.querySelector(".triage-copy")!.textContent;
      harness.emit("keepalive", {});
      expect(harness.body.querySelector(".triage-bar")?.hidden).toBeFalse();
      expect(harness.body.querySelector(".triage-bar")?.dataset.kind).toBe("launch-failed");
      expect(harness.body.querySelector(".triage-copy")?.textContent).toBe(notice);
      expect(harness.launchRequests).toHaveLength(2);
    } finally { harness.window.dispatchEvent(new Event("pagehide")); }
  });

  test("issue479: a loading selected remote shows checking coverage after an empty local observation", async () => {
    const gate = Promise.withResolvers<void>();
    const harness = await bootApp({
      permission: "denied", initialSessions: [], clientConfig: config, suffix: "followups-loading-remote",
      remoteResponse: async () => { await gate.promise; return Response.json({ revision: 1, sessions: [] }); },
    });
    try {
      harness.elements.hostPicker.value = "remote\0https://remote.example";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      expect(harness.elements.emptyState.hidden).toBeFalse();
      expect(harness.elements.emptyState.textContent).toContain("Checking for sessions");
      expect(harness.elements.emptyState.querySelector(".empty-coverage")?.textContent).toBe("0 of 1 host up to date. Refreshing the rest.");
    } finally {
      gate.resolve();
      for (let i = 0; i < 100; i++) await Promise.resolve();
      harness.window.dispatchEvent(new Event("pagehide"));
    }
  });

  test("issue479: View-to-Control never launches a replacement generation", async () => {
    const home = session("followups-binding", { generation: 1 });
    const harness = await bootApp({ permission: "denied", initialSessions: [home], suffix: "followups-binding" });
    try {
      harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.embedCalls.length === 1, 100);
      harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: { ...home, generation: 2 } });
      harness.body.querySelector(".shell-control")!.dispatchEvent(new Event("click"));
      for (let i = 0; i < 100; i++) await Promise.resolve();
      expect(harness.launchRequests).toHaveLength(1);
      expect(harness.embedCalls).toHaveLength(1);
      expect(harness.body.querySelector(".triage-bar")?.dataset.kind).toBe("ended");
      expect(harness.body.querySelector(".triage-copy")?.textContent).toBe("Session ended");
    } finally { harness.window.dispatchEvent(new Event("pagehide")); }
  });

  for (const terminal of ["ended", "forbidden"] as const) {
    test(`issue479: ${terminal} overrides a launch-failure notice`, async () => {
      const { harness, live } = await failedControlLaunch(`terminal-${terminal}`);
      try {
        harness.embedCalls[0]!.onStateChange!(terminal === "ended"
          ? { ...live, phase: "ended", endedReason: "Process exited with code 7" }
          : { ...live, gatewayHealth: { ...live.gatewayHealth, state: "forbidden" } });
        expect(harness.body.querySelector(".triage-bar")?.hidden).toBeFalse();
        expect(harness.body.querySelector(".triage-bar")?.dataset.kind).toBe("ended");
        expect(harness.body.querySelector(".triage-bar")?.dataset.failureKind).toBeUndefined();
        expect(harness.body.querySelector(".triage-copy")?.textContent).toBe(terminal === "ended"
          ? "Session ended · exit 7" : "This identity can no longer access the session.");
        expect(harness.body.querySelector(".conn-chip")?.textContent).toBe(terminal === "ended" ? "Ended" : "Access withdrawn");
      } finally { harness.window.dispatchEvent(new Event("pagehide")); }
    });
  }

  test("issue479: current-session removal overrides a different source's launch failure", async () => {
    const home = session("followups-ended-home", { inputRequired: true });
    const remote = session("followups-ended-away", { inputRequired: true });
    const harness = await bootApp({
      permission: "denied", initialSessions: [home], clientConfig: config, remoteSessions: [remote],
      suffix: "followups-ended-metadata",
      launchResponse: async (path, init) => {
        if (path.startsWith("https://remote.example")) return new Response(null, { status: 503 });
        const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
        return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
      },
    });
    try {
      await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 100);
      const hero = harness.elements.sessionList.querySelector(".queue-hero")!;
      const open = hero.dataset.sourceKey === "local\0https://sessions.example" ? hero.querySelector(".action-request")
        : harness.elements.sessionList.querySelectorAll(".queue-row").find(row => row.dataset.sourceKey === "local\0https://sessions.example");
      open!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.embedCalls.length === 1, 100);
      const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
      harness.embedCalls[0]!.onStateChange!({ phase: "live", endedReason: null, requestPending: true, responsePending: false,
        loading: null, gatewayHealth: health, relayHealth: health });
      harness.body.querySelector(".triage-action")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.body.querySelector(".triage-bar")?.dataset.kind === "launch-failed", 100);
      harness.emit("session_remove", { type: "session_remove", revision: 2, instanceId: home.instanceId, generation: home.generation });
      expect(harness.body.querySelector(".conn-chip")?.textContent).toBe("Ended");
      expect(harness.body.querySelector(".triage-bar")?.dataset.kind).toBe("ended");
      expect(harness.body.querySelector(".triage-copy")?.textContent).toBe("Session ended");
    } finally { harness.window.dispatchEvent(new Event("pagehide")); }
  });

  for (const release of ["dismiss", "metadata", "list"] as const) {
    test(`issue479: ${release} of a launch failure redraws current connection triage`, async () => {
      const { harness, home, live } = await failedControlLaunch(`release-${release}`);
      try {
        harness.embedCalls[0]!.onStateChange!({ ...live, responsePending: true });
        expect(harness.body.querySelector(".triage-bar")?.dataset.kind).toBe("launch-failed");
        if (release === "dismiss") harness.body.querySelector(".gateway-shell")!.dispatchEvent(new Event("pointerdown"));
        else if (release === "metadata") harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: home });
        else {
          harness.setList(2, [home]);
          harness.window.dispatchEvent(new Event("online"));
          for (let i = 0; i < 100; i++) await Promise.resolve();
        }
        expect(harness.body.querySelector(".conn-chip")?.textContent).toBe("Connected");
        expect(harness.body.querySelector(".triage-bar")?.hidden).toBeFalse();
        expect(harness.body.querySelector(".triage-bar")?.dataset.kind).toBe("sending");
        expect(harness.body.querySelector(".triage-copy")?.textContent).toBe("Sending…");
      } finally { harness.window.dispatchEvent(new Event("pagehide")); }
    });
  }

  for (const entry of ["resume", "notification"] as const) {
    for (const exit of ["cancel", "discard"] as const) {
      test(`issue479: ${exit} clears a button-less ${entry} launch banner`, async () => {
        const gate = Promise.withResolvers<void>();
        const home = session(`followups-${entry}-${exit}`, { inputRequired: entry === "notification" });
        let launches = 0;
        const harness = await bootApp({
          permission: "denied", initialSessions: [home], suffix: `followups-${entry}-${exit}`,
          launchResponse: async (_path, init) => {
            if (++launches === (entry === "resume" ? 2 : 1)) await gate.promise;
            return Response.json({ ...JSON.parse(String(init.body)), capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
          },
        });
        try {
          if (entry === "resume") {
            harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
            await settleUntil(() => harness.embedCalls.length === 1, 100);
            harness.window.dispatchEvent(new Event("pagehide"));
            const show = new Event("pageshow");
            Object.defineProperty(show, "persisted", { value: true });
            harness.window.dispatchEvent(show);
          } else harness.notify({ version: 2, type: "attention", instanceId: home.instanceId, requestId: home.ask!.requestId });
          await settleUntil(() => launches === (entry === "resume" ? 2 : 1), 100);
          expect(harness.elements.statusBanner.dataset.kind).toBe("loading");
          expect(harness.body.querySelector(".gateway-shell")).toBeNull();
          if (exit === "cancel") {
            harness.window.dispatchEvent(new Event("pagehide"));
            expect(harness.launchRequests.at(-1)!.init.signal!.aborted).toBeTrue();
          } else harness.freeze();
          gate.resolve();
          for (let i = 0; i < 100; i++) await Promise.resolve();
          expect(harness.embedCalls).toHaveLength(entry === "resume" ? 1 : 0);
          expect(harness.body.querySelector(".gateway-shell")).toBeNull();
          expect(harness.elements.statusBanner.dataset.kind).toBe("ready");
          expect(harness.elements.statusBanner.hidden).toBeTrue();
        } finally { gate.resolve(); harness.window.dispatchEvent(new Event("pagehide")); }
      });
    }
  }

  test("issue479: only newer metadata releases a completed expired notification notice", async () => {
    const home = session("followups-expired-alert");
    const harness = await bootApp({
      permission: "denied", initialSessions: [home], pathname: "/collab/", search: "?invalid=1",
      suffix: "followups-route-unlock",
    });
    try {
      expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
      harness.emit("keepalive", {});
      expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
      harness.emit("snapshot", { type: "snapshot", revision: 1, sessions: [home] });
      expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
      harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: home });
      expect(harness.elements.statusBanner.dataset.kind).toBe("ready");
      expect(harness.elements.statusBanner.hidden).toBeTrue();
    } finally { harness.window.dispatchEvent(new Event("pagehide")); }
  });

  test("issue479-review: a superseded route cannot unlock a newer pending route", async () => {
    const first = session("route-owner-first", { inputRequired: true });
    const second = session("route-owner-second", { inputRequired: true });
    const firstGate = Promise.withResolvers<void>();
    const secondGate = Promise.withResolvers<void>();
    const harness = await bootApp({
      permission: "denied", initialSessions: [first, second], suffix: "route-owner-sequence",
      launchResponse: async (path, init) => {
        await (path.includes(first.instanceId) ? firstGate.promise : secondGate.promise);
        const { mode, generation } = JSON.parse(String(init.body)) as { mode: string; generation: number };
        return Response.json({ mode, generation, capability: ["CONTROL", "CANARY", "VALUE", "0000000000000000"].join("__") });
      },
    });
    try {
      harness.notify({ version: 2, type: "attention", instanceId: first.instanceId, requestId: first.ask!.requestId });
      await settleUntil(() => harness.launchRequests.length === 1, 100);
      harness.notify({ version: 2, type: "attention", instanceId: second.instanceId, requestId: second.ask!.requestId });
      await settleUntil(() => harness.launchRequests.length === 2, 100);
      expect(harness.launchRequests[0]!.init.signal!.aborted).toBeTrue();
      firstGate.resolve();
      for (let i = 0; i < 100; i++) await Promise.resolve();
      harness.emit("keepalive", {});
      expect(harness.elements.statusBanner.dataset.kind).toBe("loading");
      harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: second });
      expect(harness.elements.statusBanner.dataset.kind).toBe("loading");
      secondGate.resolve();
      await settleUntil(() => harness.embedCalls.length === 1, 100);
      expect(harness.body.querySelector(".shell-title")?.textContent).toBe(second.title);
      expect(harness.elements.statusBanner.dataset.kind).toBe("ready");
    } finally {
      firstGate.resolve();
      secondGate.resolve();
      harness.window.dispatchEvent(new Event("pagehide"));
    }
  });

  for (const action of ["scope", "launch"] as const) {
    test(`issue479-review: ${action} releases an unresolved notification route lock`, async () => {
      const home = session(`route-abandoned-${action}`, { inputRequired: true });
      const harness = await bootApp({
        permission: "denied", initialSessions: [home, session("unrelated-working-session")], suffix: `route-abandoned-${action}`,
        launchResponse: async () => new Response(null, { status: 503 }),
      });
      try {
        harness.notify({ version: 2, type: "attention", instanceId: home.instanceId, requestId: home.ask!.requestId });
        if (action === "scope") harness.elements.hostPicker.dispatchEvent(new Event("change"));
        harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
        await settleUntil(() => harness.elements.statusBanner.dataset.kind === "offline", 100);
        expect(harness.launchRequests).toHaveLength(1);
        expect(harness.embedCalls).toHaveLength(0);
        harness.emit("keepalive", {});
        expect(harness.elements.statusBanner.dataset.kind).toBe("ready");
        expect(harness.elements.statusBanner.hidden).toBeTrue();
      } finally { harness.window.dispatchEvent(new Event("pagehide")); }
    });
  }

  for (const advance of ["next", "hold"] as const) {
    for (const failure of [403, 404, 409, 503, "withdrawn"] as const) {
      test(`successor4: remote ${advance} owns local target ${failure}`, async () => {
        const home = session(`local-target-${advance}-${failure}`, { inputRequired: true });
        const remote = session(`remote-predecessor-${advance}-${failure}`, { inputRequired: true });
        const payload = { revision: 1, sessions: [remote] };
        const listGate = Promise.withResolvers<void>();
        const launchGate = Promise.withResolvers<void>();
        let holdList = false;
        let reads = 0;
        const harness = await bootApp({
          permission: "denied", initialSessions: [home], clientConfig: config, remotePayload: payload,
          suffix: `local-target-${advance}-${failure}`,
          listResponse: async () => {
            reads += 1;
            if (holdList) await listGate.promise;
            return Response.json({ revision: 1, sessions: [home] });
          },
          launchResponse: async (path, init) => {
            if (!path.startsWith("https://remote.example")) {
              if (failure !== "withdrawn") return new Response(null, { status: failure });
              await launchGate.promise;
            }
            const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
            return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
          },
        });
        try {
          await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 100);
          const hero = harness.elements.sessionList.querySelector(".queue-hero")!;
          const open = hero.dataset.sourceKey === "remote\0https://remote.example" ? hero.querySelector(".action-request")
            : harness.elements.sessionList.querySelectorAll(".queue-row").find(row => row.dataset.sourceKey === "remote\0https://remote.example");
          open!.dispatchEvent(new Event("click"));
          await settleUntil(() => harness.embedCalls.length === 1, 100);
          const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
          const healthy = { phase: "live" as const, endedReason: null, requestPending: advance === "hold",
            responsePending: false, loading: null, gatewayHealth: health, relayHealth: health };
          harness.embedCalls[0]!.onStateChange!(healthy);
          if (advance === "next") {
            payload.revision += 1;
            payload.sessions = [session(remote.instanceId)];
            harness.window.dispatchEvent(new Event("online"));
            await settleUntil(() => harness.body.querySelector(".triage-action")?.textContent === "Next ask →", 100);
          }
          const priorReads = reads;
          holdList = true;
          harness.body.querySelector(".triage-action")!.dispatchEvent(new Event("click"));
          await settleUntil(() => harness.launchRequests.length === 2, 100);
          if (failure === "withdrawn") {
            harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: { ...home, canControl: false } });
            launchGate.resolve();
          }
          for (let i = 0; i < 100; i++) await Promise.resolve();
          harness.embedCalls[0]!.onStateChange!(healthy);
          expect(harness.body.querySelector(".triage-bar")?.hidden).toBeFalse();
          expect(harness.body.querySelector(".triage-bar")?.dataset.kind).toBe("launch-failed");
          expect(harness.body.querySelector(".triage-copy")?.textContent).toContain("Home");
          expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Sessions");
          expect(harness.disposals.count).toBe(0);
          if (failure === 404 || failure === 409) {
            expect(reads).toBe(priorReads + 1);
            listGate.resolve();
            for (let i = 0; i < 100; i++) await Promise.resolve();
            expect(harness.body.querySelector(".triage-bar")?.dataset.kind === "launch-failed" && !harness.body.querySelector(".triage-bar")?.hidden).toBeFalse();
            if (advance === "hold") expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Hold → next");
          }
          if (failure === 503 || failure === "withdrawn") {
            harness.body.querySelector(".triage-action")!.dispatchEvent(new Event("click"));
            expect(harness.elements.statusBanner.textContent).toContain(failure === "withdrawn" ? "Control is no longer available" : "The session could not be opened");
          }
          expect(harness.launchRequests).toHaveLength(2);
        } finally { listGate.resolve(); launchGate.resolve(); harness.window.dispatchEvent(new Event("pagehide")); }
      });
    }
  }

  test("successor4: local in-shell Control withdrawal remains target-owned", async () => {
    const home = session("local-control-upgrade");
    const gate = Promise.withResolvers<void>();
    const harness = await bootApp({
      permission: "denied", initialSessions: [home], suffix: "local-control-upgrade",
      launchResponse: async (_path, init) => {
        const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
        if (body.mode === "control") await gate.promise;
        return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
      },
    });
    try {
      harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.embedCalls.length === 1, 100);
      harness.body.querySelector(".shell-control")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.launchRequests.length === 2, 100);
      harness.setList(2, [{ ...home, canControl: false }]);
      harness.window.dispatchEvent(new Event("online"));
      for (let i = 0; i < 100; i++) await Promise.resolve();
      gate.resolve();
      for (let i = 0; i < 100; i++) await Promise.resolve();
      const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
      harness.embedCalls[0]!.onStateChange!({ phase: "live", endedReason: null, requestPending: false, responsePending: false,
        loading: null, gatewayHealth: health, relayHealth: health });
      expect(harness.embedCalls).toHaveLength(1);
      expect(harness.body.querySelector(".triage-bar")?.hidden).toBeFalse();
      expect(harness.body.querySelector(".triage-copy")?.textContent).toContain("Control is no longer available");
      expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Sessions");
    } finally { gate.resolve(); harness.window.dispatchEvent(new Event("pagehide")); }
  });

  for (const failure of [404, 409]) {
    for (const dismiss of [false, true]) {
      test(`successor4: expired Hold target ${failure} releases feedback${dismiss ? " during refresh dismissal" : " on observation"}`, async () => {
        const home = session(`expiry-home-${failure}-${dismiss}`, { inputRequired: true });
        const remote = session(`expiry-remote-${failure}-${dismiss}`, { inputRequired: true });
        const gate = Promise.withResolvers<void>();
        let hold = false;
        let reads = 0;
        const harness = await bootApp({
          permission: "denied", initialSessions: [home], clientConfig: config, suffix: `expiry-dismiss-${failure}-${dismiss}`,
          remoteResponse: async () => {
            reads += 1;
            if (hold) await gate.promise;
            return Response.json({ revision: 1, sessions: [remote] });
          },
          launchResponse: async (path, init) => {
            if (path.startsWith("https://remote.example")) return new Response(null, { status: failure });
            const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
            return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
          },
        });
        try {
          await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 100);
          const hero = harness.elements.sessionList.querySelector(".queue-hero")!;
          const open = hero.dataset.sourceKey === "local\0https://sessions.example" ? hero.querySelector(".action-request")
            : harness.elements.sessionList.querySelectorAll(".queue-row").find(row => row.dataset.sourceKey === "local\0https://sessions.example");
          open!.dispatchEvent(new Event("click"));
          await settleUntil(() => harness.embedCalls.length === 1, 100);
          const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
          harness.embedCalls[0]!.onStateChange!({ phase: "live", endedReason: null, requestPending: true, responsePending: false,
            loading: null, gatewayHealth: health, relayHealth: health });
          hold = true;
          const priorReads = reads;
          harness.body.querySelector(".triage-action")!.dispatchEvent(new Event("click"));
          await settleUntil(() => reads === priorReads + 1, 100);
          expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Sessions");
          if (dismiss) {
            harness.body.querySelector(".gateway-shell")!.dispatchEvent(new Event("pointerdown"));
            expect(harness.body.querySelector(".triage-bar")?.hidden).toBeFalse();
            expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Hold → next");
          }
          gate.resolve();
          for (let i = 0; i < 100; i++) await Promise.resolve();
          expect(harness.elements.fleetStatus.hidden).toBeTrue();
          expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Hold → next");
          expect(harness.launchRequests).toHaveLength(2);
        } finally { gate.resolve(); harness.window.dispatchEvent(new Event("pagehide")); }
      });
    }
  }

  for (const remote of [false, true]) {
    for (const canControl of [false, true]) {
      test(`successor4: ${remote ? "remote" : "local"} View mounts current Control=${canControl}`, async () => {
        const original = session(`current-view-${remote}-${canControl}`, { canControl: !canControl });
        const payload = { revision: 1, sessions: remote ? [original] : [] };
        const gate = Promise.withResolvers<void>();
        const harness = await bootApp({
          permission: "denied", initialSessions: remote ? [] : [original], clientConfig: config, remotePayload: payload,
          suffix: `current-view-${remote}-${canControl}`, launchGate: gate.promise,
        });
        try {
          await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 1, 100);
          harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
          await settleUntil(() => harness.launchRequests.length === 1, 100);
          const current = { ...original, canControl, title: "Current authoritative title" };
          if (remote) { payload.revision += 1; payload.sessions = [current]; }
          else harness.setList(2, [current]);
          harness.window.dispatchEvent(new Event("online"));
          for (let i = 0; i < 100; i++) await Promise.resolve();
          gate.resolve();
          await settleUntil(() => harness.embedCalls.length === 1, 100);
          expect(harness.body.querySelector(".shell-control")?.hidden).toBe(!canControl);
          expect(harness.body.querySelector(".shell-title")?.textContent).toBe(current.title);
        } finally { gate.resolve(); harness.window.dispatchEvent(new Event("pagehide")); }
      });
    }
  }

  test("successor4: distinct empty observations in one minute do not claim a shared instant", async () => {
    const previousNow = Date.now;
    let now = Date.parse("2026-10-25T01:30:05Z");
    Date.now = () => now;
    const gate = Promise.withResolvers<void>();
    let harness: BrowserHarness | undefined;
    try {
      harness = await bootApp({
        permission: "denied", initialSessions: [], clientConfig: config, suffix: "distinct-empty-instants",
        remoteResponse: async () => { await gate.promise; return Response.json({ revision: 1, sessions: [] }); },
      });
      harness.disconnectEvents();
      now += 35_000;
      gate.resolve();
      for (let i = 0; i < 100; i++) await Promise.resolve();
      expect(harness.elements.emptyState.textContent).toContain("No sessions in the last received lists");
      expect(harness.elements.emptyState.textContent).not.toContain("No sessions as of");
    } finally { gate.resolve(); harness?.window.dispatchEvent(new Event("pagehide")); Date.now = previousNow; }
  });

  for (const advance of ["next", "hold"] as const) {
    for (const status of [403, 503]) {
      test(`council477: ${advance} target ${status} owns triage through predecessor updates`, async () => {
        const home = session(`owner-home-${advance}-${status}`, { inputRequired: true });
        const remote = session(`owner-away-${advance}-${status}`, { inputRequired: true });
        const harness = await bootApp({
          permission: "denied", initialSessions: [home], remoteSessions: [remote],
          clientConfig: config, suffix: `owner-${advance}-${status}`,
          launchResponse: async (path, init) => {
            if (path.startsWith("https://remote.example")) return new Response(null, { status });
            const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
            return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
          },
        });
        await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 100);
        const hero = harness.elements.sessionList.querySelector(".queue-hero")!;
        const open = hero.dataset.sourceKey === "local\0https://sessions.example" ? hero.querySelector(".action-request")
          : harness.elements.sessionList.querySelectorAll(".queue-row").find(row => row.dataset.sourceKey === "local\0https://sessions.example");
        open!.dispatchEvent(new Event("click"));
        await settleUntil(() => harness.embedCalls.length === 1, 100);
        const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
        const healthy = { phase: "live" as const, endedReason: null, requestPending: advance === "hold",
          responsePending: false, loading: null, gatewayHealth: health, relayHealth: health };
        harness.embedCalls[0]!.onStateChange!(healthy);
        const current = advance === "next" ? session(home.instanceId) : home;
        harness.setList(2, [current]);
        harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: current });
        expect(harness.body.querySelector(".triage-action")?.textContent).toBe(advance === "next" ? "Next ask →" : "Hold → next");
        harness.body.querySelector(".triage-action")!.dispatchEvent(new Event("click"));
        await settleUntil(() => harness.body.querySelector(".triage-copy")?.textContent?.includes("Remote") === true, 100);
        const notice = harness.body.querySelector(".triage-copy")!.textContent;
        harness.embedCalls[0]!.onStateChange!(healthy);
        harness.emit("session_upsert", { type: "session_upsert", revision: 3, session: current });
        expect(harness.body.querySelector(".triage-bar")?.hidden).toBeFalse();
        expect(harness.body.querySelector(".triage-bar")?.dataset.kind).toBe("launch-failed");
        expect(harness.body.querySelector(".triage-bar")?.dataset.failureKind).toBe(status === 403 ? "unauthorized" : "offline");
        expect(harness.body.querySelector(".triage-copy")?.textContent).toBe(notice);
        expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Sessions");
        if (status === 403) {
          harness.window.dispatchEvent(new Event("online"));
          for (let i = 0; i < 100; i++) await Promise.resolve();
        } else {
          // An explicit tap outside the notice dismisses it, without disposing the predecessor.
          harness.body.querySelector(".gateway-shell")!.dispatchEvent(new Event("pointerdown"));
          harness.embedCalls[0]!.onStateChange!(healthy);
        }
        const triage = harness.body.querySelector(".triage-bar")!;
        expect(triage.hidden || triage.dataset.kind !== "launch-failed").toBeTrue();
        if (advance === "hold") expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Hold → next");
        expect(harness.disposals.count).toBe(0);
        harness.window.dispatchEvent(new Event("pagehide"));
      });
    }
  }

  for (const remote of [false, true]) {
    for (const mode of ["view", "control"] as const) {
      for (const resumed of [false, true]) {
        test(`council477: ${remote ? "remote" : "local"} ${mode} withdrawal rejects a ${resumed ? "resumed" : "pending"} launch`, async () => {
          const gate = Promise.withResolvers<void>();
          const original = session(`mode-${remote}-${mode}-${resumed}`, { inputRequired: mode === "control" });
          const payload = { revision: 1, sessions: [original] };
          let launches = 0;
          const harness = await bootApp({
            permission: "denied", initialSessions: remote ? [] : [original], clientConfig: config,
            remotePayload: remote ? payload : { revision: 1, sessions: [] }, suffix: `mode-withdrawal-${remote}-${mode}-${resumed}`,
            launchResponse: async (_path, init) => {
              if (++launches === (resumed ? 2 : 1)) await gate.promise;
              const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
              return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
            },
          });
          const selector = mode === "control" ? ".action-request" : ".working-row";
          await settleUntil(() => harness.elements.sessionList.querySelector(selector) !== null, 100);
          harness.elements.sessionList.querySelector(selector)!.dispatchEvent(new Event("click"));
          if (resumed) {
            await settleUntil(() => harness.embedCalls.length === 1, 100);
            harness.window.dispatchEvent(new Event("pagehide"));
            const show = new Event("pageshow");
            Object.defineProperty(show, "persisted", { value: true });
            harness.window.dispatchEvent(show);
          }
          await settleUntil(() => launches === (resumed ? 2 : 1), 100);
          const withdrawn = { ...original, [mode === "control" ? "canControl" : "canView"]: false };
          if (remote) { payload.revision += 1; payload.sessions = [withdrawn]; }
          else harness.setList(2, [withdrawn]);
          harness.window.dispatchEvent(new Event("online"));
          for (let i = 0; i < 100; i++) await Promise.resolve();
          gate.resolve();
          for (let i = 0; i < 100; i++) await Promise.resolve();
          expect(harness.embedCalls).toHaveLength(resumed ? 1 : 0);
          expect(harness.body.querySelector(".gateway-shell")).toBeNull();
          expect((remote ? harness.elements.fleetStatus : harness.elements.statusBanner).textContent)
            .toContain(`${mode === "control" ? "Control" : "View"} is no longer available for this session.`);
          harness.window.dispatchEvent(new Event("pagehide"));
        });
      }
    }
  }

  test("council477: a failed foreground launch permanently supersedes delayed bfcache resume", async () => {
    const old = session("resume-old");
    const newer = session("resume-newer");
    const gate = Promise.withResolvers<void>();
    let holdRemote = false;
    const harness = await bootApp({
      permission: "denied", initialSessions: [old, newer], clientConfig: config, suffix: "resume-failed-newer-intent",
      remoteResponse: async () => {
        if (holdRemote) await gate.promise;
        return Response.json({ revision: 1, sessions: [] });
      },
      launchResponse: async (path, init) => {
        if (path.includes(newer.instanceId)) return new Response(null, { status: 503 });
        const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
        return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
      },
    });
    harness.elements.sessionList.querySelectorAll(".working-row").find(row => row.dataset.instanceId === old.instanceId)!.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.embedCalls.length === 1, 100);
    harness.window.dispatchEvent(new Event("pagehide"));
    holdRemote = true;
    const show = new Event("pageshow");
    Object.defineProperty(show, "persisted", { value: true });
    harness.window.dispatchEvent(show);
    await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").some(row => row.dataset.instanceId === newer.instanceId && !row.disabled), 100);
    harness.elements.sessionList.querySelectorAll(".working-row").find(row => row.dataset.instanceId === newer.instanceId)!.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.elements.statusBanner.textContent?.includes("The session could not be opened") === true, 100);
    gate.resolve();
    for (let i = 0; i < 100; i++) await Promise.resolve();
    expect(harness.launchRequests).toHaveLength(2);
    expect(harness.embedCalls).toHaveLength(1);
    expect(harness.body.querySelector(".gateway-shell")).toBeNull();
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("successor3: a pending request preview resumes after persisted pagehide", async () => {
    const gate = Promise.withResolvers<void>();
    const harness = await bootApp({
      permission: "denied", initialSessions: [session("pending-resume", { inputRequired: true })],
      launchGate: gate.promise, suffix: "pending-preview-resume",
    });
    harness.elements.sessionList.querySelector(".action-request")!.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.launchRequests.length === 1, 100);
    harness.window.dispatchEvent(new Event("pagehide"));
    expect(harness.launchRequests[0]!.init.signal!.aborted).toBeTrue();
    const show = new Event("pageshow");
    Object.defineProperty(show, "persisted", { value: true });
    harness.window.dispatchEvent(show);
    gate.resolve();
    for (let i = 0; i < 100; i++) await Promise.resolve();
    expect(harness.launchRequests).toHaveLength(2);
    expect(harness.embedCalls).toHaveLength(1);
    expect(harness.elements.trayHost.dataset.panel).toBe("request");
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("successor3: remote resume awaits its own freshness after prior local withdrawal", async () => {
    const remote = session("remote-resume-withdrawn");
    const gate = Promise.withResolvers<void>();
    let hold = false;
    const harness = await bootApp({
      permission: "denied", initialSessions: [], clientConfig: config, suffix: "remote-resume-prior-denial",
      remoteResponse: async () => {
        if (hold) await gate.promise;
        return Response.json({ revision: 1, sessions: [remote] });
      },
    });
    await settleUntil(() => harness.elements.sessionList.querySelector(".working-row") !== null, 100);
    harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.embedCalls.length === 1, 100);
    harness.setList(2, [], 403);
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "unauthorized", 100);
    hold = true;
    harness.window.dispatchEvent(new Event("pagehide"));
    const show = new Event("pageshow");
    Object.defineProperty(show, "persisted", { value: true });
    harness.window.dispatchEvent(show);
    for (let i = 0; i < 100; i++) await Promise.resolve();
    expect(harness.embedCalls).toHaveLength(1);
    gate.resolve();
    for (let i = 0; i < 100; i++) await Promise.resolve();
    expect(harness.embedCalls).toHaveLength(2);
    expect(harness.body.querySelector(".shell-host")?.textContent).toBe("Remote");
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  for (const localStatus of [403, 503]) {
    for (const outcome of ["answered", "ended"] as const) {
      test(`successor3: remote ${outcome} triage ignores unrelated local ${localStatus}`, async () => {
        const remote = session(`remote-${outcome}-${localStatus}`, { inputRequired: true });
        const payload = { revision: 1, sessions: [remote] };
        const harness = await bootApp({
          permission: "denied", initialSessions: [], initialListStatus: localStatus,
          clientConfig: config, remotePayload: payload, suffix: `remote-triage-${localStatus}-${outcome}`,
        });
        await settleUntil(() => harness.elements.sessionList.querySelector(".action-request") !== null, 100);
        harness.elements.sessionList.querySelector(".action-request")!.dispatchEvent(new Event("click"));
        await settleUntil(() => harness.embedCalls.length === 1, 100);
        const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
        harness.embedCalls[0]!.onStateChange!({
          phase: "live", endedReason: null, requestPending: true, responsePending: false, loading: null,
          gatewayHealth: health, relayHealth: health,
        });
        expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Hold → next");
        payload.revision += 1;
        payload.sessions = outcome === "ended" ? [] : [session(remote.instanceId)];
        harness.window.dispatchEvent(new Event("online"));
        await settleUntil(() => harness.body.querySelector(".triage-copy")?.textContent?.includes(outcome === "ended" ? "Session ended" : "Answered") === true, 100);
        expect(harness.embedCalls).toHaveLength(1);
        harness.window.dispatchEvent(new Event("pagehide"));
      });
    }
  }

  for (const failure of [404, 409, 503, "network"] as const) {
    test(`successor3: remote Next ask ${failure} retains target ownership and list-only recovery`, async () => {
      const home = session(`next-home-${failure}`, { inputRequired: true });
      const remote = session(`next-remote-${failure}`, { inputRequired: true });
      const expiryRefresh = Promise.withResolvers<void>();
      let remoteReads = 0;
      const harness = await bootApp({
        permission: "denied", initialSessions: [home], remoteSessions: [remote],
        clientConfig: config, suffix: `next-remote-failure-${failure}`,
        remoteResponse: async () => {
          if (++remoteReads > 1 && (failure === 404 || failure === 409)) await expiryRefresh.promise;
          return Response.json({ revision: 1, sessions: [remote] });
        },
        launchResponse: async (path, init) => {
          if (path.startsWith("https://remote.example")) {
            if (failure === "network") throw new TypeError("connection lost");
            return new Response(null, { status: failure });
          }
          const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
          return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
        },
      });
      await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 100);
      const hero = harness.elements.sessionList.querySelector(".queue-hero")!;
      const open = hero.dataset.sourceKey === "local\0https://sessions.example" ? hero.querySelector(".action-request")
        : harness.elements.sessionList.querySelectorAll(".queue-row").find(row => row.dataset.sourceKey === "local\0https://sessions.example");
      open!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.embedCalls.length === 1, 100);
      const answered = session(home.instanceId);
      harness.setList(2, [answered]);
      harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: answered });
      expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Next ask →");
      const reads = harness.fetchPaths.filter(path => path === "https://remote.example/api/v1/sessions").length;
      harness.body.querySelector(".triage-action")!.dispatchEvent(new Event("click"));
      for (let i = 0; i < 100; i++) await Promise.resolve();
      const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
      harness.embedCalls[0]!.onStateChange!({
        phase: "live", endedReason: null, requestPending: false, responsePending: false, loading: null,
        gatewayHealth: health, relayHealth: health,
      });
      expect(harness.body.querySelector(".triage-copy")?.textContent).toContain("Remote:");
      expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Sessions");
      if (failure === 404 || failure === 409) {
        expect(harness.fetchPaths.filter(path => path === "https://remote.example/api/v1/sessions").length).toBeGreaterThan(reads);
      }
      harness.body.querySelector(".triage-action")!.dispatchEvent(new Event("click"));
      expect(harness.elements.fleetStatus.textContent).toContain("Remote:");
      const launches = harness.launchRequests.length;
      if (failure === 404 || failure === 409) {
        expiryRefresh.resolve();
        for (let i = 0; i < 100; i++) await Promise.resolve();
        expect(harness.elements.fleetStatus.hidden).toBeTrue();
      } else {
        const refresh = harness.elements.fleetStatus.querySelector(".status-action")!;
        expect(refresh.textContent).toBe("Refresh host");
        const refreshReads = harness.fetchPaths.length;
        refresh.dispatchEvent(new Event("click"));
        for (let i = 0; i < 100; i++) await Promise.resolve();
        expect(harness.fetchPaths.slice(refreshReads)).toEqual(["https://remote.example/api/v1/sessions"]);
      }
      expect(harness.launchRequests).toHaveLength(launches);
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  for (const failure of [409, 503, "discard"] as const) {
    test(`successor3: local preview ${failure} consumes its snapshot before withdrawal or scope change`, async () => {
      const gate = Promise.withResolvers<void>();
      const local = session(`preview-${failure}`, { inputRequired: true });
      const harness = await bootApp({
        permission: "denied", initialSessions: [local], clientConfig: config,
        remoteSessions: [session("preview-away")], suffix: `preview-settlement-${failure}`,
        launchResponse: async (path, init) => {
          if (path.startsWith("https://remote.example")) {
            return Response.json({ ...JSON.parse(String(init.body)), capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
          }
          await gate.promise;
          return failure === "discard" ? Response.json({ ...JSON.parse(String(init.body)), capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") })
            : new Response(null, { status: failure });
        },
      });
      harness.elements.sessionList.querySelector(".action-request")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.launchRequests.length === 1, 100);
      if (failure === 409) harness.setList(2, [], 403);
      if (failure === "discard") {
        harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: session(local.instanceId) });
      }
      gate.resolve();
      for (let i = 0; i < 100; i++) await Promise.resolve();
      expect(harness.elements.trayHost.open).toBeFalse();
      if (failure === 409) expect(harness.elements.statusBanner.dataset.kind).toBe("unauthorized");
      harness.elements.hostPicker.value = "remote\0https://remote.example";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.embedCalls.length === 1, 100);
      harness.window.dispatchEvent(new Event("popstate"));
      expect(harness.elements.hostPicker.value).toBe("remote\0https://remote.example");
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  test("successor3: a fresh empty remote renders after local authorization withdrawal", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [], initialListStatus: 403,
      clientConfig: config, remoteSessions: [], suffix: "remote-empty-local-denied",
    });
    await settleUntil(() => harness.pendingDelays().includes(10_000), 100);
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    expect(harness.elements.emptyState.hidden).toBeFalse();
    expect(harness.elements.emptyState.textContent).toContain("No sessions on this host");
    expect(harness.elements.emptyState.querySelector(".status-action")?.textContent).toBe("All hosts");
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("successor3: quiet revalidation retains an empty observation clock", async () => {
    const previousNow = Date.now;
    Date.now = () => new Date("2026-10-25T01:30:00Z").getTime();
    try {
      const harness = await bootApp({ permission: "denied", initialSessions: [], suffix: "empty-revalidation-clock" });
      const retained = `No sessions as of ${sourceAvailability("fresh", Date.now()).time}`;
      harness.hangNextListRequest();
      harness.setVisibility("hidden");
      harness.freeze();
      harness.setVisibility("visible");
      expect(harness.elements.emptyState.textContent).toContain(retained);
      expect(harness.elements.emptyState.textContent).toContain("Checking for updates");
      harness.window.dispatchEvent(new Event("pagehide"));
    } finally { Date.now = previousNow; }
  });

  test("council476: a remote request mount preserves the local first-snapshot fault and retry", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [], initialListStatus: 503, clientConfig: config,
      remoteSessions: [session("remote-while-local-down", { inputRequired: true })], suffix: "remote-mount-local-retry",
    });
    await settleUntil(() => harness.elements.sessionList.querySelector(".action-request") !== null, 100);
    harness.elements.sessionList.querySelector(".action-request")!.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.embedCalls.length === 1, 100);
    expect(harness.elements.statusBanner.dataset.kind).toBe("desktop");
    const retry = harness.pendingDelays().find(delay => delay <= 4_000);
    expect(retry).toBeDefined();
    harness.setList(2, []);
    harness.window.runTimersWithDelay(retry!);
    await settleUntil(() => FakeEventSource.instances.length === 1, 100);
    expect(harness.elements.statusBanner.hidden).toBeTrue();
    expect(harness.embedCalls).toHaveLength(1);
    expect(harness.elements.trayHost.dataset.panel).toBe("request");
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  for (const failure of [404, 409, 503, "network"] as const) {
    test(`council476: remote launch ${failure} never replaces the local fault`, async () => {
      const harness = await bootApp({
        permission: "denied", initialSessions: [], initialListStatus: 503, clientConfig: config,
        remoteSessions: [session("remote-action-failure")], suffix: `remote-action-${failure}`,
        launchResponse: async () => {
          if (failure === "network") throw new TypeError("synthetic remote failure");
          return new Response(null, { status: failure });
        },
      });
      await settleUntil(() => harness.elements.sessionList.querySelector(".working-row") !== null, 100);
      harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.launchRequests.length === 1, 100);
      for (let i = 0; i < 100; i++) await Promise.resolve();
      expect(harness.elements.statusBanner.dataset.kind).toBe("desktop");
      if (failure === 404 || failure === 409) expect(harness.elements.fleetStatus.hidden).toBeTrue();
      else expect(harness.elements.fleetStatus.textContent).toContain("Remote:");
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  for (const multiple of [false, true]) {
    test(`council476: All hosts names withdrawn observations (${multiple ? "fleet" : "single"})`, async () => {
      const harness = await bootApp({
        permission: "denied", initialSessions: [session("all-withdrawn")],
        ...(multiple ? { clientConfig: config } : {}), suffix: `all-withdrawn-${multiple}`,
      });
      harness.setList(2, [], 403);
      harness.window.dispatchEvent(new Event("online"));
      await settleUntil(() => harness.elements.statusBanner.dataset.kind === "unauthorized", 100);
      harness.setOnline(false);
      harness.window.dispatchEvent(new Event("offline"));
      expect(harness.elements.emptyState.textContent).toContain("Session list withdrawn");
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  test.each([0, 1])("council476: All hosts names an expired list instead of an unobserved empty directory (clock step %i ms)", async clockStep => {
    const previousNow = Date.now;
    const initialNow = Date.parse("2026-10-25T01:30:00Z");
    let reads = 0;
    Date.now = () => initialNow + clockOffset + reads++ * clockStep;
    let harness: BrowserHarness | undefined;
    try {
      harness = await bootApp({
        permission: "denied", initialSessions: [], clientConfig: config,
        remoteSessions: [session("all-expired")], suffix: `all-expired-${clockStep}`,
      });
      const page = harness;
      await settleUntil(() => page.elements.directoryCount.textContent === "Live · 1", 100);
      page.setRemoteStatus(503);
      page.window.dispatchEvent(new Event("online"));
      // Stale observation and timer arming can cross a millisecond: run the remaining grace.
      const graceDelay = 35_000 - clockStep;
      await settleUntil(() => page.pendingDelays().includes(graceDelay), 100);
      page.advanceClock(35_001);
      page.window.runTimersWithDelay(graceDelay);
      await Promise.resolve();
      expect(page.elements.emptyState.textContent).toContain("Session lists expired");
    } finally {
      harness?.window.dispatchEvent(new Event("pagehide"));
      Date.now = previousNow;
    }
  });

  for (const exit of ["denied", "scope-cancel"] as const) {
    test(`council476: ${exit} request tray restores the directory snapshot before another scope opens`, async () => {
      const gate = Promise.withResolvers<void>();
      const harness = await bootApp({
        permission: "denied", initialSessions: [session("snapshot-home")], clientConfig: config,
        remoteSessions: [session("snapshot-remote", { inputRequired: true })], suffix: `snapshot-restore-${exit}`,
        launchResponse: async (path, init) => {
          if (path.startsWith("https://remote.example")) {
            if (exit === "scope-cancel") await gate.promise;
            return new Response(null, { status: 403 });
          }
          const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
          return Response.json({ ...body, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
        },
      });
      await settleUntil(() => harness.elements.directoryCount.textContent === "1 waiting", 100);
      harness.elements.hostPicker.value = "remote\0https://remote.example";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      harness.elements.sessionList.querySelector(".action-request")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.launchRequests.length === 1, 100);
      if (exit === "denied") await settleUntil(() => harness.elements.fleetStatus.textContent?.includes("Access withdrawn") === true, 100);
      harness.elements.hostPicker.value = "local\0https://sessions.example";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      gate.resolve();
      harness.elements.sessionList.querySelector(".working-row")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.embedCalls.length === 1, 100);
      harness.body.querySelector(".shell-back")!.dispatchEvent(new Event("click"));
      // The fake history has no browser traversal; deliver the resulting restoration event.
      harness.window.dispatchEvent(new Event("popstate"));
      await settleUntil(() => harness.body.querySelector(".gateway-shell") === null, 100);
      expect(harness.elements.hostPicker.value).toBe("local\0https://sessions.example");
      harness.window.dispatchEvent(new Event("pagehide"));
    });
  }

  for (const localFailure of [false, true]) {
    test(`counterexample: remote launch denial owns only its row (${localFailure ? "local fault retained" : "healthy local"})`, async () => {
      const harness = await bootApp({
        permission: "denied", initialSessions: [session("denied-launch-home")],
        remoteSessions: [session("denied-launch-away")], clientConfig: config,
        suffix: `remote-denial-owner-${localFailure}`,
        launchResponse: async () => new Response(null, { status: 403 }),
      });
      await settleUntil(() => harness.elements.directoryCount.textContent === "Live · 2", 100);
      if (localFailure) harness.disconnectEvents();
      harness.elements.hostPicker.value = "remote\0https://remote.example";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      harness.elements.sessionList.querySelector(".working-row")?.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.elements.fleetStatus.children[0]?.dataset.state === "forbidden", 100);
      expect(harness.elements.statusBanner.dataset.kind).toBe(localFailure ? "gateway" : "ready");
      expect(harness.elements.statusBanner.hidden).toBe(!localFailure);
      expect(harness.elements.fleetStatus.children).toHaveLength(1);
      expect(harness.elements.fleetStatus.querySelector("button")).toBeNull();
      harness.elements.hostPicker.value = "all";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
      harness.setVisibility("hidden");
    });
  }

  test("counterexample: authorization withdrawal cannot certify an empty local observation after offline", async () => {
    const home = session("withdrawn-observation");
    const harness = await bootApp({
      permission: "denied", initialSessions: [home], clientConfig: config, remoteSessions: [], suffix: "withdrawn-then-offline",
    });
    harness.elements.hostPicker.value = "local\0https://sessions.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    harness.setList(2, [], 403);
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "unauthorized", 100);
    harness.setOnline(false);
    harness.window.dispatchEvent(new Event("offline"));
    expect(harness.elements.emptyState.textContent).toContain("Session list withdrawn");
    expect(harness.elements.emptyState.textContent).not.toContain("No sessions as of");
    expect(harness.elements.statusBanner.textContent).toContain("The previous session list was withdrawn.");
    expect(harness.elements.statusBanner.textContent).not.toContain("List as of");
    harness.setOnline(true);
    harness.setList(3, []);
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.elements.emptyState.textContent?.includes("No sessions on this host") === true, 100);
    expect(harness.elements.emptyState.textContent).not.toContain("withdrawn");
    harness.setVisibility("hidden");
  });

  test("404 is silent local-only; invalid configuration has one banner owner and no fleet row", async () => {
    const local = session("bootstrap-local-0001");
    const older = await bootApp({ permission: "denied", initialSessions: [local], suffix: "bootstrap-404" });
    expect(older.elements.fleetStatus.hidden).toBeTrue();
    for (const [index, clientConfig] of [
      { ...config, version: 2 },
      { ...config, local: { ...config.local, origin: "https://wrong.example" } },
      { ...config, extra: true },
    ].entries()) {
      const harness = await bootApp({ permission: "denied", initialSessions: [local], clientConfig, suffix: `bootstrap-invalid-${index}` });
      expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
      expect(harness.elements.statusBanner.dataset.kind).toBe("configuration");
      expect(harness.elements.statusBanner.children).toHaveLength(1);
      expect(harness.elements.statusBanner.textContent).toContain("Fleet configuration unavailable");
      expect(harness.elements.fleetStatus.children).toHaveLength(0);
      harness.failNextListRequest();
      harness.elements.statusBanner.querySelector("button")?.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.elements.statusBanner.dataset.kind === "tailnet", 100);
      expect(harness.elements.statusBanner.children).toHaveLength(1);
      expect(harness.elements.fleetStatus.children).toHaveLength(0);
      expect(harness.fetchPaths.some(path => path.startsWith("https://remote.example"))).toBeFalse();
    }
  });

  test("failed configuration preserves inert remote Hold and Hide records until an authoritative bootstrap", async () => {
    const waiting = session("bootstrap-held-0001", { inputRequired: true });
    const working = session("bootstrap-hidden-0001");
    const held = {
      sourceId: "remote", sourceOrigin: "https://remote.example", instanceId: waiting.instanceId,
      requestId: waiting.ask!.requestId, heldAt: "2026-07-21T10:00:00.000Z",
    };
    const dismissed = {
      sourceId: "remote", sourceOrigin: "https://remote.example", instanceId: working.instanceId,
      generation: working.generation, dismissedAt: "2026-07-21T10:00:00.000Z",
    };
    const storage = new FakeStorage();
    const heldBytes = JSON.stringify([held], null, 2);
    const dismissedBytes = JSON.stringify([dismissed], null, 2);
    storage.setItem("omp.sessions.held-asks.v2", heldBytes);
    storage.setItem("omp.sessions.dismissed.v2", dismissedBytes);
    const failed = await bootApp({
      permission: "denied", initialSessions: [waiting, working], storage,
      clientConfigStatus: 500, suffix: "bootstrap-preserve-remote",
    });
    expect(storage.getItem("omp.sessions.held-asks.v2")).toBe(heldBytes);
    expect(storage.getItem("omp.sessions.dismissed.v2")).toBe(dismissedBytes);
    expect(failed.elements.sessionList.querySelectorAll(".held-row")).toHaveLength(0);
    expect(failed.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    expect(failed.elements.sessionList.querySelector(".queue-hero")?.dataset.sourceKey).toBe("local\0https://sessions.example");
    expect(failed.fetchPaths.some(path => path.startsWith("https://remote.example"))).toBeFalse();
    // A local action must also preserve the inert remote records in the whole-map write.
    openHeroOptions(failed)?.dispatchEvent(new Event("click"));
    failed.elements.sessionList.querySelector(".dismiss-session")?.dispatchEvent(new Event("click"));
    expect(JSON.parse(storage.getItem("omp.sessions.held-asks.v2")!)).toContainEqual(held);
    expect(JSON.parse(storage.getItem("omp.sessions.dismissed.v2")!)).toContainEqual(dismissed);
    const recovered = await bootApp({
      permission: "denied", initialSessions: [waiting, working], remoteSessions: [waiting, working],
      storage, clientConfig: config, suffix: "bootstrap-rebind-remote",
    });
    await settleUntil(() => recovered.elements.sessionList.querySelectorAll(".held-row").length === 2, 100);
    recovered.elements.hostPicker.value = "remote\0https://remote.example";
    recovered.elements.hostPicker.dispatchEvent(new Event("change"));
    expect(recovered.elements.sessionList.querySelectorAll(".held-row")).toHaveLength(1);
    expect(recovered.elements.sessionList.querySelector(".held-row")?.dataset.sourceKey).toBe("remote\0https://remote.example");
    expect(recovered.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(0);
    expect(recovered.elements.sessionList.querySelector(".dismissed-control")?.querySelector("span")?.textContent).toBe("1 hidden on this device");
    recovered.setVisibility("hidden");
  });

  test("oversized local and remote launch bodies fail without mounting and leave the directory usable", async () => {
    for (const source of ["local", "remote"]) {
      const current = session("bounded-launch-0001");
      let oversized = true;
      const harness = await bootApp({
        permission: "denied", initialSessions: [current], remoteSessions: [current],
        clientConfig: config, suffix: `launch-body-bound-${source}`,
        async launchResponse(_path, init): Promise<Response> {
          const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
          return Response.json({
            mode: body.mode, generation: body.generation,
            capability: oversized ? "x".repeat(MAX_FRAME_BYTES + 1) : ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__"),
          });
        },
      });
      await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 2, 100);
      harness.elements.hostPicker.value = source === "local" ? "local\0https://sessions.example" : "remote\0https://remote.example";
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      let mark = harness.timerMark();
      harness.elements.sessionList.querySelector(".working-row")?.dispatchEvent(new Event("click"));
      const owner = source === "local" ? harness.elements.statusBanner : harness.elements.fleetStatus;
      await settleUntil(() => owner.textContent?.includes("The gateway returned an invalid launch response.") === true, 100);
      if (source === "remote") expect(harness.elements.statusBanner.hidden).toBeTrue();
      expect(harness.embedCalls).toHaveLength(0);
      expect(harness.elements.sessionList.querySelector(".working-row")?.disabled).toBeFalse();
      expect(harness.pendingDelaysSince(mark)).not.toContain(10_000);
      oversized = false;
      mark = harness.timerMark();
      harness.elements.sessionList.querySelector(".working-row")?.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.embedCalls.length === 1, 100);
      if (source === "remote") expect(harness.elements.fleetStatus.hidden).toBeTrue();
      expect(harness.pendingDelaysSince(mark)).not.toContain(10_000);
      harness.window.dispatchEvent(new Event("pagehide"));
    }
  });

  for (const source of ["local", "remote"]) test(`audit: ${source} launch deadlines abort stalled headers and bodies through the gateway-unavailable path`, async () => {
    for (const stage of ["headers", "body"]) {
      const current = session("stalled-launch-0001");
      let bodyStarted = false;
      const harness = await bootApp({
        permission: "denied", initialSessions: source === "local" ? [current] : [], remoteSessions: source === "remote" ? [current] : [],
        clientConfig: config, suffix: `launch-timeout-${source}-${stage}`,
        async launchResponse(_path, init): Promise<Response> {
          if (stage === "headers") {
            const { promise, reject } = Promise.withResolvers<Response>();
            init.signal!.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
            return await promise;
          }
          return new Response(new ReadableStream<Uint8Array>({
            start(controller): void {
              bodyStarted = true;
              init.signal!.addEventListener("abort", () => controller.error(new DOMException("aborted", "AbortError")), { once: true });
            },
          }));
        },
      });
      await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 1, 100);
      const mark = harness.timerMark();
      harness.elements.sessionList.querySelector(".working-row")?.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.launchRequests.length === 1, 100);
      if (stage === "body") await settleUntil(() => bodyStarted, 100);
      expect(harness.pendingDelaysSince(mark)).toContain(10_000);
      harness.runTimersSince(mark);
      const failure = source === "local" ? harness.elements.statusBanner : harness.elements.fleetStatus;
      await settleUntil(() => failure.textContent?.includes("Gateway unavailable.") === true, 100);
      expect(harness.launchRequests[0]?.init.signal?.aborted).toBeTrue();
      expect(failure.textContent).toContain("Gateway unavailable. Check your tailnet connection and try again.");
      expect(harness.embedCalls).toHaveLength(0);
      expect(harness.elements.sessionList.querySelector(".working-row")?.disabled).toBeFalse();
      expect(harness.pendingDelaysSince(mark)).not.toContain(10_000);
      harness.setVisibility("hidden");
    }
  });

  for (const path of ["/api/v1/push/config", "/api/v1/push/subscription"]) {
    test(`audit: stalled ${path} settles background alert initialization within five seconds`, async () => {
      let signal: AbortSignal | undefined;
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, initialSessions: [], suffix: `audit-timeout-${path.split("/").at(-1)}`,
        pushResponse: async (request, init) => {
          if (request !== path) return Response.json({ version: 2, applicationServerKey: "V".repeat(87), subscriptionCount: 0 });
          signal = init.signal ?? undefined;
          return await new Promise<Response>((_resolve, reject) => {
            signal?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")), { once: true });
          });
        },
        beforeNotificationReady: async clock => {
          for (let turn = 0; turn < 100; turn++) await Promise.resolve();
          clock.runTimersWithDelay(5_000);
        },
      });
      try {
        expect(harness.elements.notificationButton.textContent).toBe("Background alerts unavailable");
        expect(signal?.aborted).toBeTrue();
        expect(harness.pendingDelays()).not.toContain(5_000);
      } finally { harness.setVisibility("hidden"); }
    });
  }

  test("a forbidden remote Next ask preserves the local shell and offers an explicit return to Sessions", async () => {
    const home = session("withdrawn-home-0001", { inputRequired: true });
    const remote = session("withdrawn-remote-0001", { inputRequired: true });
    const harness = await bootApp({
      permission: "denied", initialSessions: [home], remoteSessions: [remote],
      clientConfig: config, suffix: "withdrawn-next-host",
      async launchResponse(path, init): Promise<Response> {
        if (path.startsWith("https://remote.example")) return new Response(null, { status: 403 });
        const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
        return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
      },
    });
    await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 100);
    const hero = harness.elements.sessionList.querySelector(".queue-hero");
    const openHome = hero?.dataset.sourceKey === "local\0https://sessions.example"
      ? hero.querySelector(".action-request")
      : harness.elements.sessionList.querySelectorAll(".queue-row").find(row => row.dataset.sourceKey === "local\0https://sessions.example");
    expect(openHome).toBeDefined();
    openHome?.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.embedCalls.length === 1, 100);
    const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
    harness.embedCalls[0]?.onStateChange?.({
      phase: "live", endedReason: null, requestPending: true, responsePending: false, loading: null,
      gatewayHealth: health, relayHealth: health,
    });
    const answered = session(home.instanceId);
    harness.setList(2, [answered]);
    harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: answered });
    expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Next ask →");
    harness.body.querySelector(".triage-action")?.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.body.querySelector(".triage-copy")?.textContent === "Access withdrawn on Remote. Choose another session.", 100);
    expect(harness.disposals.count).toBe(0);
    expect(harness.embedCalls).toHaveLength(1);
    expect(harness.body.querySelector(".shell-host")?.textContent).toBe("Home");
    expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Sessions");
    harness.body.querySelector(".triage-action")?.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.elements.fleetStatus.children.some(row => row.dataset.state === "forbidden"), 100);
    expect(harness.body.querySelector(".gateway-shell")).toBeNull();
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    harness.setVisibility("hidden");
  });

  test("a same-source forbidden Control upgrade still disposes the remote shell", async () => {
    let launches = 0;
    const harness = await bootApp({
      permission: "denied", initialSessions: [], remoteSessions: [session("withdrawn-upgrade-0001")],
      clientConfig: config, suffix: "withdrawn-same-host",
      async launchResponse(_path, init): Promise<Response> {
        if (++launches === 2) return new Response(null, { status: 403 });
        const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
        return Response.json({ mode: body.mode, generation: body.generation, capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
      },
    });
    await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 1, 100);
    harness.elements.sessionList.querySelector(".working-row")?.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.embedCalls.length === 1, 100);
    const mark = harness.timerMark();
    harness.body.querySelector(".shell-control")?.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.disposals.count === 1, 100);
    expect(harness.embedCalls).toHaveLength(1);
    expect(harness.body.querySelector(".gateway-shell")).toBeNull();
    expect(harness.elements.fleetStatus.children.some(row => row.dataset.state === "forbidden")).toBeTrue();
    expect(harness.pendingDelaysSince(mark)).not.toContain(10_000);
    harness.setVisibility("hidden");
  });

  test("colliding ids have independent held records and remote Hold never closes home notifications", async () => {
    const waiting = session("fleet-collision-0001", { inputRequired: true });
    const harness = await bootApp({
      permission: "denied", initialSessions: [waiting], remoteSessions: [waiting],
      clientConfig: config, suffix: "fleet-held-collision",
    });
    await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 100);
    const notification = harness.addNotification(`omp-attention-${waiting.instanceId}`, { version: 2, type: "attention", instanceId: waiting.instanceId, requestId: waiting.ask?.requestId });
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    expect(harness.elements.directoryCount.textContent).toBe("1 waiting");
    openHeroOptions(harness)?.dispatchEvent(new Event("click"));
    await Promise.resolve();
    expect(notification.closed).toBeFalse();
    harness.elements.hostPicker.value = "local\0https://sessions.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    expect(harness.elements.sessionList.querySelector(".queue-hero")).not.toBeNull();
    openHeroOptions(harness)?.dispatchEvent(new Event("click"));
    await settleUntil(() => notification.closed);
    const held = JSON.parse(harness.localStorage.getItem("omp.sessions.held-asks.v2")!);
    expect(held.map((record: { sourceId: string }) => record.sourceId).sort()).toEqual(["local", "remote"]);
    harness.elements.hostPicker.value = "all";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    expect(harness.elements.sessionList.querySelectorAll(".held-row")).toHaveLength(2);
    harness.setVisibility("hidden");
  });

  test("colliding dismissals, Undo, and picker counts stay source-scoped", async () => {
    const same = session("fleet-dismiss-0001");
    const harness = await bootApp({
      permission: "denied", initialSessions: [same], remoteSessions: [same],
      clientConfig: config, suffix: "fleet-dismiss-collision",
    });
    await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 2, 100);
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    harness.elements.sessionList.querySelector(".dismiss-session")?.dispatchEvent(new Event("click"));
    harness.elements.hostPicker.value = "all";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(1);
    expect(harness.elements.sessionList.querySelector(".working-row")?.dataset.sourceKey).toBe("local\0https://sessions.example");
    harness.elements.undoButton.dispatchEvent(new Event("click"));
    expect(harness.elements.sessionList.querySelectorAll(".working-row")).toHaveLength(2);
    harness.setVisibility("hidden");
  });

  test("one interruption has one banner owner while quiet refresh has no failure row or Retry", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [session("freshness-home-0001")],
      remoteSessions: [session("freshness-away-0001")], clientConfig: config, suffix: "freshness-ownership",
    });
    await settleUntil(() => harness.elements.directoryCount.textContent === "Live · 2", 100);
    harness.setVisibility("hidden");
    expect(harness.elements.fleetStatus.children).toHaveLength(0);
    harness.setVisibility("visible");
    expect(harness.elements.fleetStatus.children).toHaveLength(0);
    harness.disconnectEvents();
    expect(harness.elements.statusBanner.children).toHaveLength(1);
    expect(harness.elements.fleetStatus.children).toHaveLength(0);
    expect(harness.elements.directoryCount.textContent).toBe("Listed · 2");
    expect(harness.elements.directoryCount.className).toContain("count-pill-listed");
    expect(harness.elements.sessionList.querySelector(".working-row-frame")?.dataset.fresh).toBe("false");
    expect(harness.elements.sessionList.querySelector(".session-tile")?.dataset.state).toBe("unknown");
    const coverage = harness.elements.sessionList.querySelector(".all-clear-copy")?.textContent ?? "";
    expect(coverage).not.toContain("Home");
    expect(coverage).not.toContain("Remote");
    harness.setVisibility("hidden");
  });

  test("failed sources share byte-identical list-as-of timestamps with the banner and cached rows", async () => {
    const originalNow = Date.now;
    Date.now = () => Date.parse("2026-10-25T01:30:00Z");
    try {
      const harness = await bootApp({
        permission: "denied", initialSessions: [session("clock-home-0001")],
        remoteSessions: [session("clock-away-0001")], clientConfig: config, suffix: "freshness-clocks",
      });
      await settleUntil(() => harness.elements.directoryCount.textContent === "Live · 2", 100);
      harness.setRemoteStatus(503);
      harness.window.dispatchEvent(new Event("online"));
      await settleUntil(() => harness.elements.fleetStatus.children[0]?.dataset.state === "stale", 100);
      await settleUntil(() => FakeEventSource.instances.length === 2, 100);
      harness.disconnectEvents();
      const clock = /List as of ([^.]+)\./u.exec(harness.elements.statusBanner.textContent ?? "")?.[1];
      expect(clock).toBeDefined();
      expect(harness.elements.statusBanner.children).toHaveLength(1);
      expect(harness.elements.fleetStatus.children).toHaveLength(1);
      expect(harness.elements.fleetStatus.textContent).toContain(`List as of ${clock}.`);
      expect(harness.elements.sessionList.querySelectorAll(".session-freshness").every(node => node.textContent === `List as of ${clock}.`)).toBeTrue();
      harness.setVisibility("hidden");
    } finally { Date.now = originalNow; }
  });

  test("empty and filtered incomplete coverage stay truthful; forbidden sources offer no Retry", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [], clientConfig: config,
      remotePayload: { malformed: true }, suffix: "empty-incomplete",
    });
    await settleUntil(() => harness.elements.fleetStatus.children[0]?.dataset.state === "unavailable", 100);
    expect(harness.elements.emptyState.hidden).toBeFalse();
    expect(harness.elements.emptyState.textContent).toContain("No sessions to show yet");
    expect(harness.elements.sessionList.getAttribute("aria-label")).toBe("Listed OMP sessions");
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    expect(harness.elements.emptyState.hidden).toBeFalse();
    expect(harness.elements.emptyState.textContent).toContain("This host has not been checked");
    expect(harness.elements.emptyState.querySelector("button")?.textContent).toBe("All hosts");
    harness.setRemoteStatus(403);
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.elements.fleetStatus.children[0]?.dataset.state === "forbidden", 100);
    expect(harness.elements.fleetStatus.querySelector("button")).toBeNull();
    harness.setVisibility("hidden");
  });

  test("offline recovery without an online event resumes remote polling and keeps the retained clock", async () => {
    const previousNow = Date.now;
    const now = previousNow();
    // This test asserts exact fake-timer delays; coverage must not let real elapsed milliseconds
    // shorten the retained observation's 35-second deadline between boot and interruption.
    Date.now = () => now;
    let harness: BrowserHarness | undefined;
    try {
      const home = session("offline-fleet-home");
      harness = await bootApp({
        permission: "denied", initialSessions: [home], remoteSessions: [session("offline-fleet-away")],
        clientConfig: config, suffix: "offline-fleet-recovery",
      });
      const active = harness;
      await settleUntil(() => active.elements.directoryCount.textContent === "Live · 2", 100);
      harness.setRemoteStatus(503);
      harness.setList(2, [home], 503);
      harness.setOnline(false);
      harness.window.dispatchEvent(new Event("offline"));
      await settleUntil(() => active.pendingDelays().includes(35_000), 100);
      const facts = harness.elements.sessionList.querySelectorAll(".session-freshness");
      expect(facts).toHaveLength(2);
      expect(facts.every(fact => fact.textContent?.startsWith("List as of "))).toBeTrue();
      expect(harness.elements.statusBanner.children).toHaveLength(1);
      expect(harness.elements.fleetStatus.children).toHaveLength(0);
      harness.setOnline(true); // Deliberately do not dispatch `online`.
      harness.setRemoteStatus(200);
      harness.setList(3, [home]);
      harness.runTimers();
      await settleUntil(() => active.elements.directoryCount.textContent === "Live · 2", 100);
      const requests = harness.fetchPaths.filter(path => path === "https://remote.example/api/v1/sessions").length;
      harness.window.runTimersWithDelay(10_000);
      await settleUntil(() => active.fetchPaths.filter(path => path === "https://remote.example/api/v1/sessions").length > requests, 100);
      expect(harness.elements.statusBanner.hidden).toBeTrue();
    } finally {
      harness?.setVisibility("hidden");
      Date.now = previousNow;
    }
  });

  test("a retained empty observation says when it was empty, not never checked", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [], remoteSessions: [], clientConfig: config, suffix: "retained-empty",
    });
    harness.setRemoteStatus(503);
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.elements.fleetStatus.children[0]?.dataset.state === "stale", 100);
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    const time = /List as of ([^.]+)\./u.exec(harness.elements.fleetStatus.textContent ?? "")?.[1];
    expect(time).toBeDefined();
    expect(harness.elements.emptyState.textContent).toContain(`No sessions as of ${time}`);
    expect(harness.elements.emptyState.textContent).not.toContain("has not been checked");
    expect(harness.elements.sessionList.getAttribute("aria-label")).toBe("Listed OMP sessions");
    harness.setVisibility("hidden");
  });

  test("held and answered feedback treats quiet revalidation as checking, not a failed host", async () => {
    for (const action of ["held-directory", "hold", "answered"] as const) {
      const waiting = session(`checking-${action}`, { inputRequired: true });
      const harness = await bootApp({
        permission: "denied", initialSessions: [waiting], remoteSessions: [], clientConfig: config,
        suffix: `checking-feedback-${action}`,
      });
      if (action === "held-directory") {
        openHeroOptions(harness)?.dispatchEvent(new Event("click"));
        harness.setVisibility("hidden");
        await Promise.resolve();
        expect(harness.elements.sessionList.querySelector(".all-held-summary")?.textContent).toContain("checking other hosts");
        expect(harness.elements.sessionList.textContent).not.toContain("unavailable");
      } else {
        harness.elements.sessionList.querySelector(".action-request")?.dispatchEvent(new Event("click"));
        await settleUntil(() => harness.embedCalls.length === 1, 100);
        const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
        harness.embedCalls[0]?.onStateChange?.({
          phase: "live", endedReason: null, requestPending: true, responsePending: false, loading: null,
          gatewayHealth: health, relayHealth: health,
        });
        harness.setVisibility("hidden");
        if (action === "hold") harness.body.querySelector(".triage-action")?.dispatchEvent(new Event("click"));
        else harness.emit("session_upsert", { type: "session_upsert", revision: 2, session: session(waiting.instanceId) });
        await settleUntil(() => harness.body.querySelector(".triage-copy")?.textContent?.includes("checking other hosts") === true, 100);
        expect(harness.body.querySelector(".triage-copy")?.textContent).not.toContain("unavailable");
      }
      harness.window.dispatchEvent(new Event("pagehide"));
    }
  });

  test("malformed remote data cannot assert fleet all-clear or erase home rows", async () => {
    const harness = await bootApp({
      permission: "denied", initialSessions: [session("fleet-home-0001")],
      clientConfig: config, remotePayload: { malformed: true }, suffix: "fleet-incomplete",
    });
    await settleUntil(() => harness.elements.fleetStatus.children[0]?.dataset.state === "unavailable", 100);
    expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("Host coverage incomplete");
    expect(harness.elements.sessionList.querySelector(".all-clear-copy")?.textContent).toBe("1 of 2 hosts up to date. Other sessions may be missing.");
    harness.elements.hostPicker.value = "local\0https://sessions.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("All clear");
    harness.setVisibility("hidden");
  });

  test("remote launch freezes the origin and options; 403 disposes only its active shell", async () => {
    const same = session("fleet-launch-0001");
    const harness = await bootApp({
      permission: "denied", initialSessions: [same], remoteSessions: [same],
      clientConfig: config, suffix: "fleet-launch-origin",
    });
    await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 2, 100);
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    harness.elements.sessionList.querySelector(".working-row")?.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.embedCalls.length === 1, 100);
    expect(harness.embedCalls).toHaveLength(1);
    expect(harness.launchRequests[0]).toMatchObject({
      path: `https://remote.example/api/v1/sessions/${same.instanceId}/launch`,
      init: { mode: "cors", credentials: "omit", cache: "no-store", redirect: "error" },
    });
    expect(harness.body.querySelector(".shell-host")?.textContent).toBe("Remote");
    expect(harness.embedCalls[0]?.probeGateway).toBeFunction();
    expect(harness.embedCalls[0]?.browserRecognitionEnabled).toBeFalse();
    harness.setRemoteStatus(403);
    harness.window.dispatchEvent(new Event("online"));
    await settleUntil(() => harness.disposals.count === 1, 100);
    expect(harness.body.querySelector(".gateway-shell")).toBeNull();
    expect(harness.elements.fleetStatus.children[0]?.dataset.state).toBe("forbidden");
    harness.setVisibility("hidden");
  });

  test("a changed selection discards a late launch result and notification intents never bind a remote collision", async () => {
    const gate = Promise.withResolvers<void>();
    const same = session("fleet-late-0001");
    const harness = await bootApp({
      permission: "denied", initialSessions: [same], remoteSessions: [same],
      clientConfig: config, suffix: "fleet-launch-late", launchGate: gate.promise,
    });
    await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 2, 100);
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    harness.elements.sessionList.querySelector(".working-row")?.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.launchRequests.length === 1, 100);
    harness.elements.hostPicker.value = "local\0https://sessions.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    gate.resolve();
    for (let i = 0; i < 30; i++) await Promise.resolve();
    expect(harness.embedCalls).toHaveLength(0);
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    const asking = session(same.instanceId, { inputRequired: true });
    harness.setList(2, [asking]);
    harness.notify({ version: 2, type: "attention", instanceId: same.instanceId, requestId: asking.ask!.requestId });
    await settleUntil(() => harness.embedCalls.length === 1, 100);
    expect(harness.embedCalls).toHaveLength(1);
    expect(harness.launchRequests[1]?.path).toBe(`/api/v1/sessions/${same.instanceId}/launch`);
    expect(harness.body.querySelector(".shell-host")?.textContent).toBe("Home");
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("remote bfcache resume keeps its binding even when the home directory is forbidden", async () => {
    const same = session("fleet-resume-0001");
    const harness = await bootApp({
      permission: "denied", initialSessions: [same], remoteSessions: [same],
      clientConfig: config, suffix: "fleet-remote-resume",
    });
    await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 2, 100);
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    harness.elements.sessionList.querySelector(".working-row")?.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.embedCalls.length === 1, 100);
    harness.window.dispatchEvent(new Event("pagehide"));
    harness.setList(2, [], 403);
    const show = new Event("pageshow");
    Object.defineProperty(show, "persisted", { value: true });
    harness.window.dispatchEvent(show);
    await settleUntil(() => harness.embedCalls.length === 2, 100);
    expect(harness.launchRequests.map(request => request.path)).toEqual([
      `https://remote.example/api/v1/sessions/${same.instanceId}/launch`,
      `https://remote.example/api/v1/sessions/${same.instanceId}/launch`,
    ]);
    expect(harness.body.querySelector(".shell-host")?.textContent).toBe("Remote");
    harness.window.dispatchEvent(new Event("pagehide"));
  });

  test("a foreground epoch change rejects an older launch even after fresh metadata arrives", async () => {
    const gate = Promise.withResolvers<void>();
    const same = session("fleet-epoch-0001");
    const harness = await bootApp({
      permission: "denied", initialSessions: [], remoteSessions: [same],
      clientConfig: config, suffix: "fleet-launch-epoch", launchGate: gate.promise,
    });
    await settleUntil(() => harness.elements.sessionList.querySelectorAll(".working-row").length === 1, 100);
    harness.elements.sessionList.querySelector(".working-row")?.dispatchEvent(new Event("click"));
    await settleUntil(() => harness.launchRequests.length === 1, 100);
    harness.setVisibility("hidden");
    harness.setVisibility("visible");
    await settleUntil(() => harness.elements.fleetStatus.hidden, 100);
    gate.resolve();
    for (let i = 0; i < 30; i++) await Promise.resolve();
    expect(harness.embedCalls).toHaveLength(0);
    harness.setVisibility("hidden");
  });

  test("Hold-to-next crosses colliding host identities only in its captured All hosts scope", async () => {
    for (const scope of ["all", "local\0https://sessions.example"]) {
      const same = session("fleet-hold-next-0001", { inputRequired: true });
      const harness = await bootApp({
        permission: "denied", initialSessions: [same], remoteSessions: [same],
        clientConfig: config, suffix: `fleet-hold-next-${scope === "all" ? "all" : "local"}`,
      });
      await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 100);
      harness.elements.hostPicker.value = scope;
      harness.elements.hostPicker.dispatchEvent(new Event("change"));
      harness.elements.sessionList.querySelector(".action-request")?.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.embedCalls.length === 1, 100);
      const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
      harness.embedCalls[0]?.onStateChange?.({
        phase: "live", endedReason: null, requestPending: true, responsePending: false, loading: null,
        gatewayHealth: health, relayHealth: health,
      });
      expect(harness.body.querySelector(".triage-action")?.textContent).toBe("Hold → next");
      harness.body.querySelector(".triage-action")?.dispatchEvent(new Event("click"));
      if (scope === "all") {
        await settleUntil(() => harness.embedCalls.length === 2, 100);
        expect(harness.launchRequests.map(request => request.path).sort()).toEqual([
          `/api/v1/sessions/${same.instanceId}/launch`,
          `https://remote.example/api/v1/sessions/${same.instanceId}/launch`,
        ]);
      } else {
        expect(harness.embedCalls).toHaveLength(1);
        expect(harness.body.querySelector(".triage-copy")?.textContent).toBe("Queue clear · 1 on hold — handle at desk");
      }
      harness.window.dispatchEvent(new Event("pagehide"));
    }
  });
});

interface RecoveryModel {
  revision: number;
  title: string;
  interrupted: boolean;
  online: boolean;
}

interface RecoveryReal {
  readonly harness: BrowserHarness;
  readonly instanceId: string;
  readonly capabilityCanary: string;
}

type RecoveryCommand = AsyncCommand<RecoveryModel, RecoveryReal>;

function activeModelStreams(): FakeEventSource[] {
  return FakeEventSource.instances.filter(source => !source.closed);
}

async function assertRecoveryInvariants(model: RecoveryModel, real: RecoveryReal): Promise<void> {
  await Promise.resolve();
  expect(activeModelStreams()).toHaveLength(1);

  const retryDelays = real.harness.pendingDelays().filter(delay => delay <= 30_000);
  expect(retryDelays.length).toBeLessThanOrEqual(1);
  expect(retryDelays.every(delay => delay >= 0 && delay <= 30_000)).toBeTrue();
  expect(real.harness.reloads.count).toBe(0);

  const observableSinks = JSON.stringify({
    fetchPaths: real.harness.fetchPaths,
    opened: real.harness.window.opened,
    replacedPaths: real.harness.replacedPaths,
    rowTitle: real.harness.elements.sessionList.querySelector(".row-title")?.textContent,
    status: real.harness.elements.statusBanner.textContent,
    workerMessages: real.harness.workerMessages,
  });
  expect(observableSinks).not.toContain(real.capabilityCanary);

  if (!model.interrupted) {
    expect(real.harness.elements.statusBanner.hidden).toBeTrue();
    expect(real.harness.elements.sessionList.querySelector(".row-title")?.textContent).toBe(
      model.title,
    );
  }
}

class InterruptStreamCommand implements RecoveryCommand {
  constructor(private readonly reportedOnline: boolean) {}

  check(model: Readonly<RecoveryModel>): boolean {
    return !model.interrupted;
  }

  async run(model: RecoveryModel, real: RecoveryReal): Promise<void> {
    real.harness.setOnline(this.reportedOnline);
    real.harness.disconnectEvents();
    model.interrupted = true;
    model.online = this.reportedOnline;
    await assertRecoveryInvariants(model, real);
  }

  toString(): string {
    return `SSE error (navigator.onLine=${String(this.reportedOnline)}, no online event)`;
  }
}

class RepeatStreamFailureCommand implements RecoveryCommand {
  constructor(private readonly repetitions: number) {}

  check(model: Readonly<RecoveryModel>): boolean {
    return model.interrupted;
  }

  async run(model: RecoveryModel, real: RecoveryReal): Promise<void> {
    const source = activeModelStreams()[0];
    if (source === undefined) throw new Error("missing interrupted native stream");
    for (let index = 0; index < this.repetitions; index += 1) source.onerror?.();
    await assertRecoveryInvariants(model, real);
  }

  toString(): string {
    return `repeat SSE error x${String(this.repetitions)}`;
  }
}

class LoseTimersCommand implements RecoveryCommand {
  constructor(private readonly elapsedMs: number) {}

  check(model: Readonly<RecoveryModel>): boolean {
    return model.interrupted;
  }

  async run(model: RecoveryModel, real: RecoveryReal): Promise<void> {
    real.harness.advanceClock(this.elapsedMs);
    await assertRecoveryInvariants(model, real);
  }

  toString(): string {
    return `freeze timers for ${String(this.elapsedMs)}ms`;
  }
}

class SetReportedOnlineWithoutEventCommand implements RecoveryCommand {
  constructor(private readonly online: boolean) {}

  check(): boolean {
    return true;
  }

  async run(model: RecoveryModel, real: RecoveryReal): Promise<void> {
    real.harness.setOnline(this.online);
    model.online = this.online;
    await assertRecoveryInvariants(model, real);
  }

  toString(): string {
    return `set navigator.onLine=${String(this.online)} without event`;
  }
}

class NativeReopenCommand implements RecoveryCommand {
  constructor(private readonly titleId: number) {}

  check(model: Readonly<RecoveryModel>): boolean {
    return model.interrupted;
  }

  async run(model: RecoveryModel, real: RecoveryReal): Promise<void> {
    const source = activeModelStreams()[0];
    if (source === undefined) throw new Error("missing native stream to reopen");
    const revision = model.revision + 1;
    const title = `native-reopen-${String(this.titleId)}-r${String(revision)}`;
    source.onopen?.();
    source.emit("snapshot", {
      type: "snapshot",
      revision,
      sessions: [session(real.instanceId, { title })],
    });
    await settleUntil(() => real.harness.elements.statusBanner.hidden);
    model.revision = revision;
    model.title = title;
    model.interrupted = false;
    await assertRecoveryInvariants(model, real);
  }

  toString(): string {
    return `native SSE reopen ${String(this.titleId)}`;
  }
}

class SnapshotFallbackCommand implements RecoveryCommand {
  constructor(private readonly titleId: number) {}

  check(model: Readonly<RecoveryModel>): boolean {
    return model.interrupted;
  }

  async run(model: RecoveryModel, real: RecoveryReal): Promise<void> {
    const revision = model.revision + 1;
    const title = `snapshot-fallback-${String(this.titleId)}-r${String(revision)}`;
    const fetchesBefore = real.harness.fetchPaths.length;
    real.harness.setList(revision, [session(real.instanceId, { title })]);
    real.harness.runTimers();
    await settleUntil(() => real.harness.fetchPaths.length > fetchesBefore);
    await settleUntil(() => activeModelStreams().length === 1);
    model.revision = revision;
    model.title = title;
    model.interrupted = false;
    await assertRecoveryInvariants(model, real);
  }

  toString(): string {
    return `snapshot retry ${String(this.titleId)}`;
  }
}

class HideResumeCommand implements RecoveryCommand {
  constructor(private readonly titleId: number) {}

  check(model: Readonly<RecoveryModel>): boolean {
    return model.interrupted;
  }

  async run(model: RecoveryModel, real: RecoveryReal): Promise<void> {
    const revision = model.revision + 1;
    const title = `resume-${String(this.titleId)}-r${String(revision)}`;
    const fetchesBefore = real.harness.fetchPaths.length;
    real.harness.setList(revision, [session(real.instanceId, { title })]);
    real.harness.setVisibility("hidden");
    real.harness.advanceClock(45_000);
    real.harness.setVisibility("visible");
    await settleUntil(() => real.harness.fetchPaths.length > fetchesBefore);
    await settleUntil(() => activeModelStreams().length === 1);
    model.revision = revision;
    model.title = title;
    model.interrupted = false;
    await assertRecoveryInvariants(model, real);
  }

  toString(): string {
    return `hide/resume ${String(this.titleId)}`;
  }
}

class FreshStreamSnapshotCommand implements RecoveryCommand {
  constructor(private readonly titleId: number) {}

  check(model: Readonly<RecoveryModel>): boolean {
    return !model.interrupted;
  }

  async run(model: RecoveryModel, real: RecoveryReal): Promise<void> {
    const revision = model.revision + 1;
    const title = `fresh-stream-${String(this.titleId)}-r${String(revision)}`;
    const source = activeModelStreams()[0];
    if (source === undefined) throw new Error("missing live stream");
    source.emit("snapshot", {
      type: "snapshot",
      revision,
      sessions: [session(real.instanceId, { title })],
    });
    model.revision = revision;
    model.title = title;
    await assertRecoveryInvariants(model, real);
  }

  toString(): string {
    return `fresh stream snapshot ${String(this.titleId)}`;
  }
}

class StaleStreamSnapshotCommand implements RecoveryCommand {
  check(model: Readonly<RecoveryModel>): boolean {
    return !model.interrupted;
  }

  async run(model: RecoveryModel, real: RecoveryReal): Promise<void> {
    const source = activeModelStreams()[0];
    if (source === undefined) throw new Error("missing live stream");
    source.emit("snapshot", {
      type: "snapshot",
      revision: Math.max(0, model.revision - 1),
      sessions: [session(real.instanceId, { title: "stale-snapshot-must-not-win" })],
    });
    await assertRecoveryInvariants(model, real);
  }

  toString(): string {
    return "stale stream snapshot";
  }
}

describe("stateful directory recovery model", () => {
  test("preserves recovery invariants across generated browser lifecycle sequences", async () => {
    let modelRun = 0;
    const setup = async (): Promise<{ model: RecoveryModel; real: RecoveryReal }> => {
      modelRun += 1;
      const instanceId = `recovery-model-${String(modelRun).padStart(4, "0")}`;
      const title = "model-initial-r1";
      const harness = await bootApp({
        permission: "denied",
        suffix: `recovery-model-${String(modelRun)}`,
        initialSessions: [session(instanceId, { title })],
      });
      const model = { revision: 1, title, interrupted: false, online: true };
      const real = {
        harness,
        instanceId,
        capabilityCanary: "MODEL_CAPABILITY_CANARY_8f6b10c2",
      };
      await assertRecoveryInvariants(model, real);
      return { model, real };
    };

    await fc.asyncModelRun(setup, [
      new InterruptStreamCommand(false),
      new LoseTimersCommand(120_000),
      new SetReportedOnlineWithoutEventCommand(true),
      new NativeReopenCommand(1),
      new FreshStreamSnapshotCommand(2),
      new StaleStreamSnapshotCommand(),
    ]);

    await fc.asyncModelRun(setup, [
      new InterruptStreamCommand(true),
      new RepeatStreamFailureCommand(4),
      new HideResumeCommand(3),
      new InterruptStreamCommand(true),
      new RepeatStreamFailureCommand(2),
      new SnapshotFallbackCommand(4),
    ]);

    const commandArbitraries: fc.Arbitrary<RecoveryCommand>[] = [
      fc.boolean().map(online => new InterruptStreamCommand(online)),
      fc.integer({ min: 1, max: 5 }).map(count => new RepeatStreamFailureCommand(count)),
      fc.integer({ min: 1_000, max: 180_000 }).map(elapsed => new LoseTimersCommand(elapsed)),
      fc.boolean().map(online => new SetReportedOnlineWithoutEventCommand(online)),
      fc.integer({ min: 1, max: 1_000 }).map(id => new NativeReopenCommand(id)),
      fc.integer({ min: 1, max: 1_000 }).map(id => new SnapshotFallbackCommand(id)),
      fc.integer({ min: 1, max: 1_000 }).map(id => new HideResumeCommand(id)),
      fc.integer({ min: 1, max: 1_000 }).map(id => new FreshStreamSnapshotCommand(id)),
      fc.constant(new StaleStreamSnapshotCommand()),
    ];

    await fc.assert(
      fc.asyncProperty(fc.commands(commandArbitraries, { maxCommands: 30 }), async commands => {
        await fc.asyncModelRun(setup, commands);
      }),
      { numRuns: 50 },
    );
  });
});

const fleetGrantId = "71000000-0000-4000-8000-000000000001";
const fleetVerifier = "FLEET_TEST_VERIFIER_".padEnd(43, "v");
const fleetExpiry = (): string => new Date(Date.now() + 30 * 24 * 60 * 60 * 1_000).toISOString();
const fleetPageConfig = {
  version: 1, local: { id: "local", label: "Home", origin: "https://sessions.example" },
  targets: [{ id: "remote", label: "Studio", origin: "https://remote.example" }],
  speech: { browserRecognition: false },
};

function notificationApi(initial: readonly FleetSourceStatus[]) {
  const api = {
    rows: [...initial],
    calls: [] as { path: string; method: string; body: Record<string, unknown>; init: RequestInit }[],
    activationFailure: undefined as { status: number; code: string } | undefined,
    unsupported: false,
    async respond(path: string, init: RequestInit): Promise<Response> {
      const body = JSON.parse(String(init.body)) as Record<string, unknown>;
      api.calls.push({ path, method: init.method ?? "GET", body, init });
      if (path.endsWith("/fleet/status")) return api.unsupported ? new Response(null, { status: 404 })
        : Response.json({ version: 1, sources: api.rows });
      if (path.endsWith("/fleet/grants")) return Response.json({ version: 1, grantId: fleetGrantId, verifier: fleetVerifier }, { status: 201 });
      if (path.endsWith("/activate")) {
        if (api.activationFailure !== undefined) return Response.json({ code: api.activationFailure.code }, { status: api.activationFailure.status });
        api.rows = api.rows.map(row => ({ ...row, state: "current", grantId: fleetGrantId, expiresAt: fleetExpiry() }));
        return new Response(null, { status: 204 });
      }
      if (path.endsWith("/revoke")) {
        api.rows = api.rows.map(row => row.grantId === undefined || !path.endsWith(`/${row.grantId}/revoke`) ? row : {
          sourceId: row.sourceId, selected: row.selected, state: "not_enrolled",
        });
        return new Response(null, { status: 204 });
      }
      if (path.endsWith("/recipient")) {
        const selected = (body.sources ?? []) as string[];
        const released = api.rows.filter(row => row.selected && !selected.includes(row.sourceId) && row.grantId !== undefined)
          .map(row => ({ sourceId: row.sourceId, grantId: row.grantId! }));
        api.rows = api.rows.map(row => ({ ...row, selected: selected.includes(row.sourceId) }));
        return Response.json({ version: 1, sources: selected, released });
      }
      return Response.json({ version: 1, grantId: fleetGrantId, expiresAt: fleetExpiry() },
        { status: path.endsWith("/renew") ? 200 : 201 });
    },
  };
  return api;
}

function setHostSwitch(harness: BrowserHarness, index: number, checked: boolean): void {
  const toggle = harness.elements.notificationHosts.querySelectorAll("input")[index]!;
  toggle.checked = checked;
  toggle.dispatchEvent(new Event("change"));
}

describe("fleet background notifications", () => {
  test("round 2 residual: a hidden tap waits for visibility and its source refresh, then is consumed once", async () => {
    const current = session("residual-hidden-remote", { inputRequired: true });
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const refresh = Promise.withResolvers<void>();
    let blocked = false;
    let snapshots = 0;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], fleetResponse: api.respond, suffix: "residual-hidden-held",
      remoteResponse: async () => {
        snapshots++;
        if (blocked) await refresh.promise;
        return Response.json({ revision: snapshots, sessions: [current] });
      },
    });
    try {
      await settleUntil(() => harness.workerMessages.some(message =>
        (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      harness.setVisibility("hidden");
      const before = api.calls.length;
      blocked = true;
      harness.notify({ version: 3, type: "attention", source: await fleetSourceBinding("remote", "https://remote.example"),
        instanceId: current.instanceId, requestId: current.ask!.requestId });
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(api.calls).toHaveLength(before);
      expect(harness.launchRequests).toHaveLength(0);
      const previousSnapshots = snapshots;
      harness.setVisibility("visible");
      await settleUntil(() => snapshots > previousSnapshots, 1_000);
      expect(harness.launchRequests).toHaveLength(0);
      refresh.resolve();
      await settleUntil(() => harness.embedCalls.length === 1, 1_000);
      harness.setVisibility("hidden");
      harness.setVisibility("visible");
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.launchRequests).toHaveLength(1);
      expect(harness.embedCalls).toHaveLength(1);
    } finally {
      refresh.resolve();
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      harness.setVisibility("hidden");
    }
  });

  for (const stage of ["status", "launch"] as const) {
    test(`round 2 residual: visibility changes during the tap's ${stage} await cannot discard its launch`, async () => {
      const current = session(`residual-visible-${stage}`, { inputRequired: true });
      const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
      const pending = Promise.withResolvers<void>();
      const visibilityRefresh = Promise.withResolvers<void>();
      let armed = false;
      let statusReads = 0;
      let awaiting = false;
      let blockSnapshots = false;
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [], suffix: `residual-tap-await-${stage}`,
        fleetResponse: async (path, init) => {
          if (armed && path.endsWith("/status") && ++statusReads === 2 && stage === "status") {
            awaiting = true;
            await pending.promise;
          }
          return await api.respond(path, init);
        },
        remoteResponse: async () => {
          if (blockSnapshots) await visibilityRefresh.promise;
          return Response.json({ revision: 1, sessions: [current] });
        },
        launchResponse: async (_path, init) => {
          if (stage === "launch") { awaiting = true; await pending.promise; }
          const body = JSON.parse(String(init.body)) as { mode: string; generation: number };
          return Response.json({ mode: body.mode, generation: body.generation,
            capability: ["VIEW", "CANARY", "VALUE", "0000000000000000"].join("__") });
        },
      });
      try {
        await settleUntil(() => harness.workerMessages.some(message =>
          (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
        armed = true;
        harness.notify({ version: 3, type: "attention", source: await fleetSourceBinding("remote", "https://remote.example"),
          instanceId: current.instanceId, requestId: current.ask!.requestId });
        await settleUntil(() => awaiting, 1_000);
        blockSnapshots = true;
        harness.setVisibility("hidden");
        harness.setVisibility("visible");
        for (let turn = 0; turn < 100; turn++) await Promise.resolve();
        pending.resolve();
        await settleUntil(() => harness.embedCalls.length === 1, 1_000);
        expect(harness.launchRequests).toHaveLength(1);
        expect(harness.launchRequests[0]!.init.signal!.aborted).toBeFalse();
        expect(harness.elements.statusBanner.dataset.kind).not.toBe("expired");
      } finally {
        pending.resolve();
        visibilityRefresh.resolve();
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
        harness.setVisibility("hidden");
      }
    });
  }

  for (const stage of ["renew", "recipient"] as const) {
    test(`round 2 residual: failed ${stage} of an unselected existing grant restores legacy mode`, async () => {
      const api = notificationApi([{ sourceId: "remote", state: "current", selected: false, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [], suffix: `residual-mode-existing-${stage}`,
        fleetResponse: async (path, init) => path.endsWith(`/${stage}`)
          ? new Response(null, { status: 503 }) : await api.respond(path, init),
      });
      try {
        await settleUntil(() => harness.workerMessages.some(message =>
          (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
        setHostSwitch(harness, 0, true);
        await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-error") !== null &&
          harness.elements.notificationHosts.querySelector("input")?.disabled === false, 1_000);
        expect(harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-mode").at(-1))
          .toEqual({ type: "omp-notification-mode", version: 3, fleet: false });
        expect(api.rows[0]!.selected).toBeFalse();
      } finally { harness.setVisibility("hidden"); }
    });
  }

  test("round 2 residual: failed Reconnect of the sole selected host retains fleet mode", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "unauthorized", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    api.activationFailure = { status: 503, code: "source_unreachable" };
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], fleetResponse: api.respond, suffix: "residual-mode-reconnect",
    });
    try {
      await settleUntil(() => harness.workerMessages.some(message =>
        (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
      harness.elements.notificationHosts.querySelector("button")!.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-error") !== null &&
        harness.elements.notificationHosts.querySelector("input")?.disabled === false, 1_000);
      expect(harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-mode").at(-1))
        .toEqual({ type: "omp-notification-mode", version: 3, fleet: true });
      expect(api.rows[0]!.selected).toBeTrue();
    } finally { harness.setVisibility("hidden"); }
  });

  test("round 2 residual: a failed post-attempt mode reset retries on the next visibility trigger", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: false, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    let failReset = false;
    let resets = 0;
    let workerFleet = false;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], suffix: "residual-mode-reset-retry",
      fleetResponse: async (path, init) => {
        if (path.endsWith("/renew")) { failReset = true; return new Response(null, { status: 503 }); }
        return await api.respond(path, init);
      },
      workerReply: message => {
        const request = message as { type: string; version: number; fleet?: boolean };
        if (request.type === "omp-notification-mode") {
          if (!request.fleet && failReset && ++resets === 1) return { type: "omp-notification-mode-failed", version: 3 };
          workerFleet = request.fleet!;
          return { type: "omp-notification-mode-set", version: 3 };
        }
        return request.version === 3 ? { type: "omp-notification-support-response", version: 3, received: 0 }
          : { type: "omp-notification-support-response", version: 2 };
      },
    });
    try {
      await settleUntil(() => harness.workerMessages.some(message =>
        (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      setHostSwitch(harness, 0, true);
      await settleUntil(() => failReset, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(resets).toBe(1);
      expect(workerFleet).toBeTrue();
      harness.setVisibility("hidden");
      harness.setVisibility("visible");
      await settleUntil(() => resets === 2, 1_000);
      expect(workerFleet).toBeFalse();
    } finally { harness.setVisibility("hidden"); }
  });

  test("round 2 residual: visibility status refresh cannot change worker mode during enrollment", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "not_enrolled", selected: false }]);
    const grant = Promise.withResolvers<void>();
    let creating = false;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], suffix: "residual-mode-enrollment-owner",
      fleetResponse: async (path, init) => {
        if (path.endsWith("/fleet/grants")) { creating = true; await grant.promise; }
        return await api.respond(path, init);
      },
    });
    try {
      await settleUntil(() => harness.workerMessages.some(message =>
        (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
      harness.elements.settingsButton.dispatchEvent(new Event("click"));
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      setHostSwitch(harness, 0, true);
      await settleUntil(() => creating, 1_000);
      const mark = harness.workerMessages.length;
      const statuses = api.calls.filter(call => call.path.endsWith("/status")).length;
      harness.setVisibility("hidden");
      harness.setVisibility("visible");
      await settleUntil(() => api.calls.filter(call => call.path.endsWith("/status")).length > statuses, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.workerMessages.slice(mark).filter(message =>
        (message as { type: string }).type === "omp-notification-mode")).toHaveLength(0);
      grant.resolve();
      await settleUntil(() => harness.elements.notificationHosts.querySelector("input")?.checked === true &&
        harness.elements.notificationHosts.querySelector("input")?.disabled === false, 1_000);
    } finally {
      grant.resolve();
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      harness.setVisibility("hidden");
    }
  });

  test("round 2 residual: a failed fleet-mode apply stays incomplete and retries when Settings opens", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    let modes = 0;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [session("residual-mode-apply-home")], fleetResponse: api.respond, suffix: "residual-mode-apply-retry",
      workerReply: message => {
        const request = message as { type: string; version: number };
        if (request.type === "omp-notification-mode") return {
          type: ++modes === 1 ? "omp-notification-mode-failed" : "omp-notification-mode-set", version: 3,
        };
        return request.version === 3 ? { type: "omp-notification-support-response", version: 3, received: 0 }
          : { type: "omp-notification-support-response", version: 2 };
      },
    });
    try {
      await settleUntil(() => modes === 1, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("Host coverage incomplete");
      harness.elements.settingsButton.dispatchEvent(new Event("click"));
      await settleUntil(() => modes === 2, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-mode").at(-1))
        .toEqual({ type: "omp-notification-mode", version: 3, fleet: true });
      expect(harness.elements.notificationHosts.querySelector("input")?.checked).toBeTrue();
      expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("All clear");
    } finally { harness.setVisibility("hidden"); }
  });

  test("round 2 residual: a recovered cold-status retry reconciles the worker", async () => {
    const current = session("residual-cold-remote", { inputRequired: true });
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    let failed = false;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [session("residual-cold-home")], remoteSessions: [current], suffix: "residual-cold-reconcile",
      fleetResponse: async (path, init) => {
        if (!failed && path.endsWith("/status")) { failed = true; return new Response(null, { status: 503 }); }
        return await api.respond(path, init);
      },
    });
    try {
      await settleUntil(() => failed, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.pendingDelays()).toContain(10_000);
      harness.window.runTimersWithDelay(10_000);
      await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-status")?.textContent === "Covered", 1_000);
      await settleUntil(() => harness.workerMessages.some(message =>
        (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
      expect(harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-reconcile").at(-1))
        .toMatchObject({ pending: [{ instanceId: current.instanceId }], counted: ["local", await fleetSourceBinding("remote", "https://remote.example")], complete: true });
    } finally { harness.setVisibility("hidden"); }
  });

  test("round 2 residual: selection changed during reconciliation queues a fresh second reconciliation", async () => {
    const current = session("residual-dirty-remote", { inputRequired: true });
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const snapshot = Promise.withResolvers<void>();
    let snapshots = 0;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], fleetResponse: api.respond, suffix: "residual-dirty-reconcile",
      remoteResponse: async () => {
        if (++snapshots === 2) await snapshot.promise;
        return Response.json({ revision: snapshots, sessions: [current] });
      },
    });
    try {
      await settleUntil(() => snapshots === 2, 1_000);
      setHostSwitch(harness, 0, false);
      await settleUntil(() => api.rows[0]!.selected === false, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      snapshot.resolve();
      await settleUntil(() => harness.elements.notificationHosts.querySelector("input")?.disabled === false, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      const messages = harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-reconcile");
      expect(messages.length).toBeGreaterThanOrEqual(2);
      expect(messages.at(-1)).toMatchObject({ fresh: ["local"], pending: [], counted: ["local"], complete: true });
    } finally { snapshot.resolve(); harness.setVisibility("hidden"); }
  });

  for (const reset of ["404", "deselection"] as const) {
    for (const localCount of [0, 2]) {
      test(`round 2 residual: acknowledged ${reset} legacy mode replaces the fleet badge with ${localCount} local asks`, async () => {
        const current = session("residual-badge-remote", { inputRequired: true });
        const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
        const harness = await bootApp({
          permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
          initialSessions: [session("residual-badge-home-1", { inputRequired: localCount > 0 }),
            session("residual-badge-home-2", { inputRequired: localCount > 0 }),
            session("residual-badge-dialog", { inputRequired: true, inputKind: "dialog" }),
            session("residual-badge-view-only", { inputRequired: true, canControl: false })],
          remoteSessions: [current], fleetResponse: api.respond, suffix: `residual-badge-${reset}-${localCount}`,
        });
        try {
          await settleUntil(() => harness.workerMessages.some(message =>
            (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
          harness.appBadge.count = localCount + 1;
          const before = harness.appBadge.updates.length;
          if (reset === "404") { api.unsupported = true; harness.elements.settingsButton.dispatchEvent(new Event("click")); }
          else setHostSwitch(harness, 0, false);
          await settleUntil(() => api.calls.filter(call => call.path.endsWith("/status")).length >= (reset === "404" ? 2 : 3), 1_000);
          for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
          expect(harness.appBadge.updates.length).toBeGreaterThan(before);
          expect(harness.appBadge.count).toBe(localCount);
        } finally { harness.setVisibility("hidden"); }
      });
    }
  }

  test("round 2 residual: a v3 reply delayed beyond two seconds stays unknown until the five-second bound", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const support = Promise.withResolvers<unknown>();
    let supports = 0;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [session("residual-support-home")], remoteSessions: [], fleetResponse: api.respond,
      suffix: "residual-support-delayed",
      workerReply: message => {
        const request = message as { type: string; version: number };
        if (request.version === 2) return { type: "omp-notification-support-response", version: 2 };
        if (request.type === "omp-notification-mode") return { type: "omp-notification-mode-set", version: 3 };
        if (++supports === 1) return support.promise;
        return { type: "omp-notification-support-response", version: 3, received: 0 };
      },
      beforeNotificationReady: async clock => {
        await settleUntil(() => supports === 1, 1_000);
        clock.runTimersWithDelay(2_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
        try {
          const title = (document as unknown as FakeDocument).querySelector("#session-list")!.querySelector(".all-clear-title")?.textContent;
          expect(title).toBe("Host coverage incomplete");
          expect(clock.pendingDelays()).toContain(5_000);
        } finally { support.resolve({ type: "omp-notification-support-response", version: 3, received: 0 }); }
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      },
    });
    try {
      await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-status")?.textContent === "Covered", 1_000);
      expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("All clear");
    } finally { harness.setVisibility("hidden"); }
  });

  test("round 2 residual: a timed-out v3 reply is unknown and retried by visibility", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    let supports = 0;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [session("residual-support-timeout-home")], remoteSessions: [], fleetResponse: api.respond,
      suffix: "residual-support-timeout",
      workerReply: message => {
        const request = message as { type: string; version: number };
        if (request.version === 2) return { type: "omp-notification-support-response", version: 2 };
        if (request.type === "omp-notification-mode") return { type: "omp-notification-mode-set", version: 3 };
        if (++supports === 1) return undefined;
        return { type: "omp-notification-support-response", version: 3, received: 0 };
      },
      beforeNotificationReady: async clock => {
        await settleUntil(() => supports === 1, 1_000);
        clock.runTimersWithDelay(2_000);
        clock.runTimersWithDelay(5_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      },
    });
    try {
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("Host coverage incomplete");
      expect(supports).toBe(1);
      expect(api.calls).toHaveLength(0);
      harness.setVisibility("hidden");
      harness.setVisibility("visible");
      await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-status")?.textContent === "Covered", 1_000);
      expect(supports).toBeGreaterThan(1);
      expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("All clear");
    } finally { harness.setVisibility("hidden"); }
  });

  test("round 2 residual: a warm v3 support timeout withdraws complete coverage until its next reply", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    let drop = false;
    let supports = 0;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [session("residual-support-warm-home")], remoteSessions: [], fleetResponse: api.respond,
      suffix: "residual-support-warm-timeout",
      workerReply: message => {
        const request = message as { type: string; version: number };
        if (request.version === 2) return { type: "omp-notification-support-response", version: 2 };
        if (request.type === "omp-notification-mode") return { type: "omp-notification-mode-set", version: 3 };
        supports++;
        return drop ? undefined : { type: "omp-notification-support-response", version: 3, received: 0 };
      },
    });
    try {
      await settleUntil(() => harness.workerMessages.some(message =>
        (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      const before = supports;
      drop = true;
      harness.elements.settingsButton.dispatchEvent(new Event("click"));
      await settleUntil(() => supports > before, 1_000);
      harness.window.runTimersWithDelay(2_000);
      harness.window.runTimersWithDelay(5_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("Host coverage incomplete");
      drop = false;
      harness.setVisibility("hidden");
      harness.setVisibility("visible");
      await settleUntil(() => harness.elements.sessionList.querySelector(".all-clear-title")?.textContent === "All clear", 1_000);
      expect(supports).toBeGreaterThan(before + 1);
    } finally { harness.setVisibility("hidden"); }
  });

  for (const failure of ["lost", "storage"] as const) {
    test(`focused remediation: ${failure} fleet-mode acknowledgment prevents every grant mutation`, async () => {
      const api = notificationApi([{ sourceId: "remote", state: "not_enrolled", selected: false }]);
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [], fleetResponse: api.respond, suffix: `fleet-mode-before-create-${failure}`,
        workerReply: message => {
          const request = message as { type: string; version: number; fleet?: boolean };
          if (request.type === "omp-notification-mode") return request.fleet
            ? failure === "lost" ? undefined : { type: "omp-notification-mode-failed", version: 3 }
            : { type: "omp-notification-mode-set", version: 3 };
          return request.version === 3 ? { type: "omp-notification-support-response", version: 3, received: 0 }
            : { type: "omp-notification-support-response", version: 2 };
        },
      });
      try {
        await settleUntil(() => harness.elements.notificationHosts.querySelectorAll("input").length === 1, 1_000);
        setHostSwitch(harness, 0, true);
        await settleUntil(() => harness.workerMessages.some(message =>
          (message as { type: string; fleet?: boolean }).type === "omp-notification-mode" &&
          (message as { fleet?: boolean }).fleet === true), 1_000);
        expect(api.calls.filter(call => !call.path.endsWith("/status"))).toHaveLength(0);
        if (failure === "lost") harness.window.runTimersWithDelay(2_000);
        await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-error")?.textContent === "unsupported", 1_000);
        expect(api.calls.filter(call => !call.path.endsWith("/status"))).toHaveLength(0);
        expect(harness.elements.notificationHosts.querySelector("input")?.checked).toBeFalse();
        expect(harness.elements.notificationButton.textContent).toBe("Disable background alerts");
        expect(harness.subscriptionCalls.unsubscribe).toBe(0);
      } finally { harness.setVisibility("hidden"); }
    });
  }

  for (const stage of ["authorize", "activate", "recipient"] as const) {
    test(`focused remediation: ${stage} failure attempts both grant revocations and restores the prior row and worker mode`, async () => {
      const api = notificationApi([{ sourceId: "remote", state: "not_enrolled", selected: false }]);
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [], suffix: `fleet-cleanup-${stage}`,
        fleetResponse: async (path, init) => {
          if (stage === "authorize" && path === "https://remote.example/api/v1/notification-grants" ||
            stage === "activate" && path.endsWith("/activate") || stage === "recipient" && path.endsWith("/recipient")) {
            api.calls.push({ path, init, method: init.method!, body: JSON.parse(String(init.body)) as Record<string, unknown> });
            return Response.json({ code: "source_unreachable" }, { status: 503 });
          }
          // One cleanup failure must not prevent the other endpoint's revocation.
          const response = await api.respond(path, init);
          return path.startsWith("/api/") && path.endsWith("/revoke") ? new Response(null, { status: 503 }) : response;
        },
      });
      try {
        await settleUntil(() => harness.elements.notificationHosts.querySelectorAll("input").length === 1, 1_000);
        setHostSwitch(harness, 0, true);
        await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-error")?.textContent === "source_unreachable" &&
          harness.elements.notificationHosts.querySelector("input")?.disabled === false, 1_000);
        expect(api.calls.filter(call => call.path.endsWith("/revoke")).map(call => call.path)).toEqual([
          `/api/v1/push/fleet/grants/${fleetGrantId}/revoke`,
          `https://remote.example/api/v1/notification-grants/${fleetGrantId}/revoke`,
        ]);
        expect(harness.elements.notificationHosts.querySelector(".notification-host")?.dataset.state).toBe("not_enrolled");
        expect(harness.elements.notificationHosts.querySelector("input")?.checked).toBeFalse();
        expect(harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-mode").at(-1))
          .toEqual({ type: "omp-notification-mode", version: 3, fleet: false });
      } finally { harness.setVisibility("hidden"); }
    });
  }

  for (const trigger of ["visibility", "settings"] as const) {
    test(`focused remediation: a lost legacy reset retries on ${trigger} without polling the 404 coordinator`, async () => {
      const api = notificationApi([]);
      api.unsupported = true;
      let resets = 0;
      let workerFleet = true;
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, initialSessions: [],
        fleetResponse: api.respond, suffix: `fleet-reset-retry-${trigger}`,
        workerReply: message => {
          const request = message as { type: string; version: number; fleet?: boolean };
          if (request.type === "omp-notification-mode") {
            if (++resets === 1) return undefined;
            workerFleet = request.fleet!;
            return { type: "omp-notification-mode-set", version: 3 };
          }
          return request.version === 3 ? { type: "omp-notification-support-response", version: 3, received: 0 }
            : { type: "omp-notification-support-response", version: 2 };
        },
      });
      try {
        await settleUntil(() => resets === 1, 1_000);
        harness.window.runTimersWithDelay(2_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
        harness.window.runTimersWithDelay(10_000);
        expect(api.calls).toHaveLength(1);
        if (trigger === "visibility") { harness.setVisibility("hidden"); harness.setVisibility("visible"); }
        else harness.elements.settingsButton.dispatchEvent(new Event("click"));
        await settleUntil(() => resets === 2, 1_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
        expect(workerFleet).toBeFalse();
        expect(harness.elements.notificationHosts.hidden).toBeTrue();
        harness.window.runTimersWithDelay(10_000);
        expect(api.calls).toHaveLength(1);
      } finally { harness.setVisibility("hidden"); }
    });
  }

  for (const visibilityDuringRefresh of [false, true]) {
    test(`focused remediation: a hidden remote tap waits for focus and survives ${visibilityDuringRefresh ? "another visibility transition" : "its refresh"}`, async () => {
      const current = session("hidden-current-remote", { inputRequired: true });
      const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
      const gate = Promise.withResolvers<Response>();
      let block = false;
      const signals: AbortSignal[] = [];
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [], fleetResponse: api.respond, suffix: `fleet-hidden-tap-${visibilityDuringRefresh}`,
        remoteResponse: async init => {
          if (block) { signals.push(init.signal!); return (await gate.promise).clone(); }
          return Response.json({ revision: 1, sessions: [current] });
        },
      });
      try {
        await settleUntil(() => harness.workerMessages.some(message =>
          (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
        harness.setVisibility("hidden");
        block = true;
        harness.notify({ version: 3, type: "attention", source: await fleetSourceBinding("remote", "https://remote.example"),
          instanceId: current.instanceId, requestId: current.ask!.requestId });
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
        expect(signals).toHaveLength(0);
        expect(harness.launchRequests).toHaveLength(0);
        harness.setVisibility("visible");
        await settleUntil(() => signals.length > 0, 1_000);
        if (visibilityDuringRefresh) { harness.setVisibility("hidden"); harness.setVisibility("visible"); }
        expect(signals[0]!.aborted).toBeFalse();
        gate.resolve(Response.json({ revision: 2, sessions: [current] }));
        await settleUntil(() => harness.launchRequests.length === 1, 1_000);
        await settleUntil(() => harness.embedCalls.length === 1, 1_000);
        expect(harness.launchRequests[0]!.path).toBe(`https://remote.example/api/v1/sessions/${current.instanceId}/launch`);
        expect(harness.elements.statusBanner.dataset.kind).not.toBe("expired");
      } finally {
        gate.resolve(Response.json({ revision: 2, sessions: [current] }));
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
        harness.setVisibility("hidden");
      }
    });
  }

  for (const state of ["unauthorized", "not_enrolled", "unsupported", "deselected", "stale"] as const) {
    test(`focused remediation: the badge ${state === "stale" ? "keeps counting" : "stops counting"} a formerly current ${state} host`, async () => {
      const current = session("badge-remote-known", { inputRequired: true });
      const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [], remoteSessions: [current], fleetResponse: api.respond, suffix: `fleet-badge-exclusion-${state}`,
      });
      const binding = await fleetSourceBinding("remote", "https://remote.example");
      const reconciles = (): { fresh: string[]; pending: unknown[]; counted: string[]; complete: boolean }[] => harness.workerMessages.filter(message =>
        (message as { type: string }).type === "omp-notification-reconcile") as { fresh: string[]; pending: unknown[]; counted: string[]; complete: boolean }[];
      try {
        await settleUntil(() => reconciles().at(-1)?.pending.length === 1, 1_000);
        expect(reconciles().at(-1)).toMatchObject({ fresh: ["local", binding], counted: ["local", binding], complete: true });
        const before = reconciles().length;
        api.rows = state === "not_enrolled" ? [{ sourceId: "remote", state, selected: true }]
          : api.rows.map(row => ({ ...row, state: state === "deselected" ? "current" : state, selected: state !== "deselected" }));
        harness.elements.settingsButton.dispatchEvent(new Event("click"));
        await settleUntil(() => reconciles().length > before, 1_000);
        // The worker counts a stale host from the asks it already learned, not from this page.
        expect(reconciles().at(-1)).toEqual(expect.objectContaining({
          fresh: ["local"], pending: [], counted: state === "stale" ? ["local", binding] : ["local"], complete: state === "deselected",
        }));
      } finally { harness.setVisibility("hidden"); }
    });
  }

  for (const rejected of [401, 403]) {
    test(`focused remediation: Reconnect replaces a source-rejected ${rejected} grant despite stale coordinator status`, async () => {
      const api = notificationApi([{ sourceId: "remote", state: "stale", selected: true, grantId: fleetGrantId,
        expiresAt: new Date(Date.now() + 9 * 24 * 60 * 60 * 1_000).toISOString() }]);
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [], suffix: `fleet-reconnect-rejected-${rejected}`,
        fleetResponse: async (path, init) => {
          const response = await api.respond(path, init);
          return path.endsWith("/renew") ? new Response(null, { status: rejected }) : response;
        },
      });
      try {
        await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-error") !== null, 1_000);
        expect(harness.elements.notificationHosts.querySelector(".notification-host-status")?.textContent).toBe("Needs approval on this host");
        const reconnect = harness.elements.notificationHosts.querySelector("button")!;
        expect(reconnect.textContent).toBe("Reconnect");
        reconnect.dispatchEvent(new Event("click"));
        await settleUntil(() => api.calls.some(call => call.path.endsWith("/fleet/grants")), 1_000);
        await settleUntil(() => harness.elements.notificationHosts.querySelector("input")?.disabled === false, 1_000);
        expect(api.calls.filter(call => call.path.endsWith("/renew"))).toHaveLength(1);
        expect(harness.elements.notificationHosts.querySelector(".notification-host-error")).toBeNull();
      } finally { harness.setVisibility("hidden"); }
    });
  }

  test("focused remediation: a later successful renewal clears its earlier row error", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "stale", selected: true, grantId: fleetGrantId,
      expiresAt: new Date(Date.now() + 9 * 24 * 60 * 60 * 1_000).toISOString() }]);
    let failed = true;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], suffix: "fleet-renew-error-clear",
      fleetResponse: async (path, init) => {
        const response = await api.respond(path, init);
        return path.endsWith("/renew") && failed ? new Response(null, { status: 503 }) : response;
      },
    });
    try {
      await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-error") !== null, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      failed = false;
      harness.elements.settingsButton.dispatchEvent(new Event("click"));
      await settleUntil(() => api.calls.filter(call => call.path.endsWith("/renew")).length === 2, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.elements.notificationHosts.querySelector(".notification-host-error")).toBeNull();
    } finally { harness.setVisibility("hidden"); }
  });

  for (const fails of [false, true]) {
    test(`focused remediation: a ${fails ? "failed" : "successful, answered"} remote tap preserves All hosts scope`, async () => {
      const home = session("tap-scope-home", { inputRequired: true });
      const remote = session("tap-scope-remote", { inputRequired: true });
      const payload = { revision: 1, sessions: [remote] };
      const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [home], remotePayload: payload, fleetResponse: api.respond, suffix: `fleet-tap-scope-${fails}`,
        ...(fails ? { launchResponse: async () => new Response(null, { status: 503 }) } : {}),
      });
      try {
        await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 1_000);
        harness.notify({ version: 3, type: "attention", source: await fleetSourceBinding("remote", "https://remote.example"),
          instanceId: remote.instanceId, requestId: remote.ask!.requestId });
        await settleUntil(() => harness.launchRequests.length === 1, 1_000);
        if (fails) {
          await settleUntil(() => harness.elements.fleetStatus.textContent?.includes("could not be opened") === true, 1_000);
          expect(harness.embedCalls).toHaveLength(0);
          expect(harness.elements.directoryCount.textContent).toBe("2 waiting");
        } else {
          await settleUntil(() => harness.embedCalls.length === 1, 1_000);
          const health = { state: "healthy" as const, rttMs: 1, lastSuccessAt: Date.now(), failureSince: null, retryAt: null };
          harness.embedCalls[0]!.onStateChange!({ phase: "live", endedReason: null, requestPending: true,
            responsePending: false, loading: null, gatewayHealth: health, relayHealth: health });
          payload.revision++;
          payload.sessions = [session(remote.instanceId)];
          harness.window.dispatchEvent(new Event("online"));
          await settleUntil(() => harness.body.querySelector(".triage-copy")?.textContent?.includes("Answered") === true, 1_000);
          await settleUntil(() => harness.body.querySelector(".triage-action")?.textContent === "Next ask →", 1_000);
          harness.body.querySelector(".shell-back")!.dispatchEvent(new Event("click"));
          harness.window.dispatchEvent(new Event("popstate"));
          await settleUntil(() => harness.body.querySelector(".gateway-shell") === null, 1_000);
          expect(harness.elements.directoryCount.textContent).toBe("1 waiting");
        }
        expect(harness.elements.hostPicker.value).toBe("all");
      } finally { harness.setVisibility("hidden"); }
    });
  }

  for (const failure of ["network", "server"] as const) {
    test(`focused remediation: cold fleet status ${failure} failure with healthy snapshots stays incomplete until its bounded retry`, async () => {
      const api = notificationApi([{ sourceId: "remote", state: "stale", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
      let statusFailed = false;
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [session("cold-status-local")], remoteSessions: [], suffix: `fleet-cold-status-${failure}`,
        fleetResponse: async (path, init) => {
          if (path.endsWith("/status") && !statusFailed) {
            statusFailed = true;
            if (failure === "network") throw new TypeError("synthetic coordinator outage");
            return new Response(null, { status: 503 });
          }
          return await api.respond(path, init);
        },
      });
      try {
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
        expect(statusFailed).toBeTrue();
        expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("Host coverage incomplete");
        expect(harness.pendingDelays()).toContain(10_000);
        api.rows = api.rows.map(row => ({ ...row, state: "current" }));
        harness.window.runTimersWithDelay(10_000);
        await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-status")?.textContent === "Covered", 1_000);
        expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("All clear");
      } finally { harness.setVisibility("hidden"); }
    });
  }

  test("a v3 page probes a 404 coordinator once across forty seconds and never mutates Hold/Requeue/Show all", async () => {
    const first = session("unsupported-hold-first", { inputRequired: true });
    const second = session("unsupported-hold-second", { inputRequired: true });
    const working = session("unsupported-hidden-session");
    const api = notificationApi([]);
    api.unsupported = true;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true,
      initialSessions: [first, second, working], fleetResponse: api.respond, suffix: "fleet-404-local-triage",
    });
    try {
      await settleUntil(() => api.calls.length === 1, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      for (let tick = 0; tick < 4; tick++) {
        harness.advanceClock(10_000);
        harness.window.runTimersWithDelay(10_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      }
      expect(api.calls.map(call => call.path)).toEqual(["/api/v1/push/fleet/status"]);
      const requests = harness.fetchPaths.length;
      openHeroOptions(harness)!.dispatchEvent(new Event("click"));
      for (let turn = 0; turn < 100; turn++) await Promise.resolve();
      expect(harness.elements.sessionList.querySelector(".held-row")?.dataset.instanceId).toBe(first.instanceId);
      harness.elements.sessionList.querySelector(".held-requeue")!.dispatchEvent(new Event("click"));
      expect(harness.elements.sessionList.querySelector(".queue-hero")?.dataset.instanceId).toBe(first.instanceId);
      harness.elements.sessionList.querySelector(".dismiss-session")!.dispatchEvent(new Event("click"));
      harness.runUndoTimer();
      harness.elements.sessionList.querySelector(".dismissed-control")!.querySelector("button")!.dispatchEvent(new Event("click"));
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.fetchPaths).toHaveLength(requests);
      expect(api.calls).toHaveLength(1);
      expect(harness.subscriptionRequests).toHaveLength(1);
      expect(harness.launchRequests).toHaveLength(0);
      harness.setVisibility("hidden");
      harness.setVisibility("visible");
      harness.window.dispatchEvent(new Event("online"));
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(api.calls).toHaveLength(1);
      harness.elements.settingsButton.dispatchEvent(new Event("click"));
      await settleUntil(() => api.calls.length === 2, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      for (let tick = 0; tick < 4; tick++) {
        harness.advanceClock(10_000);
        harness.window.runTimersWithDelay(10_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      }
      expect(api.calls).toHaveLength(2);
    } finally { harness.setVisibility("hidden"); }
  });

  test("an offered fleet with no selection polls only while Settings is open", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: false, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], remoteSessions: [], fleetResponse: api.respond, suffix: "fleet-unselected-no-poll",
    });
    const statuses = (): number => api.calls.filter(call => call.path.endsWith("/status")).length;
    try {
      await settleUntil(() => statuses() === 1, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      for (let tick = 0; tick < 4; tick++) {
        harness.advanceClock(10_000);
        harness.window.runTimersWithDelay(10_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      }
      expect(statuses()).toBe(1);
      harness.elements.settingsButton.dispatchEvent(new Event("click"));
      await settleUntil(() => statuses() === 2, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      harness.window.runTimersWithDelay(10_000);
      await settleUntil(() => statuses() === 3, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      harness.elements.trayHost.querySelector(".tray-leading")!.dispatchEvent(new Event("click"));
      harness.window.runTimersWithDelay(350);
      for (let tick = 0; tick < 4; tick++) {
        harness.advanceClock(10_000);
        harness.window.runTimersWithDelay(10_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      }
      expect(statuses()).toBe(3);
    } finally { harness.setVisibility("hidden"); }
  });

  test("an unsupported coordinator is reprobed after an observed client-config change, not a tap with unchanged config", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: false, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    api.unsupported = true;
    let config = fleetPageConfig;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true,
      clientConfigResponse: () => Response.json(config), initialSessions: [], remoteSessions: [],
      fleetResponse: api.respond, suffix: "fleet-404-config-change",
    });
    const data = { version: 3, type: "attention",
      source: await fleetSourceBinding("remote", "https://remote.example"), instanceId: "absent-session", requestId: "absent-request-identity" };
    try {
      await settleUntil(() => api.calls.length === 1, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      harness.notify(data);
      await settleUntil(() => harness.elements.statusBanner.dataset.kind === "expired", 1_000);
      expect(api.calls).toHaveLength(1);
      api.unsupported = false;
      config = { ...fleetPageConfig, local: { ...fleetPageConfig.local, label: "Home changed" } };
      harness.notify(data);
      await settleUntil(() => !harness.elements.notificationHosts.hidden, 1_000);
      expect(api.calls.filter(call => call.path.endsWith("/status")).length).toBeGreaterThan(1);
      expect(harness.launchRequests).toHaveLength(0);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
    } finally { harness.setVisibility("hidden"); }
  });

  test("a selected fleet polls in the directory and stops when its last selection is removed", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], remoteSessions: [], fleetResponse: api.respond, suffix: "fleet-selected-poll",
    });
    const statuses = (): number => api.calls.filter(call => call.path.endsWith("/status")).length;
    try {
      await settleUntil(() => harness.workerMessages.some(message =>
        (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
      harness.window.runTimersWithDelay(10_000);
      await settleUntil(() => statuses() === 2, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      api.rows = api.rows.map(row => ({ ...row, selected: false }));
      harness.window.runTimersWithDelay(10_000);
      await settleUntil(() => statuses() === 3, 1_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      for (let tick = 0; tick < 4; tick++) {
        harness.advanceClock(10_000);
        harness.window.runTimersWithDelay(10_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      }
      expect(statuses()).toBe(3);
    } finally { harness.setVisibility("hidden"); }
  });

  test("renders exact per-host partial coverage without changing the permission/subscription control", async () => {
    const states = ["current", "pending", "stale", "unauthorized", "not_enrolled", "unsupported", "current"] as const;
    const targets = states.map((_state, index) => ({ id: `host-${index}`, label: `Host ${index}`, origin: `https://host-${index}.example` }));
    const api = notificationApi(states.map((state, index) => ({
      sourceId: `host-${index}`, state, selected: index < 6,
      ...(state === "not_enrolled" ? {} : { grantId: fleetGrantId }),
      ...(state === "current" || state === "stale" ? { expiresAt: fleetExpiry() } : {}),
    })));
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true,
      clientConfig: { ...fleetPageConfig, targets }, initialSessions: [session("partial-home-session")],
      fleetResponse: api.respond, suffix: "fleet-notification-partial",
    });
    await settleUntil(() => harness.elements.notificationHosts.querySelectorAll(".notification-host-status").length === 7, 100);
    expect(harness.elements.notificationHosts.querySelectorAll(".notification-host-status").map(element => element.textContent)).toEqual([
      "Covered", "Connecting…", "Unreachable · showing last known", "Needs approval on this host",
      "Needs approval on this host", "Host gateway does not support alerts", "Off",
    ]);
    expect(harness.elements.notificationHosts.querySelector(".notification-hosts-summary")?.textContent).toBe("1 of 6 selected hosts covered");
    expect(harness.elements.notificationHosts.querySelectorAll("button").map(element => element.textContent)).toEqual(["Reconnect", "Reconnect"]);
    expect(harness.elements.notificationButton.textContent).toBe("Disable background alerts");
    expect(harness.elements.sessionList.querySelector(".all-clear-title")?.textContent).toBe("Host coverage incomplete");
    expect(harness.elements.sessionList.querySelector(".all-clear-copy")?.textContent).toContain("Host 2");
    harness.setVisibility("hidden");
  });

  test("enrolls browser-direct in three steps, selects this endpoint, and revokes released grants at their own source", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "not_enrolled", selected: false }]);
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], fleetResponse: api.respond, suffix: "fleet-enroll-select-revoke",
    });
    await settleUntil(() => harness.elements.notificationHosts.querySelectorAll("input").length === 1, 100);
    setHostSwitch(harness, 0, true);
    await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-status")?.textContent === "Covered" &&
      harness.elements.notificationHosts.querySelector("input")?.disabled === false, 1_000);
    const steps = api.calls.filter(call => !call.path.endsWith("/status"));
    expect(steps.slice(0, 4).map(call => call.path)).toEqual([
      "/api/v1/push/fleet/grants", "https://remote.example/api/v1/notification-grants",
      `/api/v1/push/fleet/grants/${fleetGrantId}/activate`, "/api/v1/push/fleet/recipient",
    ]);
    expect(steps[1]!.body).toEqual({ version: 1, grantId: fleetGrantId, verifier: fleetVerifier });
    expect(steps[1]!.init).toMatchObject({ mode: "cors", credentials: "omit", redirect: "error", cache: "no-store" });
    expect(steps[3]).toMatchObject({ method: "PUT", body: { version: 1, endpoint: "https://push.example.test/send/browser-device", sources: ["remote"] } });
    expect(api.calls.filter(call => call.path.endsWith("/status")).every(call => call.body.endpoint === "https://push.example.test/send/browser-device")).toBeTrue();
    expect(harness.workerMessages.some(message => (message as { type: string }).type === "omp-notification-reconcile")).toBeTrue();
    setHostSwitch(harness, 0, false);
    await settleUntil(() => api.calls.some(call => call.path === `https://remote.example/api/v1/notification-grants/${fleetGrantId}/revoke`), 1_000);
    expect(api.calls.find(call => call.method === "DELETE")?.body).toEqual({ version: 1, endpoint: "https://push.example.test/send/browser-device" });
    const stored = JSON.stringify([...harness.localStorage.values]);
    for (const value of [fleetVerifier, fleetGrantId, "https://push.example.test/send/browser-device", "capability"]) expect(stored).not.toContain(value);
    harness.setVisibility("hidden");
  });

  for (const failure of [
    { status: 409, code: "grant_rejected" },
    { status: 503, code: "source_unreachable" },
    { status: 404, code: "unsupported" },
  ]) {
    test(`surfaces activation ${failure.status} ${failure.code} without selecting an unverified source`, async () => {
      const api = notificationApi([{ sourceId: "remote", state: "not_enrolled", selected: false }]);
      api.activationFailure = failure;
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [], fleetResponse: api.respond, suffix: `fleet-activation-${failure.status}`,
      });
      await settleUntil(() => harness.elements.notificationHosts.querySelectorAll("input").length === 1, 100);
      setHostSwitch(harness, 0, true);
      await settleUntil(() => harness.elements.notificationHosts.querySelector(".notification-host-error")?.textContent === failure.code, 1_000);
      expect(api.calls.some(call => call.path.endsWith("/recipient"))).toBeFalse();
      expect(harness.elements.notificationHosts.querySelector(".notification-host-status")?.textContent).toBe("Off");
      expect(api.calls.filter(call => call.path.endsWith("/revoke"))).toHaveLength(2);
      harness.setVisibility("hidden");
    });
  }

  test("renews an expiring selected grant after reload, using the status grant id rather than storage", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId,
      expiresAt: new Date(Date.now() + 9 * 24 * 60 * 60 * 1_000).toISOString() }]);
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], fleetResponse: api.respond, suffix: "fleet-renew-reload",
    });
    await settleUntil(() => api.calls.some(call => call.path.endsWith("/renew")), 1_000);
    expect(api.calls.filter(call => call.path.endsWith("/renew")).map(call => call.path))
      .toEqual([`https://remote.example/api/v1/notification-grants/${fleetGrantId}/renew`]);
    expect(harness.localStorage.values.has(fleetGrantId)).toBeFalse();
    harness.setVisibility("hidden");
  });

  test("an empty directory distinguishes unknown alert coverage from a known incomplete host", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "stale", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const support = Promise.withResolvers<unknown>();
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], remoteSessions: [], fleetResponse: api.respond, suffix: "empty-alert-coverage-transition",
      workerReply: message => {
        const request = message as { type: string; version: number };
        return request.version === 2 ? support.promise : request.type === "omp-notification-mode"
          ? { type: "omp-notification-mode-set", version: 3 }
          : { type: "omp-notification-support-response", version: 3, received: 0 };
      },
      beforeNotificationReady: async () => {
        try {
          const page = document as unknown as FakeDocument;
          await settleUntil(() => page.querySelector("#empty-state")!.dataset.state === "empty", 1_000);
          expect(page.querySelector("#notify")!.textContent).toBe("Checking background alerts…");
          expect(page.querySelector("#empty-state")!.textContent).not.toContain("Host coverage incomplete");
        } finally { support.resolve({ type: "omp-notification-support-response", version: 2 }); }
      },
    });
    try {
      await settleUntil(() => harness.elements.emptyState.textContent?.includes("Host coverage incomplete") === true, 1_000);
      expect(harness.elements.emptyState.dataset.state).toBe("limited");
      expect(harness.elements.emptyState.textContent).toContain("Alerts unavailable for Studio");
      api.rows = api.rows.map(row => ({ ...row, state: "current" }));
      harness.elements.settingsButton.dispatchEvent(new Event("click"));
      await settleUntil(() => harness.elements.emptyState.dataset.state === "empty", 1_000);
      expect(harness.elements.emptyState.querySelector(".empty-state-detail")).toBeNull();
    } finally { harness.setVisibility("hidden"); }
  });

  test("foreground reconcile captures the worker receipt before starting the snapshots it posts", async () => {
    const current = session("fleet-reconcile-snapshot", { inputRequired: true, inputKind: "ask" });
    const dialog = session("fleet-silent-dialog", { inputRequired: true, inputKind: "dialog" });
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const trace: string[] = [];
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [current, dialog], remoteSessions: [current, dialog], fleetResponse: api.respond, notificationTrace: trace,
      suffix: "fleet-foreground-receipt-first",
    });
    await settleUntil(() => harness.workerMessages.some(message => typeof message === "object" && message !== null &&
      "type" in message && message.type === "omp-notification-reconcile"), 1_000);
    const posted = trace.indexOf("worker:omp-notification-reconcile");
    const received = trace.lastIndexOf("receipt", posted);
    const snapshots = trace.slice(received + 1, posted);
    expect(received).toBeGreaterThanOrEqual(0);
    expect(snapshots).toContain("fetch:/api/v1/sessions");
    expect(snapshots).toContain("fetch:https://remote.example/api/v1/sessions");
    expect(harness.workerMessages).toContainEqual({
      type: "omp-notification-reconcile", version: 3, asOf: { received: 0 },
      fresh: ["local", await fleetSourceBinding("remote", "https://remote.example")],
      pending: [
        { instanceId: current.instanceId, generation: 1, requestId: current.ask!.requestId },
        { source: await fleetSourceBinding("remote", "https://remote.example"), instanceId: current.instanceId, generation: 1, requestId: current.ask!.requestId },
      ], counted: ["local", await fleetSourceBinding("remote", "https://remote.example")], complete: true,
    });
    harness.setVisibility("hidden");
  });

  test("audit: idle fleet ticks request the local list after the capture and poll each remote at most once", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], remoteSessions: [], fleetResponse: api.respond, suffix: "audit-idle-fleet-ticks",
    });
    try {
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      const count = (path: string): number => harness.fetchPaths.filter(value => value === path).length;
      const local = count("/api/v1/sessions");
      for (let tick = 0; tick < 2; tick++) {
        const remote = count("https://remote.example/api/v1/sessions");
        const messages = harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-reconcile").length;
        harness.advanceClock(5_000);
        harness.emit("keepalive", {});
        harness.advanceClock(5_000);
        harness.emit("keepalive", {});
        harness.window.runTimersWithDelay(10_000);
        for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
        // The local list is always requested after the capture (never reused from the stream).
        expect(count("/api/v1/sessions")).toBe(local + tick + 1);
        expect(count("https://remote.example/api/v1/sessions") - remote).toBeLessThanOrEqual(1);
        const reconciles = harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-reconcile");
        expect(reconciles).toHaveLength(messages + 1);
        // `fresh` is a set: the reused remote observation now precedes the awaited local list.
        expect(reconciles.at(-1)).toMatchObject({ complete: true,
          fresh: expect.arrayContaining(["local", await fleetSourceBinding("remote", "https://remote.example")]) });
      }
    } finally { harness.setVisibility("hidden"); }
  });

  test("audit: a remote snapshot whose request started before the capture is never reused for that capture", async () => {
    // Request A starts before capture P1 and completes after it with the host as it was before P1;
    // the next periodic tick (asOf = P1) must not post A's stale sessions, which would clear an
    // ask pushed between A's start and P1. Completion time proves nothing; only the start does.
    const current = session("audit-stale-remote-ask", { inputRequired: true });
    const binding = await fleetSourceBinding("remote", "https://remote.example");
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const savedNow = Date.now;
    let now = savedNow();
    Date.now = () => now;
    let remoteCalls = 0, staleCall = Number.POSITIVE_INFINITY;
    const stalls = new Map<number, ReturnType<typeof Promise.withResolvers<void>>>();
    let receiptGate: ReturnType<typeof Promise.withResolvers<void>> | undefined;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], fleetResponse: api.respond, suffix: "audit-stale-remote-observation",
      remoteResponse: async () => {
        // Request A (the stale call) answers empty; every reply after it carries the ask.
        const call = ++remoteCalls;
        await stalls.get(call)?.promise;
        return Response.json({ revision: call, sessions: call > staleCall ? [current] : [] });
      },
      workerReply: async message => {
        const request = message as { type: string; version: number };
        if (request.type === "omp-notification-mode") return { type: "omp-notification-mode-set", version: 3 };
        if (request.version !== 3) return { type: "omp-notification-support-response", version: 2 };
        if (receiptGate !== undefined) await receiptGate.promise;
        return { type: "omp-notification-support-response", version: 3, received: 1 };
      },
    });
    const reconciles = () => harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-reconcile");
    try {
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      const settledAfterBoot = reconciles().length;
      expect(settledAfterBoot).toBeGreaterThan(0);
      // Tick 1: the transport's poll (request A, call 2) stalls; the receipt read waits so capture
      // P1 is taken strictly after A started.
      const base = remoteCalls;
      staleCall = base + 1;
      stalls.set(staleCall, Promise.withResolvers<void>());
      receiptGate = Promise.withResolvers<void>();
      now += 10_000;
      harness.window.runTimersWithDelay(10_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(remoteCalls).toBe(staleCall);
      // Date.now stays frozen across A's start, capture P1 and A's completion: ordering must not
      // depend on millisecond timestamps (ties and backward clock steps included).
      receiptGate.resolve(); receiptGate = undefined;
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      // A completes after P1 with the stale (empty) list and becomes the current snapshot.
      stalls.get(staleCall)!.resolve();
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      const afterTickOne = reconciles().length;
      // Tick 2 (asOf = P1): the transport's poll (request C) stalls so A is still the current
      // snapshot when the periodic path decides; C carries the ask once released.
      stalls.set(staleCall + 1, Promise.withResolvers<void>());
      now += 10_000;
      harness.window.runTimersWithDelay(10_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      stalls.get(staleCall + 1)!.resolve();
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(remoteCalls).toBeGreaterThanOrEqual(staleCall + 1);
      const posted = reconciles().slice(afterTickOne);
      expect(posted.length).toBeGreaterThan(0);
      expect(posted.at(-1)).toMatchObject({ asOf: { received: 1 }, fresh: expect.arrayContaining(["local", binding]),
        pending: [{ source: binding, instanceId: current.instanceId }] });
    } finally {
      for (const stall of stalls.values()) stall.resolve();
      receiptGate?.resolve();
      harness.setVisibility("hidden");
      Date.now = savedNow;
    }
  });

  test("audit: a periodic receipt cannot force a second in-flight remote poll or overrule newer pushes", async () => {
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const savedNow = Date.now;
    let now = savedNow();
    Date.now = () => now;
    let received = 1;
    let stall = false;
    const gate = Promise.withResolvers<void>();
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], fleetResponse: api.respond, suffix: "audit-receipt-inflight",
      remoteResponse: async () => {
        if (stall) await gate.promise;
        return Response.json({ revision: 1, sessions: [] });
      },
      workerReply: message => {
        const request = message as { type: string; version: number };
        return request.type === "omp-notification-mode" ? { type: "omp-notification-mode-set", version: 3 }
          : request.version === 3 ? { type: "omp-notification-support-response", version: 3, received }
            : { type: "omp-notification-support-response", version: 2 };
      },
    });
    try {
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      const before = harness.fetchPaths.filter(path => path === "https://remote.example/api/v1/sessions").length;
      expect(harness.workerMessages.some(message => (message as { type: string }).type === "omp-notification-reconcile")).toBeTrue();
      stall = true;
      received = 2;
      now += 10_000;
      harness.emit("keepalive", {});
      harness.window.runTimersWithDelay(10_000);
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      gate.resolve();
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      expect(harness.fetchPaths.filter(path => path === "https://remote.example/api/v1/sessions")).toHaveLength(before + 1);
      expect(harness.workerMessages.filter(message => (message as { type: string }).type === "omp-notification-reconcile").at(-1))
        .toMatchObject({ asOf: { received: 1 }, complete: true });
    } finally {
      gate.resolve();
      harness.setVisibility("hidden");
      Date.now = savedNow;
    }
  });

  test("fleet badge reconciliation does not discard a remote tap's in-flight launch", async () => {
    const current = session("fleet-reconcile-during-launch", { inputRequired: true });
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const launchGate = Promise.withResolvers<void>();
    const snapshotEntered = Promise.withResolvers<void>();
    const snapshotGate = Promise.withResolvers<Response>();
    let blockSnapshot = false;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [], fleetResponse: api.respond, launchGate: launchGate.promise,
      suffix: "fleet-reconcile-launch-race",
      remoteResponse: async () => {
        if (blockSnapshot) { snapshotEntered.resolve(); return await snapshotGate.promise; }
        return Response.json({ revision: 1, sessions: [current] });
      },
    });
    try {
      await settleUntil(() => harness.workerMessages.some(message =>
        (message as { type: string }).type === "omp-notification-reconcile"), 1_000);
      harness.notify({ version: 3, type: "attention",
        source: await fleetSourceBinding("remote", "https://remote.example"),
        instanceId: current.instanceId, requestId: current.ask!.requestId });
      await settleUntil(() => harness.launchRequests.length === 1, 1_000);
      blockSnapshot = true;
      harness.elements.settingsButton.dispatchEvent(new Event("click"));
      await snapshotEntered.promise;
      launchGate.resolve();
      await settleUntil(() => harness.embedCalls.length === 1, 1_000);
      expect(harness.launchRequests).toHaveLength(1);
      expect(harness.launchRequests[0]!.init.signal!.aborted).toBeFalse();
    } finally {
      launchGate.resolve();
      snapshotGate.resolve(Response.json({ revision: 1, sessions: [current] }));
      for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
      harness.setVisibility("hidden");
    }
  });

  for (const state of ["stale", "unauthorized", "not_enrolled"] as const) {
    test(`a ${state} remote notification tap issues no launch request or capability`, async () => {
      const current = session("remote-tap-session", { inputRequired: true });
      const api = notificationApi([{ sourceId: "remote", state, selected: true,
        ...(state === "not_enrolled" ? {} : { grantId: fleetGrantId }),
        ...(state === "stale" ? { expiresAt: fleetExpiry() } : {}) }]);
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
        initialSessions: [current], remoteSessions: [current], fleetResponse: api.respond, suffix: `fleet-tap-${state}`,
      });
      harness.notify({ version: 3, type: "attention", source: await fleetSourceBinding("remote", "https://remote.example"),
        instanceId: current.instanceId, requestId: current.ask!.requestId });
      await settleUntil(() => harness.elements.statusBanner.dataset.kind === "expired", 1_000);
      expect(harness.launchRequests).toHaveLength(0);
      expect(harness.embedCalls).toHaveLength(0);
      harness.setVisibility("hidden");
    });
  }

  test("an unknown or rebound-origin binding cannot fall back to the colliding local instance", async () => {
    const current = session("rebound-tap-session", { inputRequired: true });
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [current], remoteSessions: [current], fleetResponse: api.respond, suffix: "fleet-tap-rebound",
    });
    for (const source of [await fleetSourceBinding("remote", "https://old-origin.example"), "X".repeat(22)]) {
      harness.notify({ version: 3, type: "attention", source, instanceId: current.instanceId, requestId: current.ask!.requestId });
      await settleUntil(() => harness.elements.statusBanner.dataset.kind === "expired", 1_000);
    }
    expect(harness.launchRequests).toHaveLength(0);
    expect(harness.embedCalls).toHaveLength(0);
    harness.setVisibility("hidden");
  });

  test("an unmatched cold-load tap keeps its expired notice through local bootstrap and the identical SSE snapshot", async () => {
    const current = session("unmatched-cold-session", { inputRequired: true });
    const harness = await bootApp({
      permission: "denied", clientConfig: fleetPageConfig, initialSessions: [current], remoteSessions: [current],
      pathname: `/collab/${current.instanceId}`, search: `?request=${current.ask!.requestId}&source=${"X".repeat(22)}`,
      suffix: "fleet-unmatched-cold-notice",
    });
    expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
    harness.emit("snapshot", { type: "snapshot", revision: 1, sessions: [current] });
    expect(harness.elements.statusBanner.dataset.kind).toBe("expired");
    harness.emit("snapshot", { type: "snapshot", revision: 2, sessions: [current] });
    expect(harness.elements.statusBanner.dataset.kind).toBe("ready");
    expect(harness.launchRequests).toHaveLength(0);
    harness.setVisibility("hidden");
  });

  describe("cold directory boot", () => {
    function holdClientConfig() {
      const requested = Promise.withResolvers<void>();
      const released = Promise.withResolvers<void>();
      return {
        requested: requested.promise, release: released.resolve,
        async respond(): Promise<Response> {
          requested.resolve();
          await released.promise;
          return Response.json({ ...fleetPageConfig, targets: [] });
        },
      };
    }

    test("fetches sessions before client-config settles but waits for saved dismissals to display them", async () => {
      const config = holdClientConfig();
      const visible = session("boot-visible");
      const hidden = session("boot-dismissed");
      const storage = new FakeStorage();
      storage.setItem("omp.sessions.dismissed.v2", JSON.stringify([{
        sourceId: "local", sourceOrigin: fleetPageConfig.local.origin,
        instanceId: hidden.instanceId, generation: hidden.generation, dismissedAt: hidden.lastSeenAt,
      }]));
      let requests = 0;
      const boot = bootApp({
        permission: "denied", initialSessions: [], storage, suffix: "boot-prefetch-triage",
        clientConfigResponse: config.respond,
        listResponse: async () => {
          requests += 1;
          return Response.json({ revision: 1, sessions: [visible, hidden] });
        },
      });
      try {
        await config.requested;
        expect(requests).toBe(1);
        await Bun.sleep(0);
        expect(document.querySelector(".working-row")).toBeNull();
        config.release();
        const harness = await boot;
        const rows = harness.elements.sessionList.querySelectorAll(".working-row");
        expect(rows).toHaveLength(1);
        expect(rows[0]?.textContent).toContain(visible.title);
        expect(requests).toBe(1);
      } finally {
        config.release();
        (await boot).setVisibility("hidden");
      }
    });

    for (const interruption of ["online", "offline", "freeze"] as const) {
      test(`${interruption} before client-config cancels the first session response`, async () => {
        const config = holdClientConfig();
        const old = session("boot-discarded");
        const fresh = session("boot-replacement");
        const signals: AbortSignal[] = [];
        let bodyCancelled = false;
        let finishBody!: () => void;
        const body = new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(JSON.stringify({ revision: 10, sessions: [old] })));
            finishBody = () => controller.close();
          },
          cancel() { bodyCancelled = true; },
        });
        const boot = bootApp({
          permission: "denied", initialSessions: [], suffix: `boot-prefetch-${interruption}`,
          clientConfigResponse: config.respond,
          listResponse: async ({ signal }) => {
            signals.push(signal!);
            return signals.length === 1 ? new Response(body) : Response.json({ revision: 1, sessions: [fresh] });
          },
        });
        try {
          await config.requested;
          expect(signals).toHaveLength(1);
          await Bun.sleep(0); // Let the first response deliver headers, with its body still open.
          const lifecycle = document as unknown as FakeDocument;
          if (interruption === "freeze") {
            lifecycle.setVisibility("hidden");
            lifecycle.freeze();
          } else window.dispatchEvent(new Event(interruption));
          expect(signals[0]!.aborted).toBeTrue();
          await settleUntil(() => bodyCancelled);
          if (interruption !== "online") {
            expect(signals).toHaveLength(1);
            if (interruption === "freeze") lifecycle.setVisibility("visible");
            else window.dispatchEvent(new Event("online"));
          }
          expect(signals).toHaveLength(2);
          await Bun.sleep(0);
          expect(document.querySelector(".working-row")).toBeNull();
          config.release();
          const harness = await boot;
          const rows = harness.elements.sessionList.querySelectorAll(".working-row");
          expect(rows).toHaveLength(1);
          expect(rows[0]?.textContent).toContain(fresh.title);
          expect(signals).toHaveLength(2);
        } finally {
          if (!bodyCancelled) finishBody();
          config.release();
          (await boot).setVisibility("hidden");
        }
      });
    }

    test("applies an early session 403 only after client-config settles", async () => {
      const config = holdClientConfig();
      let requests = 0;
      const boot = bootApp({
        permission: "denied", initialSessions: [], initialListStatus: 403, suffix: "boot-prefetch-forbidden",
        clientConfigResponse: config.respond,
        listResponse: async () => {
          requests += 1;
          return new Response(null, { status: 403 });
        },
      });
      try {
        await config.requested;
        expect(requests).toBe(1);
        await Bun.sleep(0);
        expect(document.querySelector<HTMLElement>("#status-banner")?.dataset.kind).not.toBe("unauthorized");
        config.release();
        const harness = await boot;
        expect(harness.elements.statusBanner.dataset.kind).toBe("unauthorized");
        expect(harness.elements.statusBanner.textContent).toBe("This tailnet identity is not authorized.");
        expect(requests).toBe(1);
      } finally {
        config.release();
        (await boot).setVisibility("hidden");
      }
    });

    for (const failure of ["network", "timeout"] as const) {
      test(`an early session ${failure} uses the normal first-snapshot failure banner`, async () => {
        const config = holdClientConfig();
        let requests = 0;
        const boot = bootApp({
          permission: "denied", initialSessions: [], initialListStatus: 503, suffix: `boot-prefetch-${failure}`,
          clientConfigResponse: config.respond,
          listResponse: async ({ signal }) => {
            requests += 1;
            if (failure === "network") throw new TypeError("network request failed");
            return await new Promise<Response>((_resolve, reject) => {
              signal!.addEventListener("abort", () => reject(signal!.reason), { once: true });
            });
          },
        });
        try {
          await config.requested;
          await Bun.sleep(0);
          const beforeConfig = requests;
          config.release();
          if (failure === "timeout") {
            await settleUntil(() => document.querySelector<HTMLElement>("#status-banner")?.dataset.kind === "loading", 100);
            (window as unknown as FakeWindow).runTimersWithDelay(4_000);
          }
          const harness = await boot;
          expect(harness.elements.statusBanner.dataset.kind).toBe(failure === "timeout" ? "desktop" : "tailnet");
          expect(beforeConfig).toBe(1);
          expect(requests).toBe(1);
        } finally {
          config.release();
          (await boot).setVisibility("hidden");
        }
      });
    }
  });

  test("a warm page rechecks client-config before accepting the old origin's binding", async () => {
    const current = session("warm-rebound-session", { inputRequired: true });
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    let config = fleetPageConfig;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true,
      clientConfigResponse: () => Response.json(config), initialSessions: [current], remoteSessions: [current],
      fleetResponse: api.respond, suffix: "fleet-warm-rebound",
    });
    config = { ...fleetPageConfig, targets: [{ id: "remote", label: "Replacement", origin: "https://replacement.example" }] };
    harness.notify({ version: 3, type: "attention", source: await fleetSourceBinding("remote", "https://remote.example"),
      instanceId: current.instanceId, requestId: current.ask!.requestId });
    await settleUntil(() => harness.elements.statusBanner.dataset.kind === "expired", 1_000);
    expect(harness.launchRequests).toHaveLength(0);
    expect(harness.embedCalls).toHaveLength(0);
    harness.setVisibility("hidden");
  });

  test("a newer host selection supersedes a remote tap waiting for its fresh snapshot", async () => {
    const current = session("superseded-fleet-tap", { inputRequired: true });
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const entered = Promise.withResolvers<void>();
    const response = Promise.withResolvers<Response>();
    let block = false;
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [current], fleetResponse: api.respond, suffix: "fleet-tap-newer-selection",
      remoteResponse: async () => {
        if (block) { entered.resolve(); return await response.promise; }
        return Response.json({ revision: 1, sessions: [current] });
      },
    });
    block = true;
    harness.notify({ version: 3, type: "attention", source: await fleetSourceBinding("remote", "https://remote.example"),
      instanceId: current.instanceId, requestId: current.ask!.requestId });
    await entered.promise;
    harness.elements.hostPicker.value = "local\0https://sessions.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    response.resolve(Response.json({ revision: 1, sessions: [current] }));
    for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
    expect(harness.launchRequests).toHaveLength(0);
    expect(harness.embedCalls).toHaveLength(0);
    expect(harness.elements.hostPicker.value).toBe("local\0https://sessions.example");
    harness.setVisibility("hidden");
  });

  test("remote taps use only that host's fresh snapshot and broker and keep an already open Control", async () => {
    const current = session("exact-source-tap-001", { inputRequired: true, generation: 3 });
    const api = notificationApi([{ sourceId: "remote", state: "current", selected: true, grantId: fleetGrantId, expiresAt: fleetExpiry() }]);
    const harness = await bootApp({
      permission: "granted", existingSubscription: true, workerV3: true, clientConfig: fleetPageConfig,
      initialSessions: [current], remoteSessions: [current], fleetResponse: api.respond, suffix: "fleet-tap-live-control",
    });
    const source = await fleetSourceBinding("remote", "https://remote.example");
    const attention = { version: 3, type: "attention", source, instanceId: current.instanceId, requestId: current.ask!.requestId };
    harness.notify(attention);
    await settleUntil(() => harness.embedCalls.length === 1, 1_000);
    expect(harness.launchRequests.map(request => request.path)).toEqual([`https://remote.example/api/v1/sessions/${current.instanceId}/launch`]);
    expect(JSON.parse(String(harness.launchRequests[0]!.init.body))).toEqual({ mode: "control", generation: 3, requestId: current.ask!.requestId });
    harness.notify(attention);
    await settleUntil(() => api.calls.filter(call => call.path.endsWith("/status")).length >= 4, 1_000);
    for (let turn = 0; turn < 1_000; turn++) await Promise.resolve();
    expect(harness.launchRequests).toHaveLength(1);
    expect(harness.embedCalls).toHaveLength(1);
    expect(harness.disposals.count).toBe(0);
    expect(harness.reloads.count).toBe(0);
    harness.setVisibility("hidden");
  });

  test("remote Hold closes only its exact bound notification and leaves the local collision displayed", async () => {
    const current = session("held-fleet-collision", { inputRequired: true });
    const harness = await bootApp({
      permission: "denied", clientConfig: fleetPageConfig, initialSessions: [current], remoteSessions: [current],
      suffix: "fleet-held-notification-source",
    });
    const source = await fleetSourceBinding("remote", "https://remote.example");
    const local = harness.addNotification(`omp-attention-${current.instanceId}`, { version: 2, type: "attention",
      instanceId: current.instanceId, requestId: current.ask!.requestId });
    const remote = harness.addNotification(`omp-attention-${source}-${current.instanceId}`, { version: 3, type: "attention",
      source, instanceId: current.instanceId, requestId: current.ask!.requestId });
    harness.elements.hostPicker.value = "remote\0https://remote.example";
    harness.elements.hostPicker.dispatchEvent(new Event("change"));
    openHeroOptions(harness)?.dispatchEvent(new Event("click"));
    await settleUntil(() => remote.closed, 100);
    expect(local.closed).toBeFalse();
    harness.setVisibility("hidden");
  });

  test("old worker/new coordinator stays v2; new worker/old coordinator returns to legacy mode", async () => {
    for (const workerV3 of [false, true]) {
      const api = notificationApi([]);
      api.unsupported = true;
      const harness = await bootApp({
        permission: "granted", existingSubscription: true, workerV3, clientConfig: fleetPageConfig,
        initialSessions: [], fleetResponse: api.respond, suffix: `fleet-rollback-${workerV3}`,
      });
      for (let turn = 0; turn < 200; turn++) await Promise.resolve();
      expect(harness.elements.notificationHosts.hidden).toBeTrue();
      expect(harness.elements.notificationButton.textContent).toBe("Disable background alerts");
      expect(api.calls.some(call => call.path.endsWith("/recipient"))).toBeFalse();
      if (workerV3) expect(harness.workerMessages).toContainEqual({ type: "omp-notification-mode", version: 3, fleet: false });
      else expect(api.calls).toHaveLength(0);
      harness.setVisibility("hidden");
    }
  });

  test("equal first-observation times use configured host order, not host ids or ask clocks", async () => {
    const now = Date.now;
    Date.now = () => 1_800_000_000_000;
    try {
      const current = session("fleet-order-session", { inputRequired: true });
      const harness = await bootApp({
        permission: "denied", initialSessions: [], remoteSessions: [current],
        clientConfig: { ...fleetPageConfig, targets: [
          { id: "zeta", label: "First configured", origin: "https://zeta.example" },
          { id: "alpha", label: "Second configured", origin: "https://alpha.example" },
        ] }, suffix: "fleet-configured-order-tie",
      });
      await settleUntil(() => harness.elements.directoryCount.textContent === "2 waiting", 100);
      expect(harness.elements.sessionList.querySelector(".queue-hero")?.dataset.sourceKey).toBe("zeta\0https://zeta.example");
      harness.setVisibility("hidden");
    } finally { Date.now = now; }
  });
});
