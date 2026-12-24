import { client, GameConstants, Plugin } from '@duplicis/core'
import type { Duplicis } from '@duplicis/types'
import { AccountOutbox, chunks, type SharedAccount } from './accounts'
import { alertText, deathText, nameList, ownAlertText } from './alerts'
import {
  bindings,
  defaultAlertKey,
  defaultAlertSeconds,
  defaultHpColor,
  defaultInterval,
  killNotices,
  maxAlertSeconds,
  maxInterval,
  minAlertSeconds,
  minInterval,
} from './bindings'
import { RelayConnection, roomUrl, type LinkStatus, type RelayNotice } from './connection'
import { deriveKeys, maxRoomName, open, roomKey, seal, type LinkKeys } from './crypto'
import { diedAt, KillNotices, killText } from './kills'
import { hpLabels, type AllyHp, type HpLabelOptions } from './labels'
import {
  limits,
  parseMessage,
  protocolVersion,
  readRealm,
  sameSection,
  type AlertSection,
  type CampSection,
  type DeathSection,
  type HpSection,
  type KillSection,
  type Message,
  type Realm,
  type SightingsSection,
  type ViewSection,
} from './protocol'
import {
  loadProviders,
  type ChatChannelLike,
  type MapSightingLike,
  type MapSnapshotLike,
  type Providers,
} from './providers'
import { matchesShortcut, parseShortcut, type Shortcut } from './shortcut'
import Icon from './Icon.svelte'
import Menu from './Menu.svelte'

/** An ally as the sidebar lists them. */
export interface AllySummary {
  readonly id: string
  readonly name: string
  readonly area?: string
  readonly realm?: Realm
  /** Every realm shares the ally's area, so their realm does not matter. */
  readonly crossRealm: boolean
  readonly located: boolean
  /** How many characters they share seeing; undefined when they do not share sightings. */
  readonly sightings?: number
  readonly hp?: Readonly<{ current: number; max: number }>
  /** When they last sent anything, in milliseconds since the epoch. */
  readonly seen: number
}

export interface KillRecord {
  /** The same for every ally's report of one death. */
  readonly id: number
  readonly text: string
  readonly at: number
}

interface Peer {
  readonly id: string
  name: string
  seq: number
  seen: number
  view?: ViewSection
  sightings?: SightingsSection
  hp?: HpSection
  camps?: readonly CampSection[]
}

type StateSections = {
  view: ViewSection | null
  sightings: SightingsSection | null
  hp: HpSection | null
  camps: readonly CampSection[] | null
}
type Sendable = Omit<Message, 'v' | 'from' | 'seq' | 'name'>

/** Everyone resends their whole state this often, so allies who missed a change catch up. */
const heartbeatMs = 10_000
/** An ally who sent nothing for this long has gone. */
const staleMs = 30_000
/** The relay refuses larger frames. */
const maxFrameBytes = 240 * 1024
/** Settings are typed a key at a time; wait for a pause before reconnecting. */
const restartDelayMs = 800

const flagKeys = [
  'sharePosition',
  'shareSightings',
  'sharePings',
  'shareDetections',
  'shareDeaths',
  'shareHp',
  'shareKills',
  'shareCamps',
  'shareAccounts',
  'shareAccountDetails',
  'showAllies',
  'showSightings',
  'showPings',
  'showDetections',
  'showDeaths',
  'showCamps',
  'showHp',
  'hpAbove',
  'hpShareLine',
  'receiveAccounts',
  'chatIndicator',
] as const
type Flag = (typeof flagKeys)[number]

const round = (value: number) => Math.round(value)

export class AllyLinkPlugin extends Plugin {
  static override name = '@duplicis/plugin-ally-link'
  static override icon = { component: Icon }
  static override menu = { component: Menu }

  readonly bind = bindings(this)

  /** The link's state, for the sidebar. */
  status = $state<LinkStatus>('off')
  statusDetail = $state('')
  /** Why the link is not running, when settings are missing. */
  setupHint = $state('')
  allies = $state.raw<readonly AllySummary[]>([])
  recentKills = $state.raw<readonly KillRecord[]>([])
  /** The room connected to, for the sidebar. */
  roomName = $state('')
  /** Disconnected from the sidebar: stays off until Connect is pressed. */
  disconnected = $state(false)
  /** While this client's under attack alert can be cancelled. */
  alertActive = $state(false)
  /** The alert key's name, as settings recorded it. */
  alertKeyName = $state(defaultAlertKey)
  /** Which plugins were found to share data from and show it in. */
  found = $state.raw({
    map: false,
    hp: false,
    champions: false,
    autoMarker: false,
    chatWindow: false,
  })

