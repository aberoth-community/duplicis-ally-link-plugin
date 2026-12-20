/**
 * Ally Link relay: one room per alliance, which passes each member's encrypted messages to the
 * others. Rooms are Durable Objects using the WebSocket Hibernation API, so a quiet room costs
 * nothing while its members stay connected.
 *
 * The relay never sees an alliance's passphrase or what members send. Clients derive the room ID
 * and an AES-GCM key from the passphrase; the room ID is all that reaches the relay, and every
 * binary frame is sealed with the key. Text frames are the relay's own notices.
 */
import { DurableObject } from 'cloudflare:workers'

export interface Env {
  ALLY_ROOMS: DurableObjectNamespace<AllyRoom>
  /** Most members connected to one room at a time. */
  MAX_PEERS?: string
  /** Largest message the relay passes on, in bytes. */
  MAX_MESSAGE_BYTES?: string
}

const roomPath = /^\/rooms\/([0-9a-f]{64})\/?$/
const peerPattern = /^[A-Za-z0-9_-]{1,64}$/
/** Messages a member may send per second, and how many may build up for a burst. */
const ratePerSecond = 20
const burst = 60

type Attachment = { peer: string }

function number(value: string | undefined, fallback: number) {
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback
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
    return env.ALLY_ROOMS.getByName(match[1]!).fetch(request)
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
    if (others.length >= number(this.env.MAX_PEERS, 50))
      return new Response('This alliance room is full.\n', { status: 503 })
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket]
    this.ctx.acceptWebSocket(server)
    server.serializeAttachment({ peer } satisfies Attachment)
    const peers = others.flatMap((socket) => this.peerOf(socket) ?? [])
    server.send(JSON.stringify({ type: 'welcome', peers }))
    this.broadcast(JSON.stringify({ type: 'join', peer }), server)
    return new Response(null, { status: 101, webSocket: client })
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
