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
    socket.onclose = () => {
      onState?.(false);
      if (closed) return;
      failures++;
      timer = setTimeout(open, Math.min(30_000, 500 * 2 ** failures) * (0.7 + Math.random() * 0.6));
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
