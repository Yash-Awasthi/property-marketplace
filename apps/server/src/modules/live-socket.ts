import type { FastifyInstance } from "fastify";
import pg from "pg";
import type { WebSocket } from "ws";
import { z } from "zod";
import { asAccount, now } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { languageOf, limit, type Person } from "../http.ts";
import { addressOf } from "../limits.ts";
import { announce, checkSessions, type LiveEvent } from "../live.ts";
import { refusal } from "../restriction.ts";
import { settings } from "../settings.ts";
import { endCallsBetween, endSilentCalls, findCall, finishCall, mayGoOn, stopOutcome } from "./calls.ts";
import { markRead, messageInput, saveMessage } from "./conversations.ts";

const incoming = z.discriminatedUnion("type", [
  z.object({ type: z.literal("message.send"), conversationId: z.uuid(), message: messageInput }),
  z.object({ type: z.literal("conversation.read"), conversationId: z.uuid(), sequence: z.int().min(0) }),
  z.object({ type: z.literal("property.watch"), propertyId: z.uuid() }),
  /** Lets two browsers find each other during an answered or ringing call. */
  z.object({ type: z.literal("call.signal"), callId: z.uuid(), signal: z.record(z.string(), z.unknown()) }),
  /** This page can take signals now. */
  z.object({ type: z.literal("call.ready"), callId: z.uuid() }),
  /** Sent every few seconds while a call is open. A call without it ends. */
  z.object({ type: z.literal("call.alive"), callId: z.uuid() }),
]);

const READS_PER_MINUTE = 120;

interface Connection {
  socket: WebSocket;
  person: Person | null;
  address: string;
  watching: string | null;
  alive: boolean;
  /** Calls this page takes part in. While it answers, they are alive. */
  calls: Set<string>;
  /** For each chat, the newest reading mark that is not saved yet. */
  reads: Map<string, number>;
}

interface Kept {
  to: string[];
  data: unknown;
  at: number;
}

const BUFFER_LIMIT = 1_000_000;
/** Many people share one address in a mobile network. Both limits are for one server process. */
const PER_ADDRESS = 1000;
const PER_ACCOUNT = 10;
const VISITOR_MS = 5000;
const KEPT_PARTS = 200;
const PING_SLICE = 200;
/** A server that stops closes its connections over this long. */
const DRAIN_MS = 5000;
const GOODBYE_MS = 5000;
/** Tells a page to come back later, at a random time. */
const COME_BACK = 1012;

type Index = Map<string, Set<Connection>>;

function add(index: Index, key: string, connection: Connection) {
  index.set(key, (index.get(key) ?? new Set()).add(connection));
}

function drop(index: Index, key: string, connection: Connection) {
  const set = index.get(key);
  set?.delete(connection);
  if (set && !set.size) index.delete(key);
}

