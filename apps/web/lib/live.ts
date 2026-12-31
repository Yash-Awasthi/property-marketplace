import { looksSignedIn } from "./api";

export interface LiveMessage {
  type: string;
  // biome-ignore lint/suspicious/noExplicitAny: each event has its own content, checked where it is used
  data: any;
}

interface Handlers {
  /** `again` is true when the connection was there before, so news may have been missed. */
  onOpen?: (send: (event: object) => void, again: boolean) => void;
  onEvent: (event: LiveMessage) => void;
  /** False while there is no live connection, so the page can ask for news itself. */
  onState?: (open: boolean) => void;
  /** Keeps the connection while the page is in the background, so that calls still ring. */
  stays?: boolean;
}

/** The session ended, or there is nothing here for a visitor. Coming back would change nothing. */
const FINAL = [4401, 4408];
const TOO_MANY = 1013;
/** The server is stopping or lost its events: everyone comes back, so the times are spread widely. */
const COME_BACK = 1012;
const HIDDEN_REST_MS = 5 * 60_000;
/** Between two tries that the person brings forward. */
const HURRY_MS = 3000;
/** The longest random wait, in seconds. The server says its own once connected. */
let back = 60;

function waitMs(code: number, failures: number, stays?: boolean) {
  if (code === TOO_MANY) return back * 1000 * (1 + Math.random());
  // A call rings for 45 seconds, so the connection that rings is back before that.
  const longest = code === COME_BACK ? (stays ? back / 2 : back) : Math.min(back, 5 * 2 ** (failures - 1));
  return longest * 1000 * Math.random();
}

/** One live connection that comes back by itself, waiting longer after each failure. None for a visitor. */
export function connect({ onOpen, onEvent, onState, stays }: Handlers) {
  let socket: WebSocket | null = null;
  let closed = false;
  let resting = false;
  let full = false;
  let been = false;
  let failures = 0;
  let tried = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let rest: ReturnType<typeof setTimeout> | undefined;

  const busy = () => socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING;
  const open = () => {
    clearTimeout(timer);
    if (closed || resting || busy() || !looksSignedIn()) return;
    tried = Date.now();
    const mine = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/v1/live`);
    socket = mine;
    mine.onmessage = ({ data }) => {
      const event = JSON.parse(data) as LiveMessage;
      if (event.type === "ready") {
        failures = 0;
        full = false;
        back = event.data.backSeconds ?? back;
        onState?.(true);
        onOpen?.(send, been);
        been = true;
      } else onEvent(event);
    };
    mine.onclose = ({ code }) => {
      // One that was put to rest is not news for the page.
      if (socket !== mine) return;
      onState?.(false);
      if (FINAL.includes(code)) closed = true;
      if (closed) return;
      failures++;
      full = code === TOO_MANY;
      timer = setTimeout(open, waitMs(code, failures, stays));
    };
  };
  /** The person is doing something, so a page that waits tries now. */
  const hurry = () => {
    if (!full && !busy() && Date.now() - tried > HURRY_MS) open();
  };
  const send = (event: object): boolean => {
    if (socket?.readyState !== WebSocket.OPEN) {
      hurry();
      return false;
    }
    socket.send(JSON.stringify(event));
    return true;
  };
  const wake = () => {
    failures = 0;
    open();
  };
  const seen = () => {
    clearTimeout(rest);
    if (document.visibilityState === "visible") {
      resting = false;
      wake();
    } else if (!stays) {
      rest = setTimeout(() => {
        resting = true;
        clearTimeout(timer);
        const old = socket;
        socket = null;
        old?.close();
      }, HIDDEN_REST_MS);
    }
  };
  /** The browser keeps a page for the way back only when its connection is closed. */
  const put = () => {
    clearTimeout(timer);
    const old = socket;
    socket = null;
    old?.close();
  };
  const shownAgain = ({ persisted }: PageTransitionEvent) => persisted && seen();
  window.addEventListener("pagehide", put);
  window.addEventListener("pageshow", shownAgain);
  window.addEventListener("online", wake);
  document.addEventListener("visibilitychange", seen);
  window.addEventListener("pointerdown", hurry);
  window.addEventListener("keydown", hurry);
  seen();
  open();
  return {
    send,
    close() {
      closed = true;
      clearTimeout(timer);
      clearTimeout(rest);
      window.removeEventListener("pagehide", put);
      window.removeEventListener("pageshow", shownAgain);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", seen);
      window.removeEventListener("pointerdown", hurry);
      window.removeEventListener("keydown", hurry);
      socket?.close();
    },
  };
}

export type Medium = "browser_voice" | "browser_video";

export interface CallStart {
  /** The route that starts this call. */
  path: string;
  medium: Medium;
  /** The other person, as shown while it rings. */
  name: string;
  conversationId?: string;
  liveVideoCheckId?: string;
}

type Desk = (start: CallStart) => Promise<void>;
let desk: Desk | null = null;
/** The one place on the page that runs calls says so here. */
export const setCallDesk = (next: Desk | null) => {
  desk = next;
};
/** A button can be pressed a moment before that place has loaded, so it is waited for. False: it never came. */
export async function startCall(start: CallStart): Promise<boolean> {
  for (let tries = 0; !desk && tries < 100; tries++) await new Promise((done) => setTimeout(done, 100));
  if (!desk) return false;
  await desk(start);
  return true;
}

const places: ((first: boolean) => void)[] = [];
/** However many ringers a page holds, only the first one rings. */
export function takePlace(set: (first: boolean) => void) {
  places.push(set);
  set(places[0] === set);
  return () => {
    places.splice(places.indexOf(set), 1);
    places[0]?.(true);
  };
}