  private readonly flags: Record<Flag, boolean> = {
    sharePosition: true,
    shareSightings: true,
    sharePings: true,
    shareDetections: true,
    shareDeaths: true,
    shareHp: true,
    shareKills: true,
    shareCamps: true,
    shareAccounts: true,
    shareAccountDetails: false,
    showAllies: true,
    showSightings: true,
    showPings: true,
    showDetections: true,
    showDeaths: true,
    showCamps: true,
    showHp: true,
    hpAbove: true,
    hpShareLine: true,
    receiveAccounts: true,
    chatIndicator: true,
  }
  private relay = ''
  private room = ''
  private passcode = ''
  private connectEnabled = true
  private interval = defaultInterval
  private hpAlignment: HpLabelOptions['alignment'] = 'default'
  private hpColor = defaultHpColor
  private killNotice: (typeof killNotices)[number] = 'Toast'

  private running = false
  private providers: Providers = {}
  private connection?: RelayConnection
  private keys?: LinkKeys
  private peerId = ''
  private seq = 0
  private linkGeneration = 0
  private restartTimer?: ReturnType<typeof setTimeout>
  private tickTimer?: ReturnType<typeof setInterval>
  private fullStateTimer?: ReturnType<typeof setTimeout>
  private outgoing: Promise<unknown> = Promise.resolve()
  private incoming: Promise<unknown> = Promise.resolve()
  private lastSent: Partial<StateSections> = {}
  private lastFull = 0

  private mapSnapshot?: MapSnapshotLike
  private localSightings?: { area: string; sightings: readonly MapSightingLike[] }
  private stopSightings?: () => void
  private localHp?: { current: number; max: number }
  private localAccounts?: readonly SharedAccount[]
  private localCamps?: readonly CampSection[]
  /** The room last joined, by its token: kills allies reported there stay out of any other. */
  private lastRoom?: string
  private readonly outbox = new AccountOutbox()
  private readonly notices = new KillNotices()
  private notification?: { dispose?: () => void; timer: ReturnType<typeof setTimeout> }

  /** The chat window's alliance tab. */
  private chat?: ChatChannelLike

  private alertShortcut?: Shortcut
  private alertSeconds = defaultAlertSeconds
  /** This client's latest alert: cancellable while `timer` runs, acknowledged until replaced. */
  private sentAlert?: {
    id: string
    timer?: ReturnType<typeof setTimeout>
    acks: string[]
    toast?: string
    ackToast?: string
  }
  /** Allies' alerts on screen, by `peer:alert` ID. */
  private readonly allyAlerts = new Map<
    string,
    { toast: string; name: string; timer: ReturnType<typeof setTimeout> }
  >()

  private readonly peers = new Map<string, Peer>()
  private allyHp: readonly AllyHp[] = []

  private get utils() {
    return client.pluginUtils.forPlugin(this)
  }

