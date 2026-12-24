export interface LiveMessage {
  type: string;
  // biome-ignore lint/suspicious/noExplicitAny: each event has its own content, checked where it is used
  data: any;
}

interface Handlers {
  onOpen?: (send: (event: object) => void) => void;
  onEvent: (event: LiveMessage) => void;
  /** False while there is no live connection, so the page can ask for news itself. */
  onState?: (open: boolean) => void;
}

/** The session ended, or there is nothing here for a visitor. Coming back would change nothing. */
const FINAL = [4401, 4408];
const TOO_MANY = 1013;

/** One live connection that comes back by itself, waiting longer after each failure. */
export function connect({ onOpen, onEvent, onState }: Handlers) {
  let socket: WebSocket | null = null;
  let closed = false;
  let failures = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const send = (event: object): boolean => {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(event));
    return true;
  };
  const open = () => {
    if (closed) return;
    socket = new WebSocket(`${location.protocol === "https:" ? "wss" : "ws"}://${location.host}/v1/live`);
    socket.onmessage = ({ data }) => {
      const event = JSON.parse(data) as LiveMessage;
      if (event.type === "ready") {
        failures = 0;
        onState?.(true);
        onOpen?.(send);
      } else onEvent(event);
    };
    socket.onclose = ({ code }) => {
      onState?.(false);
      if (FINAL.includes(code)) closed = true;
      if (closed) return;
      failures++;
      const wait = code === TOO_MANY ? 60_000 : Math.min(30_000, 500 * 2 ** failures);
      timer = setTimeout(open, wait * (0.7 + Math.random() * 0.6));
    };
  };
  const wake = () => {
    if (closed || socket?.readyState === WebSocket.OPEN || socket?.readyState === WebSocket.CONNECTING) return;
    clearTimeout(timer);
    failures = 0;
    open();
  };
  window.addEventListener("online", wake);
  document.addEventListener("visibilitychange", wake);
  open();
  return {
    send,
    close() {
      closed = true;
      clearTimeout(timer);
      window.removeEventListener("online", wake);
      document.removeEventListener("visibilitychange", wake);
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