export async function liveSocket(app: FastifyInstance) {
  const { db } = app;
  const open = new Set<Connection>();
  const byPerson: Index = new Map();
  const bySession: Index = new Map();
  const byProperty: Index = new Map();
  const byAddress: Index = new Map();
  const kept = new Map<string, Kept[]>();
  const fresh = (item: Kept) => item.at > Date.now() - settings.calls.keepSignalsSeconds * 1000;
  const failed = (what: string) => (error: unknown) => app.log.error({ err: error }, what);

  const write = (connection: Connection, text: string) => {
    if (connection.socket.readyState !== connection.socket.OPEN) return;
    // A browser that stopped reading would fill memory. It reconnects and catches up.
    if (connection.socket.bufferedAmount > BUFFER_LIMIT) connection.socket.terminate();
    else connection.socket.send(text);
  };
  const send = (connection: Connection, data: unknown) => write(connection, JSON.stringify(data));
  const comeBack = (connection: Connection) => connection.socket.close(COME_BACK, "restart");

  function deliver(event: LiveEvent) {
    if (event.type === "offer.changed") {
      const text = JSON.stringify(event);
      for (const connection of byProperty.get(event.property) ?? []) write(connection, text);
    } else if (event.type === "session.ended") {
      for (const connection of bySession.get(event.session) ?? []) {
        send(connection, { type: event.type });
        connection.socket.close(4401, "session ended");
      }
    } else {
      if (event.type === "call.signal") keep(event.data.callId, event.to, event.data);
      const call = event.type === "call.changed" ? (event.data as { callId?: string; ended?: boolean }) : null;
      if (call?.ended) kept.delete(call.callId!);
      const text = JSON.stringify({ type: event.type, data: event.data });
      for (const account of new Set(event.to)) {
        for (const connection of byPerson.get(account) ?? []) {
          if (call?.ended) connection.calls.delete(call.callId!);
          write(connection, text);
        }
      }
    }
  }

  /** Every process keeps them, because the other side may connect to any one of them. */
  function keep(callId: string, to: string[], data: unknown) {
    const list = kept.get(callId) ?? [];
    list.push({ to, data, at: Date.now() });
    if (list.length > KEPT_PARTS) list.shift();
    kept.set(callId, list);
  }

  // One connection listens for changes made by every server process. Unset while it cannot hear them.
  let listener: pg.Client | undefined;
  let stopped = false;
  async function listen() {
    const client = new pg.Client({
      connectionString: env.DATABASE_URL,
      application_name: `live ${process.pid}`,
      keepAlive: true,
      connectionTimeoutMillis: 5000,
    });
    client.on("notification", ({ channel, payload }) => {
      if (!payload) return;
      if (channel === "live") return deliver(JSON.parse(payload));
      // Only for us. No browser hears that there was a block.
      const { blockerId, blockedId } = JSON.parse(payload);
      endCallsBetween(db, blockerId, blockedId).catch(failed("call not ended after a block"));
    });
    client.on("error", () => client.end().catch(() => {}));
    client.on("end", () => {
      if (listener !== client) return;
      listener = undefined;
      if (stopped) return;
      app.log.error("live events lost, listening again");
      // Events were missed, so browsers must reconnect and ask for what is new.
      for (const connection of open) comeBack(connection);
      listenLater();
    });
    try {
      await client.connect();
      await client.query("listen live");
      await client.query("listen account_blocked");
    } catch (error) {
      client.end().catch(() => {});
      throw error;
    }
    if (stopped) await client.end();
    else listener = client;
  }
  function listenLater() {
    setTimeout(() => {
      if (stopped) return;
      listen().catch((error) => {
        failed("not listening for live events")(error);
        listenLater();
      });
    }, 1000).unref();
  }
  await listen();
  async function checkOpen() {
    const sessions = new Set([...open].flatMap((connection) => connection.person?.sessionId ?? []));
    const checked = await checkSessions(db, [...sessions]);
    const ended = new Set<string>();
    for (const connection of open) {
      const { person } = connection;
      // A connection that opened meanwhile was not asked about.
      if (!person || !sessions.has(person.sessionId)) continue;
      const state = checked.valid.get(person.sessionId);
      if (state) connection.person = { ...person, state };
      // Nothing is sent over a session that could not be checked. The browser comes back later.
      else if (checked.failed.has(person.sessionId)) comeBack(connection);
      else ended.add(person.sessionId);
    }
    for (const session of ended) deliver({ type: "session.ended", session });
  }

  /** In slices, so that thousands of pings do not hold up the events. */
  async function heartbeat() {
    let done = 0;
    for (const connection of open) {
      if (!connection.alive) connection.socket.terminate();
      connection.alive = false;
      connection.socket.ping();
      if (++done % PING_SLICE === 0) await new Promise((next) => setImmediate(next));
    }
  }

  let checking = false;
  const timer = setInterval(() => {
    heartbeat().catch(failed("heartbeat failed"));
    for (const [callId, list] of kept) if (!list.some(fresh)) kept.delete(callId);
    // A slow database must not pile up one check on another.
    if (!checking) {
      checking = true;
      checkOpen()
        .catch(failed("sessions not checked"))
        .finally(() => {
          checking = false;
        });
    }
    endSilentCalls(db).catch(failed("silent calls not ended"));
  }, settings.calls.signSeconds * 1000);

  app.addHook("onClose", async () => {
    stopped = true;
    clearInterval(timer);
    for (const connection of open) comeBack(connection);
    await listener?.end();
  });

  const signOfLife = (personId: string, callIds: string[]) =>
    asAccount(db, personId, (trx) =>
      trx
        .updateTable("callRecord")
        .set({ lastSignAt: now })
        .where("id", "in", callIds)
        .where("endedAt", "is", null)
        .execute(),
    );

  function watch(connection: Connection, property: string) {
    if (connection.watching) drop(byProperty, connection.watching, connection);
    connection.watching = property;
    add(byProperty, property, connection);
  }

  /** Before the message waits its turn, so that the one in front knows of it. */
  function noteRead(connection: Connection, text: string) {
    try {
      const event = incoming.parse(JSON.parse(text));
      if (event.type === "conversation.read") connection.reads.set(event.conversationId, event.sequence);
    } catch {
      // What is wrong with it is said when its turn comes.
    }
  }

  // The socket plugin closes with no code when the server stops. Pages are told to come back, a few at a time.
  function leaveSlowly(socket: WebSocket) {
    const close = socket.close.bind(socket);
    socket.close = (code?: number, reason?: string | Buffer) => {
      if (code !== undefined) return close(code, reason);
      setTimeout(() => {
        close(COME_BACK, "restart");
        setTimeout(() => socket.terminate(), GOODBYE_MS).unref();
      }, Math.random() * Math.min(DRAIN_MS, open.size));
    };
  }

  app.get("/live", { websocket: true }, (socket, request) => {
    const connection: Connection = {
      socket,
      person: request.person,
      address: addressOf(request),
      watching: null,
      alive: true,
      calls: new Set(),
      reads: new Map(),
    };
    socket.on("error", () => socket.terminate());
    // Events are not heard just now, and this page would miss them without knowing.
    if (!listener) return comeBack(connection);
    const account = connection.person?.id;
    const session = connection.person?.sessionId;
    const here = byAddress.get(connection.address)?.size ?? 0;
    if (here >= PER_ADDRESS || (account && (byPerson.get(account)?.size ?? 0) >= PER_ACCOUNT)) {
      socket.close(1013, "too many connections");
      return;
    }
    leaveSlowly(socket);
    open.add(connection);
    add(byAddress, connection.address, connection);
    if (account) add(byPerson, account, connection);
    if (session) add(bySession, session, connection);
    // A visitor costs us something only while watching a property.
    const visitor = account
      ? undefined
      : setTimeout(() => !connection.watching && socket.close(4408, "nothing to watch"), VISITOR_MS);
    socket.on("close", () => {
      clearTimeout(visitor);
      open.delete(connection);
      drop(byAddress, connection.address, connection);
      if (account) drop(byPerson, account, connection);
      if (session) drop(bySession, session, connection);
      if (connection.watching) drop(byProperty, connection.watching, connection);
    });
    socket.on("pong", () => {
      connection.alive = true;
      if (account && connection.calls.size)
        signOfLife(account, [...connection.calls]).catch(failed("sign of life not saved"));
    });
    const handle = async (raw: string) => {
      let id: string | undefined;
      try {
        const event = incoming.parse(JSON.parse(raw));
        if (event.type === "property.watch") {
          // A message can still arrive after the close, and nothing would take it off the list again.
          if (open.has(connection)) watch(connection, event.propertyId);
          return;
        }
        if (event.type === "conversation.read") {
          // A newer mark for the chat waits behind this one, and saves for both.
          if (connection.reads.get(event.conversationId) !== event.sequence) return;
          connection.reads.delete(event.conversationId);
        }
        const { person } = connection;
        if (!person) throw new AppError("SIGN_IN");
        const refused = refusal(person.state, "restricted");
        if (refused) throw new AppError(refused, { extra: { state: person.state } });
        if (event.type === "message.send") {
          id = event.message.id;
          await limit(db, `message:${person.id}`, settings.messagesPerMinute, 60);
          const saved = await asAccount(db, person.id, (trx) =>
            saveMessage(trx, person, event.conversationId, event.message),
          );
          send(connection, { type: "message.saved", data: { conversationId: event.conversationId, ...saved } });
        } else if (event.type === "conversation.read") {
          await limit(db, `read:${person.id}`, READS_PER_MINUTE, 60);
          await asAccount(db, person.id, (trx) => markRead(trx, person, event.conversationId, event.sequence));
        } else {
          await limit(db, `signal:${person.id}`, 600, 60);
          const other = await takePart(person, event.callId);
          connection.calls.add(event.callId);
          await signOfLife(person.id, [event.callId]);
          if (event.type === "call.signal") await passSignal(other, event.callId, event.signal);
          else if (event.type === "call.ready") {
            for (const item of kept.get(event.callId) ?? []) {
              if (fresh(item) && item.to.includes(person.id))
                send(connection, { type: "call.signal", data: item.data });
            }
          }
        }
      } catch (error) {
        const known =
          error instanceof AppError
            ? error
            : new AppError(error instanceof z.ZodError || error instanceof SyntaxError ? "BAD_REQUEST" : "SERVER");
        if (known.status >= 500) request.log.error({ err: error }, "live event failed");
        send(connection, {
          type: "error",
          data: { id, code: known.code, message: known.text(languageOf(request)), ...known.extra },
        });
      }
    };
    // One after the other, so that two quick messages keep their order.
    let waiting = Promise.resolve();
    socket.on("message", (raw) => {
      connection.alive = true;
      const text = raw.toString();
      noteRead(connection, text);
      waiting = waiting.then(() => handle(text));
    });
    send(connection, {
      type: "ready",
      data: { signedIn: Boolean(request.person), backSeconds: settings.liveBackSeconds },
    });
    if (request.person) showRinging(connection, request.person).catch(() => {});
  });

  /** A call can start in the moment before this browser was connected. */
  async function showRinging(connection: Connection, person: Person) {
    const calls = await asAccount(db, person.id, (trx) =>
      trx
        .selectFrom("callRecord")
        .leftJoin("conversation", "conversation.id", "callRecord.conversationId")
        .leftJoin("liveVideoCheck", "liveVideoCheck.id", "callRecord.liveVideoCheckId")
        .leftJoin("offer", "offer.id", "liveVideoCheck.offerId")
        .innerJoin("account", "account.id", "callRecord.startedBy")
        .where((eb) =>
          eb.or([
            eb("conversation.buyerId", "=", person.id),
            eb("conversation.sellerId", "=", person.id),
            eb("offer.sellerId", "=", person.id),
            eb("liveVideoCheck.reviewerId", "=", person.id),
          ]),
        )
        .where("callRecord.outcome", "=", "ringing")
        .where("callRecord.endedAt", "is", null)
        .where("callRecord.medium", "!=", "phone")
        .where("callRecord.startedBy", "!=", person.id)
        .select([
          "callRecord.id as callId",
          "callRecord.conversationId",
          "callRecord.liveVideoCheckId",
          "callRecord.medium",
          "callRecord.outcome",
          "callRecord.startedBy as from",
          "account.displayName as name",
        ])
        .execute(),
    );
    for (const { conversationId, liveVideoCheckId, ...data } of calls) {
      const subject = conversationId ? { conversationId } : { liveVideoCheckId };
      send(connection, { type: "call.changed", data: { ...subject, ...data } });
    }
  }

  /** Every rule again. A call that may not go on ends here, and the sender learns only that it is over. */
  async function takePart(person: Person, callId: string): Promise<string> {
    const other = await asAccount(db, person.id, async (trx) => {
      const call = await findCall(trx, person.id, callId);
      if (call.endedAt) throw new AppError("NOT_FOUND");
      if (await mayGoOn(trx, call)) return call.people.find((account) => account !== person.id)!;
      await finishCall(trx, call, stopOutcome(call, null));
      return null;
    });
    if (!other) throw new AppError("WRONG_STEP");
    return other;
  }

  async function passSignal(other: string, callId: string, signal: Record<string, unknown>) {
    // Connection details can pass 8,000 bytes, so they are split and joined again by the browser.
    const text = JSON.stringify(signal);
    const size = 3000;
    const parts = Math.ceil(text.length / size);
    const batch = crypto.randomUUID();
    for (let part = 0; part < parts; part++) {
      const data = { callId, batch, part, parts, text: text.slice(part * size, (part + 1) * size) };
      await announce(db, { type: "call.signal", to: [other], data });
    }
  }
}