  override async onLoad() {
    const utils = this.utils
    this.running = true
    for (const flag of flagKeys)
      await this.watch(this.bind[flag], (value) => {
        if (this.flags[flag] === value) return
        this.flags[flag] = value
        this.flagChanged(flag)
      })
    await this.watch(this.bind.hpAlignment, (value) => {
      this.hpAlignment = value === 'Left' ? 'left' : value === 'Right' ? 'right' : 'default'
    })
    await this.watch(this.bind.hpColor, (value) => {
      this.hpColor = /^#[0-9a-f]{6}$/i.test(value) ? value : defaultHpColor
    })
    await this.watch(this.bind.killNotice, (value) => {
      this.killNotice = killNotices.includes(value as never)
        ? (value as (typeof killNotices)[number])
        : 'Toast'
    })
    await this.watch(this.bind.alertKey, (value) => {
      this.alertShortcut = parseShortcut(value)
      this.alertKeyName = value || defaultAlertKey
    })
    await this.watch(this.bind.alertSeconds, (value) => {
      this.alertSeconds = Number.isFinite(value)
        ? Math.min(maxAlertSeconds, Math.max(minAlertSeconds, Math.round(value)))
        : defaultAlertSeconds
    })
    await this.watch(this.bind.interval, (value) => {
      this.interval = Number.isFinite(value)
        ? Math.min(maxInterval, Math.max(minInterval, Math.round(value)))
        : defaultInterval
      if (this.tickTimer) this.startTicking()
    })
    await this.watch(this.bind.relay, (value) => {
      this.relay = value.trim()
      this.scheduleRestart()
    })
    await this.watch(this.bind.room, (value) => {
      this.room = value
      this.scheduleRestart()
    })
    await this.watch(this.bind.passcode, (value) => {
      this.passcode = value
      this.scheduleRestart()
    })
    await this.watch(this.bind.connect, (value) => {
      this.connectEnabled = value
      this.scheduleRestart(0)
    })

    this.providers = await loadProviders()
    if (!this.running) return
    const { map, hp, champions, autoMarker, chatWindow } = this.providers
    this.found = {
      map: !!map,
      hp: !!hp,
      champions: !!champions,
      autoMarker: !!autoMarker,
      chatWindow: !!chatWindow,
    }
    if (chatWindow) {
      const chat = (this.chat = chatWindow.openChatChannel({
        id: 'ally-link',
        label: 'Alliance',
        placeholder: 'message your alliance...',
        empty:
          'Messages to and from your alliance will appear here. They are not said in the game.',
        maxLength: limits.chat,
        send: (text) => this.sendChat(text),
      }))
      utils.own(() => chat.close())
    }
    if (map) {
      utils.own(map.subscribeToMap((snapshot) => (this.mapSnapshot = snapshot)))
      const pings = map.observeMapPings?.((ping) => {
        // A ping placed while previewing another realm belongs to that realm.
        const realm = readRealm(ping.realm) ?? this.ownRealm
        if (this.flags.sharePings)
          this.send({
            pings: [
              {
                area: ping.area,
                ...(realm ? { realm } : {}),
                x: round(ping.point.x),
                y: round(ping.point.y),
              },
            ],
          })
      })
      if (pings) utils.own(pings)
      const detections = map.observeMapDetections?.((detection) => {
        if (!this.flags.shareDetections) return
        const { area, origin, name, kind, yards, direction } = detection
        const realm = readRealm(detection.realm) ?? this.ownRealm
        this.send({
          detects: [
            {
              area,
              ...(realm ? { realm } : {}),
              origin: { x: round(origin.x), y: round(origin.y) },
              name,
              kind,
              ...(direction && yards !== undefined ? { yards, direction } : {}),
            },
          ],
        })
      })
      if (detections) utils.own(detections)
      const deaths = map.observeMapDeaths?.((death) => {
        if (!this.flags.shareDeaths) return
        const realm = readRealm(death.realm) ?? this.ownRealm
        const section: DeathSection = {
          area: death.area,
          ...(realm ? { realm } : {}),
          x: round(death.point.x),
          y: round(death.point.y),
        }
        // Map names the character who died, before the session the game ends takes the name.
        this.send({ deaths: [section] }, death.name)
      })
      if (deaths) utils.own(deaths)
    }
    if (hp) utils.own(hp.subscribeToHP((value) => (this.localHp = value)))
    if (champions)
      utils.own(
        champions.subscribeToAccounts((accounts) => {
          this.localAccounts = accounts
          this.sendAccounts(false)
        }),
      )
    if (autoMarker)
      utils.own(
        autoMarker.observeMarkedKills((marked) => {
          const kill: KillSection = {
            boss: marked.boss,
            realm: marked.realm,
            areas: [...marked.areas],
            ...(marked.ordinal ? { ordinal: marked.ordinal } : {}),
            at: marked.at,
            ...(marked.tagId !== undefined ? { tagId: marked.tagId } : {}),
            ...(marked.textId !== undefined ? { textId: marked.textId } : {}),
          }
          // Allies' reports of a kill this client marked stay quiet.
          const { notice } = this.notices.note(kill, marked.at, this.characterName, true)
          // An ally's notice of it already showing gives way to Auto Marker's own.
          if (notice.toast) client.sidebar.toastDismiss(notice.toast)
          if (this.flags.shareKills)
            this.send({ kills: [{ ...kill, ago: Math.max(0, Date.now() - marked.at) }] })
        }),
      )
    const camps = autoMarker?.subscribeToCamps?.((list) => {
      this.localCamps = list.map(({ boss, realm }) => ({ boss, realm }))
    })
    if (camps) utils.own(camps)
    this.installHpLabels()

    // Read before the game, so the alert key is not also typed into it.
    const alertKey = (event: KeyboardEvent) => this.alertKeyDown(event)
    window.addEventListener('keydown', alertKey, true)
    utils.own(() => window.removeEventListener('keydown', alertKey, true))
    utils.own(() => this.clearAlerts())

    const expiry = setInterval(() => this.expirePeers(), 5_000)
    utils.own(() => clearInterval(expiry))
    utils.own(() => this.clearNotification())
    this.scheduleRestart(0)
  }

  override onExit() {
    this.running = false
    clearTimeout(this.restartTimer)
    this.stopLink()
    this.stopSightings?.()
    this.stopSightings = undefined
    this.clearNotification()
    this.chat?.close()
    this.chat = undefined
    this.clearAlerts()
    if (client.sidebar.opened() === this.name) client.sidebar.close()
  }

  /** Connect now, as after changing settings, ending a disconnect from the sidebar. */
  connect() {
    this.disconnected = false
    this.scheduleRestart(0)
  }

  /** Leave the room and stay out of it, through settings changes, until `connect`. */
  disconnect() {
    this.disconnected = true
    clearTimeout(this.restartTimer)
    this.linkGeneration++
    this.stopLink()
    this.setupHint = ''
  }

  private async watch<Type extends Duplicis.Bind.Type>(
    binding: Duplicis.PluginBinding<Type>,
    apply: (value: Duplicis.Bind.Value[Type]) => void,
  ) {
    apply(await binding.get())
    binding.on('changed', apply)
    this.utils.own(() => binding.off('changed', apply))
  }

