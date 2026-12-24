import type { FastifyInstance } from "fastify";
import pg from "pg";
import type { WebSocket } from "ws";
import { z } from "zod";
import { asAccount, now } from "../db.ts";
import { env } from "../env.ts";
import { AppError } from "../errors.ts";
import { languageOf, limit, type Person } from "../http.ts";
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

interface Connection {
  socket: WebSocket;
  person: Person | null;
  address: string;
  watching: string | null;
  alive: boolean;
  /** Calls this page takes part in. While it answers, they are alive. */
  calls: Set<string>;
}

interface Kept {
  to: string[];
  data: unknown;
  at: number;
}

const BUFFER_LIMIT = 1_000_000;
/** Many people share one address in a mobile network. Both limits are for one server process. */
const PER_ADDRESS = 200;
const PER_ACCOUNT = 10;
const VISITOR_MS = 5000;
const KEPT_PARTS = 200;

export async function liveSocket(app: FastifyInstance) {
  const { db } = app;
  const open = new Set<Connection>();
  const byPerson = new Map<string, Set<Connection>>();
  const byAddress = new Map<string, number>();
  const kept = new Map<string, Kept[]>();
  const fresh = (item: Kept) => item.at > Date.now() - settings.calls.keepSignalsSeconds * 1000;
  const failed = (what: string) => (error: unknown) => app.log.error({ err: error }, what);

  const send = (connection: Connection, data: unknown) => {
    if (connection.socket.readyState !== connection.socket.OPEN) return;
    // A browser that stopped reading would fill memory. It reconnects and catches up.
    if (connection.socket.bufferedAmount > BUFFER_LIMIT) connection.socket.terminate();
    else connection.socket.send(JSON.stringify(data));
  };

  const connectionsOf = (accounts: string[]) =>
    [...new Set(accounts)].flatMap((account) => [...(byPerson.get(account) ?? [])]);

  function deliver(event: LiveEvent) {
    if (event.type === "offer.changed") {
      for (const connection of open) if (connection.watching === event.property) send(connection, event);
    } else if (event.type === "session.ended") {
      for (const connection of open) {
        if (connection.person?.sessionId !== event.session) continue;
        send(connection, { type: event.type });
        connection.socket.close(4401, "session ended");
      }
    } else {
      if (event.type === "call.signal") keep(event.data.callId, event.to, event.data);
      const call = event.type === "call.changed" ? (event.data as { callId?: string; ended?: boolean }) : null;
      if (call?.ended) kept.delete(call.callId!);
      for (const connection of connectionsOf(event.to)) {
        if (call?.ended) connection.calls.delete(call.callId!);
        send(connection, { type: event.type, data: event.data });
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

  // One connection listens for changes made by every server process.
  let listener: pg.Client | undefined;
  let stopped = false;
  async function listen() {
    const client = new pg.Client({ connectionString: env.DATABASE_URL, keepAlive: true });
    client.on("notification", ({ channel, payload }) => {
      if (!payload) return;
      if (channel === "live") return deliver(JSON.parse(payload));
      // Only for us. No browser hears that there was a block.
      const { blockerId, blockedId } = JSON.parse(payload);
      endCallsBetween(db, blockerId, blockedId).catch(failed("call not ended after a block"));
    });
    client.on("error", () => client.end().catch(() => {}));
    client.on("end", () => {
      listener = undefined;
      if (stopped) return;
      // Events were missed, so browsers must reconnect and ask for what is new.
      for (const connection of open) connection.socket.close(1012, "restart");
      setTimeout(() => !stopped && listen().catch(() => {}), 1000).unref();
    });
    await client.connect();
    await client.query("listen live");
    await client.query("listen account_blocked");
    listener = client;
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
      else if (checked.failed.has(person.sessionId)) connection.socket.close(1012, "restart");
      else ended.add(person.sessionId);
    }
    for (const session of ended) deliver({ type: "session.ended", session });
  }

  const timer = setInterval(() => {
    for (const connection of open) {
      if (!connection.alive) connection.socket.terminate();
      connection.alive = false;
      connection.socket.ping();
    }
    for (const [callId, list] of kept) if (!list.some(fresh)) kept.delete(callId);
    checkOpen().catch(failed("sessions not checked"));
    endSilentCalls(db).catch(failed("silent calls not ended"));
  }, settings.calls.signSeconds * 1000);

  app.addHook("onClose", async () => {
    stopped = true;
    clearInterval(timer);
    for (const connection of open) connection.socket.close(1001, "restart");
    await listener?.end();
  });

  const signOfLife = (callIds: string[]) =>
    db.updateTable("callRecord").set({ lastSignAt: now }).where("id", "in", callIds).where("endedAt", "is", null);

  app.get("/live", { websocket: true }, (socket, request) => {
    const connection: Connection = {
      socket,
      person: request.person,
      address: request.ip,
      watching: null,
      alive: true,
      calls: new Set(),
    };
    socket.on("error", () => socket.terminate());
    const account = connection.person?.id;
    const mine = account ? (byPerson.get(account) ?? new Set<Connection>()) : null;
    const here = byAddress.get(connection.address) ?? 0;
    if (here >= PER_ADDRESS || (mine?.size ?? 0) >= PER_ACCOUNT) {
      socket.close(1013, "too many connections");
      return;
    }
    open.add(connection);
    byAddress.set(connection.address, here + 1);
    if (mine) byPerson.set(account!, mine.add(connection));
    // A visitor costs us something only while watching a property.
    const visitor = account
      ? undefined
      : setTimeout(() => !connection.watching && socket.close(4408, "nothing to watch"), VISITOR_MS);
    socket.on("close", () => {
      clearTimeout(visitor);
      open.delete(connection);
      const left = byAddress.get(connection.address)! - 1;
      if (left) byAddress.set(connection.address, left);
      else byAddress.delete(connection.address);
      mine?.delete(connection);
      if (mine && !mine.size) byPerson.delete(account!);
    });
    socket.on("pong", () => {
      connection.alive = true;
      if (connection.calls.size)
        signOfLife([...connection.calls])
          .execute()
          .catch(failed("sign of life not saved"));
    });
    socket.on("message", async (raw) => {
      connection.alive = true;
      let id: string | undefined;
      try {
        const event = incoming.parse(JSON.parse(raw.toString()));
        if (event.type === "property.watch") {
          connection.watching = event.propertyId;
          return;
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
          await asAccount(db, person.id, (trx) => markRead(trx, person, event.conversationId, event.sequence));
        } else {
          await limit(db, `signal:${person.id}`, 600, 60);
          const other = await takePart(person, event.callId);
          connection.calls.add(event.callId);
          await signOfLife([event.callId]).execute();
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
    });
    send(connection, { type: "ready", data: { signedIn: Boolean(request.person) } });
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
