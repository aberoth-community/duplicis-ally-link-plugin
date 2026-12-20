/**
 * Ally Link relay: named rooms, each with a passcode set by the relay's owner, which pass each
 * member's encrypted messages to the others. Rooms are listed in a D1 database; a connection to a
 * room that is not listed, is turned off, or comes without its passcode is refused before a room
 * is created. Rooms are Durable Objects using the WebSocket Hibernation API, so a quiet room costs
 * nothing while its members stay connected.
 *
 * Clients never send the passcode itself. They send a hash of it, which the relay compares with
 * its own hash of the stored passcode, and they encrypt every message with a key stretched from
 * it. Binary frames are those sealed messages, which the relay passes on unread; text frames are
 * the relay's own notices.
 */
import { DurableObject } from 'cloudflare:workers'

export interface Env {
  ALLY_ROOMS: DurableObjectNamespace<AllyRoom>
  /** The room list. Created on first deploy; the table is created on first use. */
  ALLY_DB: D1Database
  /** Most members connected to one room at a time, unless its row sets its own. */
  MAX_PEERS?: string
  /** Largest message the relay passes on, in bytes. */
  MAX_MESSAGE_BYTES?: string
}

/** The subprotocol clients and the relay agree on. Clients also send `auth.<hash>`. */
const protocol = 'ally-link.v1'
const roomPath = /^\/rooms\/([^/]+)\/?$/
/** Longest room name, in characters. */
const maxName = 64
const peerPattern = /^[A-Za-z0-9_-]{1,64}$/
const authPattern = /^auth\.([0-9a-f]{64})$/
/** Messages a member may send per second, and how many may build up for a burst. */
const ratePerSecond = 20
const burst = 60
/** How long a room's row is remembered before it is read again. */
const roomCacheMs = 60_000

/** Close codes a refused client is told, so it can say why and stop retrying. */
const refusals = {
  wrongPasscode: { code: 4401, reason: 'Wrong passcode for this room' },
  disabled: { code: 4403, reason: 'This room is turned off' },
  unknownRoom: { code: 4404, reason: 'No such room on this relay' },
} as const

type Attachment = { peer: string }
type Room = { id: number; token: string; enabled: boolean; maxPeers?: number }