  private flagChanged(flag: Flag) {
    if (flag === 'shareSightings') this.syncSightings()
    if (flag === 'shareAccounts' || flag === 'shareAccountDetails') this.sendAccounts(true)
    if (flag === 'showCamps') for (const peer of this.peers.values()) this.showCamps(peer)
    if (flag.startsWith('show') && flag !== 'showHp' && flag !== 'showCamps')
      for (const peer of this.peers.values()) this.showOnMap(peer)
    // Sections turned off are sent as null on the next tick, so allies stop showing them.
  }

  // --- The link ---------------------------------------------------------------------------

  private scheduleRestart(delay = restartDelayMs) {
    clearTimeout(this.restartTimer)
    if (!this.running) return
    this.restartTimer = setTimeout(() => void this.restartLink(), delay)
  }

  private async restartLink() {
    const generation = ++this.linkGeneration
    this.stopLink()
    this.setupHint = ''
    if (!this.running || this.disconnected) return
    if (!this.connectEnabled) return void (this.setupHint = 'Connecting is turned off in settings.')
    if (!this.relay || !this.room.trim() || !this.passcode.trim())
      return void (this.setupHint =
        'Enter the relay address, room name and room passcode in Ally Link’s settings.')
    const room = roomKey(this.room)
    if (!room)
      return void (this.setupHint = `Room names are 1–${maxRoomName} characters, without line breaks.`)
    this.status = 'connecting'
    this.statusDetail = ''
    let keys: LinkKeys
    try {
      keys = await deriveKeys(room, this.passcode)
    } catch {
      this.status = 'off'
      return void (this.setupHint = 'Could not prepare encryption for the passcode.')
    }
    if (generation !== this.linkGeneration || !this.running) return
    this.peerId = crypto.randomUUID()
    const url = roomUrl(this.relay, keys.room, this.peerId)
    if (!url) {
      this.status = 'off'
      return void (this.setupHint = 'The relay address must start with https:// or wss://.')
    }
    // This client passes on the kills it knows of, so another alliance's must be forgotten first.
    if (this.lastRoom !== keys.token) this.providers.autoMarker?.forgetAllyKills?.()
    this.lastRoom = keys.token
    this.keys = keys
    this.roomName = this.room.trim()
    this.connection = new RelayConnection(url, keys.token, {
      status: (status, detail) => {
        if (generation !== this.linkGeneration) return
        this.status = status
        this.statusDetail = detail ?? ''
        this.syncSightings()
      },
      open: () => {
        if (generation === this.linkGeneration) this.joined()
      },
      frame: (data) => {
        if (generation === this.linkGeneration) this.receive(keys, data)
      },
      notice: (notice) => {
        if (generation === this.linkGeneration) this.relayNotice(notice)
      },
    })
    this.connection.start()
    this.startTicking()
  }

  private stopLink() {
    clearInterval(this.tickTimer)
    clearTimeout(this.fullStateTimer)
    this.tickTimer = undefined
    this.connection?.stop()
    this.connection = undefined
    this.keys = undefined
    this.status = 'off'
    this.statusDetail = ''
    this.lastSent = {}
    this.lastFull = 0
    this.outbox.reset()
    for (const id of [...this.peers.keys()]) this.dropPeer(id, false)
    this.publishAllies()
    this.syncSightings()
  }

  private startTicking() {
    clearInterval(this.tickTimer)
    this.tickTimer = setInterval(() => this.tick(), this.interval)
  }

  /** Just connected, or reconnected: ask everyone for their state and send ours. */
  private joined() {
    this.lastSent = {}
    this.lastFull = 0
    this.send({ hello: true })
    this.tick()
    this.sendAccounts(true)
    this.sendKillLog()
  }

  private relayNotice(notice: RelayNotice) {
    if (notice.type === 'leave') this.dropPeer(notice.peer)
  }

  // --- Sending ----------------------------------------------------------------------------

  /** The realm this client is on, while the game's realm icon identifies it. */
  private get ownRealm(): Realm | undefined {
    // Clients older than the realm reader leave allies' data undrawn rather than failing.
    return readRealm(this.utils.realm?.getSnapshot())
  }

  private get characterName() {
    const { names, session } = this.utils
    return names.characterName(session.getSnapshot().playerName)
  }

  /** Map computes sightings every frame only while someone listens, so listen only when sent. */
  private syncSightings() {
    const map = this.providers.map
    const wanted = !!map?.observeMapSightings && this.flags.shareSightings && !!this.connection
    if (wanted && !this.stopSightings) {
      this.stopSightings = map!.observeMapSightings!(
        (sightings) => (this.localSightings = sightings),
      )
    } else if (!wanted && this.stopSightings) {
      this.stopSightings()
      this.stopSightings = undefined
      this.localSightings = undefined
    }
  }

