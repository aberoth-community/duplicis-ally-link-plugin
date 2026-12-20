export type LinkStatus = 'off' | 'connecting' | 'connected' | 'retrying' | 'refused'

/** The subprotocol the relay speaks. The room's passcode hash goes alongside as `auth.<hash>`. */
export const protocol = 'ally-link.v1'

/**
 * Close codes the relay refuses a room with. Retrying cannot help until settings change, so the
 * connection stops and says why.
 */
export const refusals: Readonly<Record<number, string>> = {
  4401: 'The passcode is wrong for this room.',
  4403: 'This room is turned off on the relay.',
  4404: 'No room with this name is set up on the relay.',
}

/** What the relay itself says, in text frames. Allies' messages arrive as binary frames. */
export type RelayNotice =
  | { readonly type: 'welcome'; readonly peers: readonly string[] }
  | { readonly type: 'join'; readonly peer: string }
  | { readonly type: 'leave'; readonly peer: string }

export interface RelayHandlers {
  status(status: LinkStatus, detail?: string): void
  open(): void
  frame(data: ArrayBuffer): void
  notice(notice: RelayNotice): void
}

/** The relay answers this without waking up, so keeping a quiet link open costs nothing. */
const keepAliveMs = 25_000
const firstRetryMs = 1_000
const lastRetryMs = 30_000

/**
 * The WebSocket address of an alliance's room on a relay. Accepts the relay's https or wss
 * address, with or without a trailing slash. Undefined when it is not a web address.
 */
export function roomUrl(relay: string, room: string, peer: string): string | undefined {
  let url: URL
  try {
    url = new URL(relay.trim())
  } catch {
    return
  }
  const schemes: Record<string, string> = {
    'https:': 'wss:',
    'http:': 'ws:',
    'wss:': 'wss:',
    'ws:': 'ws:',
  }
  const scheme = schemes[url.protocol]
  if (!scheme) return
  url.protocol = scheme
  url.pathname = `${url.pathname.replace(/\/+$/, '')}/rooms/${encodeURIComponent(room)}`
  url.search = new URLSearchParams({ peer }).toString()
  url.hash = ''
  return url.toString()
}

function readNotice(text: string): RelayNotice | undefined {
  try {
    const data = JSON.parse(text) as Partial<{ type: string; peer: unknown; peers: unknown }>
    if ((data.type === 'join' || data.type === 'leave') && typeof data.peer === 'string')
      return { type: data.type, peer: data.peer }
    if (data.type === 'welcome' && Array.isArray(data.peers))
      return {
        type: 'welcome',
        peers: data.peers.filter((peer): peer is string => typeof peer === 'string'),
      }
  } catch {
    return
  }
}

/** One connection to the alliance's room, reconnecting with growing delays until stopped. */
export class RelayConnection {
  private socket?: WebSocket
  private retryTimer?: ReturnType<typeof setTimeout>
  private keepAlive?: ReturnType<typeof setInterval>
  private delay = firstRetryMs
  private stopped = true

  constructor(
    private readonly url: string,
    private readonly token: string,
    private readonly handlers: RelayHandlers,
  ) {}

  get connected() {
    return this.socket?.readyState === WebSocket.OPEN
  }

  start() {
    if (!this.stopped) return
    this.stopped = false
    this.connect()
  }

  stop() {
    this.stopped = true
    clearTimeout(this.retryTimer)
    clearInterval(this.keepAlive)
    const socket = this.socket
    this.socket = undefined
    if (socket) {
      socket.onopen = socket.onclose = socket.onmessage = socket.onerror = null
      try {
        socket.close(1000, 'Ally Link stopped')
      } catch {
        // Already closed.
      }
    }
    this.handlers.status('off')
  }

  /** Send a sealed message. Returns false when not connected; nothing is queued. */
  send(data: ArrayBuffer): boolean {
    if (!this.connected) return false
    try {
      this.socket!.send(data)
      return true
    } catch {
      return false
    }
  }

  private connect() {
    if (this.stopped) return
    this.handlers.status('connecting')
    let socket: WebSocket
    try {
      socket = new WebSocket(this.url, [protocol, `auth.${this.token}`])
    } catch (error) {
      this.retry(error instanceof Error ? error.message : 'The relay address was refused.')
      return
    }
    socket.binaryType = 'arraybuffer'
    this.socket = socket
    socket.onopen = () => {
      this.delay = firstRetryMs
      clearInterval(this.keepAlive)
      this.keepAlive = setInterval(() => {
        if (socket.readyState === WebSocket.OPEN) socket.send('ping')
      }, keepAliveMs)
      this.handlers.status('connected')
      this.handlers.open()
    }
    socket.onmessage = ({ data }) => {
      if (data instanceof ArrayBuffer) return this.handlers.frame(data)
      if (typeof data !== 'string' || data === 'pong') return
      const notice = readNotice(data)
      if (notice) this.handlers.notice(notice)
    }
    socket.onclose = ({ code, reason }) => {
      if (this.socket !== socket) return
      this.socket = undefined
      clearInterval(this.keepAlive)
      const refusal = refusals[code]
      if (refusal) {
        this.stopped = true
        clearTimeout(this.retryTimer)
        this.handlers.status('refused', refusal)
        return
      }
      this.retry(
        reason || (code === 1006 ? 'The relay could not be reached.' : `Closed (${code}).`),
      )
    }
    // An error is always followed by a close, which retries.
    socket.onerror = () => {}
  }

  private retry(detail: string) {
    if (this.stopped) return
    const wait = this.delay * (0.75 + Math.random() * 0.5)
    this.delay = Math.min(lastRetryMs, this.delay * 2)
    this.handlers.status('retrying', detail)
    clearTimeout(this.retryTimer)
    this.retryTimer = setTimeout(() => this.connect(), wait)
  }
}