function number(value: string | number | null | undefined, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/**
 * A room name as clients send and hash it: without surrounding spaces, in lower case. Undefined
 * when it is empty, too long or holds control characters. Kept in step with the plugin.
 */
function roomKey(name: string): string | undefined {
  const key = name.normalize('NFC').trim().toLowerCase()
  return key && key.length <= maxName && !/[\u0000-\u001f\u007f]/.test(key) ? key : undefined
}

/** What a client sends for a room's passcode. Kept in step with the plugin's crypto. */
async function authToken(room: string, passcode: string): Promise<string> {
  const text = `duplicis-ally-link:auth:v3:${room}:${passcode.normalize('NFC')}`
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

function sameToken(a: string, b: string): boolean {
  const left = new TextEncoder().encode(a)
  const right = new TextEncoder().encode(b)
  return left.byteLength === right.byteLength && crypto.subtle.timingSafeEqual(left, right)
}

let schema: Promise<unknown> | undefined
const rooms = new Map<string, { room: Room | null; at: number }>()

/** Create the room table the first time this copy of the Worker needs it. */
function ensureSchema(db: D1Database) {
  schema ??= db
    .prepare(
      `CREATE TABLE IF NOT EXISTS rooms (
        id INTEGER PRIMARY KEY,
        name TEXT NOT NULL DEFAULT '',
        passcode TEXT NOT NULL,
        enabled INTEGER NOT NULL DEFAULT 1,
        max_peers INTEGER
      )`,
    )
    .run()
    .then(() =>
      // Names must be unique. A list that already has two rooms of one name still works: the
      // older room answers to it.
      db
        .prepare('CREATE UNIQUE INDEX IF NOT EXISTS rooms_name ON rooms (name COLLATE NOCASE)')
        .run()
        .catch((error) => console.warn('Two rooms share a name; the older one is used.', error)),
    )
    .catch((error) => {
      schema = undefined
      throw error
    })
  return schema
}

/**
 * A room's row by name, ignoring case and surrounding spaces, remembered for a minute so
 * connections do not each read the database.
 */
async function findRoom(db: D1Database, key: string): Promise<Room | null> {
  const cached = rooms.get(key)
  if (cached && Date.now() - cached.at < roomCacheMs) return cached.room
  await ensureSchema(db)
  const row = await db
    .prepare(
      'SELECT id, passcode, enabled, max_peers FROM rooms WHERE trim(name) = ? COLLATE NOCASE ORDER BY id LIMIT 1',
    )
    .bind(key)
    .first<{ id: number; passcode: string; enabled: number; max_peers: number | null }>()
  const room: Room | null = row
    ? {
        id: row.id,
        token: await authToken(key, String(row.passcode)),
        enabled: !!row.enabled,
        ...(row.max_peers ? { maxPeers: row.max_peers } : {}),
      }
    : null
  rooms.set(key, { room, at: Date.now() })
  return room
}

/**
 * Complete the WebSocket handshake only to close it with a reason. A refused HTTP upgrade
 * reaches browser code as a bare failure, while a close code tells the client why.
 */
function refuse({ code, reason }: { code: number; reason: string }): Response {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
  server.accept()
  server.close(code, reason)
  return new Response(null, {
    status: 101,
    webSocket: client,
    headers: { 'Sec-WebSocket-Protocol': protocol },
  })
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/' || url.pathname === '/health')
      return new Response('Ally Link relay is running.\n', {
        headers: { 'content-type': 'text/plain; charset=utf-8' },
      })
    const match = roomPath.exec(url.pathname)
    if (!match) return new Response('Not found.\n', { status: 404 })
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
      return new Response('Connect with a WebSocket.\n', { status: 426 })
    if (!peerPattern.test(url.searchParams.get('peer') ?? ''))
      return new Response('Missing or invalid peer.\n', { status: 400 })
    const offered = (request.headers.get('Sec-WebSocket-Protocol') ?? '')
      .split(',')
      .map((item) => item.trim())
    if (!offered.includes(protocol))
      return new Response('Update Ally Link to connect to this relay.\n', { status: 400 })
    const token = offered.map((item) => authPattern.exec(item)?.[1]).find(Boolean)

    let key: string | undefined
    try {
      key = roomKey(decodeURIComponent(match[1]!))
    } catch {
      key = undefined
    }
    if (!key) return new Response('Invalid room name.\n', { status: 400 })
    const room = await findRoom(env.ALLY_DB, key)
    if (!room) return refuse(refusals.unknownRoom)
    if (!token || !sameToken(token, room.token)) return refuse(refusals.wrongPasscode)
    if (!room.enabled) return refuse(refusals.disabled)
    const forwarded = new Request(request)
    forwarded.headers.set(
      'X-Ally-Max-Peers',
      String(number(room.maxPeers, number(env.MAX_PEERS, 50))),
    )
    // Keyed by the row, so renaming a room keeps its members together.
    return env.ALLY_ROOMS.getByName(`room:${room.id}`).fetch(forwarded)
  },
} satisfies ExportedHandler<Env>

export class AllyRoom extends DurableObject<Env> {
  /** Each member's message allowance; rebuilt when the room wakes from hibernation. */
  private readonly allowance = new Map<WebSocket, { tokens: number; at: number }>()

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env)
    // Keep-alives are answered without waking the room or counting as billed time.
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'))
  }

  override async fetch(request: Request): Promise<Response> {
    const peer = new URL(request.url).searchParams.get('peer')!
    const others = this.ctx.getWebSockets()
    if (others.length >= number(request.headers.get('X-Ally-Max-Peers'), 50))
      return new Response('This room is full.\n', { status: 503 })
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ peer } satisfies Attachment)
    const peers = others.flatMap((socket) => this.peerOf(socket) ?? [])
    server.send(JSON.stringify({ type: 'welcome', peers }))
    this.broadcast(JSON.stringify({ type: 'join', peer }), server)
    return new Response(null, {
      status: 101,
      webSocket: client,
      headers: { 'Sec-WebSocket-Protocol': protocol },
    })
  }

  override async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer) {
    // Members' messages are binary. Text other than the keep-alive is ignored.
    if (typeof message === 'string') return
    if (message.byteLength > number(this.env.MAX_MESSAGE_BYTES, 256 * 1024)) {
      ws.close(1009, 'Message too large')
      return
    }
    if (!this.allow(ws)) return
    this.broadcast(message, ws)
  }

  override async webSocketClose(ws: WebSocket, code: number, reason: string) {
    this.left(ws)
    // Complete the closing handshake; codes the runtime reserves cannot be sent back.
    try {
      if (code >= 1000 && code < 5000 && ![1004, 1005, 1006, 1015].includes(code))
        ws.close(code, reason)
      else ws.close()
    } catch {
      // Already closed.
    }
  }

  override async webSocketError(ws: WebSocket) {
    this.left(ws)
  }

  private left(ws: WebSocket) {
    this.allowance.delete(ws)
    const peer = this.peerOf(ws)
    if (peer) this.broadcast(JSON.stringify({ type: 'leave', peer }), ws)
  }

  private peerOf(ws: WebSocket): string | undefined {
    return (ws.deserializeAttachment() as Attachment | null)?.peer
  }

  /** A token bucket per member, so one runaway client cannot flood the room. */
  private allow(ws: WebSocket): boolean {
    const now = Date.now()
    const bucket = this.allowance.get(ws) ?? { tokens: burst, at: now }
    bucket.tokens = Math.min(burst, bucket.tokens + ((now - bucket.at) / 1000) * ratePerSecond)
    bucket.at = now
    this.allowance.set(ws, bucket)
    if (bucket.tokens < 1) return false
    bucket.tokens -= 1
    return true
  }

  private broadcast(message: string | ArrayBuffer, except?: WebSocket) {
    for (const socket of this.ctx.getWebSockets()) {
      if (socket === except) continue
      try {
        socket.send(message)
      } catch {
        // A member mid-disconnect; their close handler tells the others.
      }
    }
  }
}