  /** What to share now. Sections not shared are null, so allies stop showing old ones. */
  private currentState(): StateSections {
    const tag = this.utils.names.findPlayerText()
    const realm = this.ownRealm
    const snapshot = this.mapSnapshot
    const area = snapshot?.area?.name
    const position = snapshot?.status === 'located' ? snapshot.position : undefined
    const view: ViewSection | null =
      this.flags.sharePosition && snapshot && area
        ? {
            area,
            ...(realm ? { realm } : {}),
            layout: snapshot.layout,
            ...(position ? { position: { x: round(position.x), y: round(position.y) } } : {}),
            ...(tag ? { id: tag.id } : {}),
            ...(tag?.color ? { color: tag.color } : {}),
          }
        : null
    const seen = this.localSightings
    const sightings: SightingsSection | null =
      this.flags.shareSightings && seen
        ? {
            area: seen.area,
            ...(realm ? { realm } : {}),
            list: seen.sightings.slice(0, 200).map(({ id, kind, name, color, point, edge }) => ({
              ...(id !== undefined ? { id } : {}),
              kind,
              name,
              color,
              x: round(point.x),
              y: round(point.y),
              ...(edge ? { edge } : {}),
            })),
          }
        : null
    const hp: HpSection | null =
      this.flags.shareHp && this.localHp && this.localHp.max > 0
        ? { current: this.localHp.current, max: this.localHp.max, ...(tag ? { id: tag.id } : {}) }
        : null
    const camps = this.flags.shareCamps ? (this.localCamps ?? null) : null
    return { view, sightings, hp, camps }
  }

  /** Send what changed since the last tick, or everything when the heartbeat is due. */
  private tick() {
    if (!this.connection?.connected) return
    const state = this.currentState()
    const now = Date.now()
    const full = now - this.lastFull >= heartbeatMs
    const message: Partial<StateSections> = {}
    for (const key of ['view', 'sightings', 'hp', 'camps'] as const)
      if (full || !sameSection(state[key], this.lastSent[key]))
        (message as Record<string, unknown>)[key] = state[key]
    if (!Object.keys(message).length) return
    if (full) this.lastFull = now
    this.lastSent = { ...this.lastSent, ...message }
    this.send(message)
  }

  /** An ally joined: send them everything, after a moment so everyone does not answer at once. */
  private sendFullStateSoon() {
    if (this.fullStateTimer) return
    this.fullStateTimer = setTimeout(
      () => {
        this.fullStateTimer = undefined
        this.lastFull = 0
        this.tick()
        this.sendAccounts(true)
        this.sendKillLog()
      },
      200 + Math.random() * 800,
    )
  }

  private sendAccounts(all: boolean) {
    if (!this.connection?.connected || !this.flags.shareAccounts || !this.localAccounts) return
    const details = this.flags.shareAccountDetails
    const accounts = all
      ? this.outbox.all(this.localAccounts, details)
      : this.outbox.changed(this.localAccounts, details)
    for (const part of chunks(accounts)) this.send({ accounts: part })
  }

  /** Send the recent kills Auto Marker lists, for allies who were not connected to hear of them. */
  private sendKillLog() {
    if (!this.connection?.connected || !this.flags.shareKills) return
    const now = Date.now()
    const killLog = (this.providers.autoMarker?.getRecentKills?.() ?? [])
      .slice(0, limits.killLog)
      .map((kill) => ({ ...kill, ago: Math.max(0, now - kill.at) }))
    if (killLog.length) this.send({ killLog })
  }

  /** Send a message typed in the alliance tab. Returns why it was not sent. */
  private sendChat(text: string): string | undefined {
    const message = text.trim()
    if (!message) return 'Type a message first.'
    if (message.length > limits.chat) return `Messages are at most ${limits.chat} characters.`
    if (!this.connection?.connected)
      return this.setupHint || 'Not connected to your alliance. Check Ally Link’s sidebar.'
    this.send({ chat: [{ text: message }] })
    this.chat?.receive({ author: this.characterName || 'You', message, own: true })
  }

  /** Seal and send a message, in order. Nothing is queued while disconnected. */
  private send(sections: Sendable, name = this.characterName) {
    const connection = this.connection
    const keys = this.keys
    if (!connection?.connected || !keys) return
    const message: Message = {
      v: protocolVersion,
      from: this.peerId,
      seq: ++this.seq,
      name: name || undefined,
      ...sections,
    }
    this.outgoing = this.outgoing
      .then(async () => {
        const frame = await seal(keys.key, message)
        if (frame.byteLength <= maxFrameBytes) connection.send(frame)
        else console.warn('Ally Link message too large to send', frame.byteLength)
      })
      .catch((error) => console.error('Ally Link could not send', error))
  }

  // --- Receiving --------------------------------------------------------------------------

  /** Decrypt and apply frames one at a time, in the order they arrived. */
  private receive(keys: LinkKeys, frame: ArrayBuffer) {
    this.incoming = this.incoming
      .then(async () => {
        const message = parseMessage(await open(keys.key, frame))
        if (message && this.running && this.keys === keys) this.apply(message)
      })
      .catch((error) => console.error('Ally Link could not read a message', error))
  }

  private apply(message: Message) {
    if (message.from === this.peerId) return
    const now = Date.now()
    let peer = this.peers.get(message.from)
    if (peer && message.seq <= peer.seq) return
    if (!peer) {
      peer = { id: message.from, name: '', seq: -1, seen: now }
      this.peers.set(peer.id, peer)
    }
    peer.seq = message.seq
    peer.seen = now
    const renamed = !!message.name && message.name !== peer.name
    if (message.name) peer.name = message.name
    if (message.view !== undefined) peer.view = message.view ?? undefined
    if (message.sightings !== undefined) peer.sightings = message.sightings ?? undefined
    if (message.hp !== undefined) peer.hp = message.hp ?? undefined
    if (message.camps !== undefined) peer.camps = message.camps ?? undefined
    if (message.camps !== undefined || renamed) this.showCamps(peer)
    const name = peer.name || 'Ally'
    const map = this.providers.map
    if (message.view !== undefined || message.sightings !== undefined || message.name)
      this.showOnMap(peer)
    // Data without a realm cannot be told apart from another realm's, so it is not drawn, except
    // in areas every realm shares.
    if (this.flags.showPings)
      for (const ping of message.pings ?? [])
        if (this.drawable(ping.area, ping.realm))
          map?.addMapPing?.({
            area: ping.area,
            point: { x: ping.x, y: ping.y },
            name,
            realm: ping.realm,
          })
    if (this.flags.showDetections)
      for (const detect of message.detects ?? [])
        if (this.drawable(detect.area, detect.realm))
          map?.addMapDetection?.({ ...detect, by: name })
    for (const alert of message.alerts ?? []) this.allyAlert(peer, alert)
    if (this.flags.showDeaths) for (const death of message.deaths ?? []) this.allyDied(peer, death)
    for (const ack of message.acks ?? [])
      if (ack.to === this.peerId) this.acknowledged(name, ack.id)
    for (const kill of message.kills ?? []) this.killNoticed(name, kill, now)
    const kills = [
      ...(message.kills ?? []).map((kill) => ({ ...kill, at: diedAt(kill, now), by: [name] })),
      ...(message.killLog ?? []).map((kill) => ({
        ...kill,
        at: now - (kill.ago ?? 0),
        by: kill.by.length ? kill.by : [name],
      })),
    ].map(({ ago: _ago, ...kill }) => kill)
    if (kills.length) this.providers.autoMarker?.addAllyKills?.(kills)
    for (const { text } of message.chat ?? [])
      this.chat?.receive({ author: name, message: text, unread: this.flags.chatIndicator })
    if (message.accounts?.length && this.flags.receiveAccounts)
      void this.providers.champions?.mergeSharedAccounts(message.accounts).catch((error) => {
        console.error('Ally Link could not merge accounts', error)
      })
    if (message.hello) this.sendFullStateSoon()
    this.publishAllies()
  }

  /** Draw an ally and what they see on Map, as this client's settings choose. */
  private showOnMap(peer: Peer) {
    const setMapPeer = this.providers.map?.setMapPeer
    if (!setMapPeer) return
    const area = peer.view?.area ?? peer.sightings?.area
    // Realms are separate servers: an ally is drawn only on the realm they say they are on.
    const realm = peer.view?.realm ?? peer.sightings?.realm
    const position =
      this.flags.showAllies && peer.view?.area === area ? peer.view?.position : undefined
    const sightings =
      this.flags.showSightings &&
      peer.sightings &&
      peer.sightings.area === area &&
      (peer.sightings.realm === realm || this.crossRealm(area))
        ? peer.sightings.list.map(({ id, kind, name, color, x, y, edge }) => ({
            ...(id !== undefined ? { id } : {}),
            kind,
            name,
            color,
            point: { x, y },
            ...(edge ? { edge } : {}),
          }))
        : undefined
    if (!area || !this.drawable(area, realm) || !peer.name || (!position && !sightings?.length))
      return setMapPeer(peer.id, undefined)
    setMapPeer(peer.id, {
      name: peer.name,
      area,
      ...(realm ? { realm } : {}),
      ...(peer.view?.color ? { nameColor: peer.view.color } : {}),
      ...(peer.view?.id !== undefined ? { id: peer.view.id } : {}),
      ...(position ? { position } : {}),
      ...(sightings ? { sightings } : {}),
    })
  }

  /** Highlight the bosses an ally is camping in Auto Marker's sidebar. */
  private showCamps(peer: Peer) {
    this.providers.autoMarker?.setAllyCamps?.(
      peer.id,
      this.flags.showCamps && peer.camps
        ? { name: peer.name || 'An ally', camps: peer.camps }
        : undefined,
    )
  }

  /** Whether every realm shares one instance of the area, as Map knows them. */
  private crossRealm(area: string | undefined) {
    return !!area && !!this.providers.map?.isCrossRealmArea?.(area)
  }

  /** Map data needs its realm, except in an area every realm shares. */
  private drawable(area: string, realm: Realm | undefined) {
    return !!realm || this.crossRealm(area)
  }

  private dropPeer(id: string, publish = true) {
    if (!this.peers.delete(id)) return
    this.providers.map?.setMapPeer?.(id, undefined)
    this.providers.autoMarker?.setAllyCamps?.(id, undefined)
    if (publish) this.publishAllies()
  }

  private expirePeers() {
    const now = Date.now()
    for (const peer of [...this.peers.values()])
      if (now - peer.seen > staleMs) this.dropPeer(peer.id, false)
    this.publishAllies()
  }

  private publishAllies() {
    const peers = [...this.peers.values()].filter((peer) => peer.name)
    this.allies = peers
      .map((peer): AllySummary => ({
        id: peer.id,
        name: peer.name,
        area: peer.view?.area ?? peer.sightings?.area,
        realm: peer.view?.realm ?? peer.sightings?.realm,
        crossRealm: this.crossRealm(peer.view?.area ?? peer.sightings?.area),
        located: !!peer.view?.position,
        sightings: peer.sightings?.list.length,
        hp: peer.hp && { current: peer.hp.current, max: peer.hp.max },
        seen: peer.seen,
      }))
      .sort((a, b) => a.name.localeCompare(b.name))
    this.allyHp = peers.flatMap((peer) =>
      peer.hp ? [{ ...peer.hp, name: peer.name, at: peer.seen }] : [],
    )
  }

  // --- Showing ----------------------------------------------------------------------------

  private installHpLabels() {
    const utils = this.utils
    // Clients without shared name labels predate this; HP is then shown in the sidebar only.
    if (!utils.nameLabels?.register) return
    utils.nameLabels.register((names) => {
      if (!this.flags.showHp || !this.allyHp.length) return []
      const own = utils.names.plainName(utils.session.getSnapshot().playerName).toLowerCase()
      return hpLabels(
        names,
        this.allyHp,
        {
          above: this.flags.hpAbove,
          shareLine: this.flags.hpShareLine,
          alignment: this.hpAlignment,
          color: this.hpColor,
        },
        utils.names.plainName,
        own,
        Date.now(),
      )
    })
  }

  /**
   * Tell of an ally's kill once, however many allies saw the boss die. A later report that adds
   * the area or which boss it was updates the notice rather than adding another.
   */
  private killNoticed(by: string, kill: KillSection, now: number) {
    const { notice, fresh, improved } = this.notices.note(kill, diedAt(kill, now), by)
    if (notice.own || (!fresh && !improved)) return
    const text = killText(notice.by, notice.kill)
    if (!fresh) {
      this.recentKills = this.recentKills.map((record) =>
        record.id === notice.id ? { ...record, text } : record,
      )
      if (notice.toast && client.sidebar.toastVisible(notice.toast))
        client.sidebar.toastUpdate(notice.toast, { title: text })
      return
    }
    this.recentKills = [{ id: notice.id, text, at: notice.diedAt }, ...this.recentKills].slice(0, 5)
    const mode = this.killNotice
    if (mode === 'Toast' || mode === 'Both')
      notice.toast = client.sidebar.toast({ type: 'info', title: text, duration: 6_000 })
    if (mode === 'In-game notification' || mode === 'Both') {
      this.clearNotification()
      const { dispose } = this.utils.text.display({
        id: GameConstants.TextId.Notification,
        text,
        intent: 'notification',
      })
      const timer = setTimeout(() => this.clearNotification(), 4_000)
      this.notification = { dispose, timer }
    }
  }

  // --- Under attack alerts -----------------------------------------------------------------

  private alertKeyDown(event: KeyboardEvent) {
    const shortcut = this.alertShortcut
    if (!shortcut || !matchesShortcut(event, shortcut)) return
    if (this.utils.helpers.isEditableTarget(event, document.activeElement)) return
    event.preventDefault()
    event.stopPropagation()
    if (!event.repeat) this.toggleAlert()
  }

  /** Alert the alliance, or cancel the alert still running, as from a key pressed by mistake. */
  toggleAlert() {
    if (this.sentAlert?.timer) return this.cancelAlert()
    if (!this.connection?.connected)
      return void client.sidebar.toast({
        type: 'warning',
        title: 'Not connected to your alliance',
        description: 'Your alert was not sent.',
      })
    const id = crypto.randomUUID()
    const area = this.mapSnapshot?.area?.name
    const realm = this.ownRealm
    const alert: AlertSection = { id, ...(area ? { area } : {}), ...(realm ? { realm } : {}) }
    this.send({ alerts: [alert] })
    if (this.sentAlert?.ackToast) client.sidebar.toastDismiss(this.sentAlert.ackToast)
    const duration = this.alertSeconds * 1000
    this.sentAlert = {
      id,
      acks: [],
      timer: setTimeout(() => this.alertEnded(id), duration),
      toast: client.sidebar.toast({
        type: 'warning',
        title: 'Your alliance was alerted',
        description: `${ownAlertText(alert)} Press ${this.alertKeyName} again to cancel.`,
        duration,
      }),
    }
    this.alertActive = true
  }

  private cancelAlert() {
    const sent = this.sentAlert
    if (!sent) return
    clearTimeout(sent.timer)
    this.send({ alerts: [{ id: sent.id, cancel: true }] })
    for (const toast of [sent.toast, sent.ackToast]) if (toast) client.sidebar.toastDismiss(toast)
    this.sentAlert = undefined
    this.alertActive = false
    client.sidebar.toast({ type: 'info', title: 'Your alert was cancelled', duration: 4_000 })
  }

  /** The alert can no longer be cancelled; allies' acknowledgements still arrive. */
  private alertEnded(id: string) {
    if (this.sentAlert?.id !== id) return
    this.sentAlert.timer = undefined
    this.alertActive = false
  }

  /** Tell the alerting client which allies saw their alert, in one notice that grows. */
  private acknowledged(name: string, id: string) {
    const sent = this.sentAlert
    if (sent?.id !== id || sent.acks.includes(name)) return
    sent.acks = [...sent.acks, name]
    if (sent.ackToast) client.sidebar.toastDismiss(sent.ackToast)
    sent.ackToast = client.sidebar.toast({
      type: 'success',
      title: 'Your alert was acknowledged',
      description: `By ${nameList(sent.acks)}.`,
      duration: Math.max(15_000, this.alertSeconds * 1000),
    })
  }

  /** Show an ally's alert, with View and Acknowledge, or take it down when they cancel it. */
  private allyAlert(peer: Peer, alert: AlertSection) {
    const key = `${peer.id}:${alert.id}`
    const name = peer.name || 'An ally'
    const shown = this.allyAlerts.get(key)
    if (alert.cancel) {
      if (!shown) return
      this.dropAllyAlert(key)
      client.sidebar.toast({
        type: 'info',
        title: `${name} cancelled their alert`,
        duration: 5_000,
      })
      return
    }
    if (shown) return
    const acknowledge = {
      label: 'Acknowledge',
      onClick: () => {
        this.send({ acks: [{ id: alert.id, to: peer.id }] })
        this.dropAllyAlert(key)
      },
    }
    const map = this.providers.map
    const area = alert.area
    const view =
      area && map?.previewMapArea
        ? {
            label: 'View',
            // Stays up, so the ally can still be acknowledged after looking.
            dismiss: false,
            onClick: () => map.previewMapArea?.(area, alert.realm),
          }
        : undefined
    const duration = this.alertSeconds * 1000
    const toast = client.sidebar.toast({
      type: 'error',
      title: alertText(name, alert),
      duration,
      // Clients that show one button show Acknowledge.
      action: acknowledge,
      meta: { actions: view ? [view, acknowledge] : [acknowledge] },
    })
    this.allyAlerts.set(key, {
      toast,
      name,
      timer: setTimeout(() => this.allyAlerts.delete(key), duration),
    })
  }

  /** Tell of an ally's death, with View, and mark where it was on Map. */
  private allyDied(peer: Peer, death: DeathSection) {
    const name = peer.name || 'An ally'
    const map = this.providers.map
    // Data without a realm cannot be told apart from another realm's, so it is not drawn.
    if (peer.name && this.drawable(death.area, death.realm))
      map?.addMapDeath?.({
        area: death.area,
        point: { x: death.x, y: death.y },
        name: peer.name,
        realm: death.realm,
      })
    const view = map?.previewMapArea
      ? { label: 'View', onClick: () => map.previewMapArea?.(death.area, death.realm) }
      : undefined
    client.sidebar.toast({
      type: 'error',
      title: deathText(name, death),
      duration: this.alertSeconds * 1000,
      ...(view ? { action: view, meta: { actions: [view] } } : {}),
    })
  }

  private dropAllyAlert(key: string) {
    const shown = this.allyAlerts.get(key)
    if (!shown) return
    clearTimeout(shown.timer)
    client.sidebar.toastDismiss(shown.toast)
    this.allyAlerts.delete(key)
  }

  private clearAlerts() {
    clearTimeout(this.sentAlert?.timer)
    this.sentAlert = undefined
    this.alertActive = false
    for (const key of [...this.allyAlerts.keys()]) this.dropAllyAlert(key)
  }

  private clearNotification() {
    if (!this.notification) return
    clearTimeout(this.notification.timer)
    this.notification.dispose?.()
    this.notification = undefined
  }
}

export const i18n = AllyLinkPlugin.translations({
  en: {
    display_name: 'Ally Link',
    description:
      'Share your map, pings, detect readings, deaths, HP, boss kills and ally list with your alliance.',
  },
  es: {
    display_name: 'Ally Link',
    description:
      'Comparte tu mapa, marcas, lecturas de detección, vida, jefes abatidos y lista de aliados con tu alianza.',
  },
  'pt-BR': {
    display_name: 'Ally Link',
    description:
      'Compartilhe seu mapa, marcações, leituras de detecção, vida, chefes abatidos e lista de aliados com sua aliança.',
  },
})

export default AllyLinkPlugin
