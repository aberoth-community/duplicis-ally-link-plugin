/**
 * What allies send each other, inside the encrypted frames the relay passes on. Every section is
 * optional and checked on its own: a section that is missing or malformed is ignored without
 * losing the rest, so allies can share any mix of data, and newer clients can add sections.
 */

export const protocolVersion = 1

export type Kind = 'mob' | 'npc' | 'player'
export type Edge = 'NW' | 'N' | 'NE' | 'W' | 'E' | 'SW' | 'S' | 'SE'
export type Direction =
  'north' | 'northeast' | 'east' | 'southeast' | 'south' | 'southwest' | 'west' | 'northwest'

/** Realms are separate servers: allies' map data is drawn only on the realm it came from. */
export type Realm =
  | 'white'
  | 'black'
  | 'green'
  | 'red'
  | 'purple'
  | 'yellow'
  | 'cyan'
  | 'blue'
  | 'arcane knowledge'
  | 'arcane power'
  | 'arcane life'
  | 'arcane creation'

export const realms: readonly Realm[] = [
  'white',
  'black',
  'green',
  'red',
  'purple',
  'yellow',
  'cyan',
  'blue',
  'arcane knowledge',
  'arcane power',
  'arcane life',
  'arcane creation',
]

/** A known realm, or undefined for anything else, including `unknown`. */
export function readRealm(value: unknown): Realm | undefined {
  return realms.includes(value as Realm) ? (value as Realm) : undefined
}

export interface Point {
  readonly x: number
  readonly y: number
}

/** Where the sender is. Without `position`, only the area is known. */
export interface ViewSection {
  readonly area: string
  readonly layout?: 'standard' | 'widescreen'
  readonly position?: Point
  /** The sender's name tag text ID in their own client. */
  readonly id?: number
  /** The colour the sender's name is drawn in. */
  readonly color?: string
  readonly realm?: Realm
}

export interface Sighting {
  readonly id?: number
  readonly kind: Kind
  readonly name: string
  readonly color: string
  readonly x: number
  readonly y: number
  readonly edge?: Edge
}

/** Everyone whose name tag is in the sender's view, placed in `area`. */
export interface SightingsSection {
  readonly area: string
  readonly realm?: Realm
  readonly list: readonly Sighting[]
}

export interface HpSection {
  readonly current: number
  readonly max: number
  /** The sender's name tag text ID in their own client. */
  readonly id?: number
}

export interface PingSection {
  readonly area: string
  readonly realm?: Realm
  readonly x: number
  readonly y: number
}

/** Where the sender's character died, from their dot when "You die." was shown. */
export interface DeathSection {
  readonly area: string
  readonly realm?: Realm
  readonly x: number
  readonly y: number
}

export interface DetectSection {
  readonly area: string
  readonly realm?: Realm
  readonly origin: Point
  readonly name: string
  readonly kind: Kind
  /** With `direction`; both are left out when the creature was very close. */
  readonly yards?: number
  readonly direction?: Direction
}

export interface KillSection {
  readonly boss: string
  readonly realm: string
  readonly areas: readonly string[]
  readonly ordinal?: string
  /** When the boss died, in milliseconds since the epoch, by the sender's clock. */
  readonly at: number
  /**
   * How many milliseconds before sending the boss died. Unlike `at`, it does not depend on the
   * sender's clock agreeing with the receiver's, so allies' reports of one death can be matched.
   */
  readonly ago?: number
  /**
   * The text ID of the boss's name tag, when it was shown. The server gives every client the same
   * ID for a mob's tag, so reports with one ID are one death and reports with two are two.
   */
  readonly tagId?: number
  /** The text ID of the death text drawn over the boss, shared by every client the same way. */
  readonly textId?: number
}

/** A boss the sender is camping, on one realm. */
export interface CampSection {
  readonly boss: string
  readonly realm: Realm
}

/** A recent kill the sender knows of, seen by them or told by allies. */
export interface LoggedKillSection extends KillSection {
  /** The characters who reported it. */
  readonly by: readonly string[]
}

/** The sender is being attacked, or, with `cancel`, takes back an alert sent by mistake. */
export interface AlertSection {
  /** The same for an alert and its cancellation, and for allies' acknowledgements of it. */
  readonly id: string
  readonly area?: string
  readonly realm?: Realm
  readonly cancel?: true
}

/** The sender saw an ally's alert. */
export interface AckSection {
  readonly id: string
  /** The connection ID of the ally who sent the alert. */
  readonly to: string
}

/** A message typed in the chat window's alliance tab. */
export interface ChatSection {
  readonly text: string
}

/**
 * One message. `undefined` sections are unchanged since the sender's last message, `null` ones
 * are no longer shared, and lists are events to act on once.
 */
export interface Message {
  readonly v: typeof protocolVersion
  /** The sender's connection ID, new each time they connect. */
  readonly from: string
  /** Rises with each message from one connection, so replays are dropped. */
  readonly seq: number
  /** The sender's character name. */
  readonly name?: string
  /** The sender just joined and asks everyone for their full state. */
  readonly hello?: true
  readonly view?: ViewSection | null
  readonly sightings?: SightingsSection | null
  readonly hp?: HpSection | null
  /** Every boss the sender is camping. */
  readonly camps?: readonly CampSection[] | null
  /** Recent kills, for allies who missed them. Unlike `kills`, they are not announced. */
  readonly killLog?: readonly LoggedKillSection[]
  readonly pings?: readonly PingSection[]
  readonly detects?: readonly DetectSection[]
  readonly deaths?: readonly DeathSection[]
  readonly kills?: readonly KillSection[]
  readonly chat?: readonly ChatSection[]
  readonly alerts?: readonly AlertSection[]
  readonly acks?: readonly AckSection[]
  /** Account list entries; Champions checks each one before merging. */
  readonly accounts?: readonly unknown[]
}

export const limits = {
  text: 64,
  area: 128,
  sightings: 200,
  events: 20,
  accounts: 500,
  camps: 200,
  killLog: 100,
  reporters: 20,
  chat: 500,
  coordinate: 1e6,
} as const

const kinds: ReadonlySet<string> = new Set<Kind>(['mob', 'npc', 'player'])
const edges: ReadonlySet<string> = new Set<Edge>(['NW', 'N', 'NE', 'W', 'E', 'SW', 'S', 'SE'])
const directions: ReadonlySet<string> = new Set<Direction>([
  'north',
  'northeast',
  'east',
  'southeast',
  'south',
  'southwest',
  'west',
  'northwest',
])
const peerId = /^[A-Za-z0-9_-]{1,64}$/

type Data = Record<string, unknown>

function record(value: unknown): Data | undefined {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Data) : undefined
}

function text(value: unknown, max: number = limits.text): string | undefined {
  if (typeof value !== 'string') return
  const trimmed = value.trim()
  return trimmed && trimmed.length <= max ? trimmed : undefined
}

function coordinate(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && Math.abs(value) < limits.coordinate
    ? value
    : undefined
}

function point(value: unknown): Point | undefined {
  const data = record(value)
  const x = coordinate(data?.x)
  const y = coordinate(data?.y)
  return x === undefined || y === undefined ? undefined : { x, y }
}

function textId(value: unknown): number | undefined {
  return Number.isSafeInteger(value) ? (value as number) : undefined
}

/** Copy only the defined optional fields, so parsed sections compare and serialize cleanly. */
function defined<T extends object>(value: T): T {
  return Object.fromEntries(Object.entries(value).filter(([, item]) => item !== undefined)) as T
}

export function parseView(value: unknown): ViewSection | undefined {
  const data = record(value)
  const area = text(data?.area, limits.area)
  if (!data || !area) return
  const layout: ViewSection['layout'] =
    data.layout === 'standard' || data.layout === 'widescreen' ? data.layout : undefined
  return defined({
    area,
    layout,
    position: point(data.position),
    id: textId(data.id),
    color: text(data.color),
    realm: readRealm(data.realm),
  })
}

export function parseSighting(value: unknown): Sighting | undefined {
  const data = record(value)
  const name = text(data?.name)
  const color = text(data?.color)
  const x = coordinate(data?.x)
  const y = coordinate(data?.y)
  if (!data || !kinds.has(data.kind as string) || !name || !color) return
  if (x === undefined || y === undefined) return
  return defined({
    id: textId(data.id),
    kind: data.kind as Kind,
    name,
    color,
    x,
    y,
    edge: edges.has(data.edge as string) ? (data.edge as Edge) : undefined,
  })
}

export function parseSightings(value: unknown): SightingsSection | undefined {
  const data = record(value)
  const area = text(data?.area, limits.area)
  if (!data || !area || !Array.isArray(data.list)) return
  return defined({
    area,
    realm: readRealm(data.realm),
    list: data.list.slice(0, limits.sightings).flatMap((item) => parseSighting(item) ?? []),
  })
}

export function parseHp(value: unknown): HpSection | undefined {
  const data = record(value)
  const { current, max } = data ?? {}
  if (
    !Number.isSafeInteger(current) ||
    !Number.isSafeInteger(max) ||
    (max as number) <= 0 ||
    (current as number) < 0 ||
    (current as number) > (max as number)
  )
    return
  return defined({ current: current as number, max: max as number, id: textId(data!.id) })
}

export function parsePing(value: unknown): PingSection | undefined {
  const data = record(value)
  const area = text(data?.area, limits.area)
  const x = coordinate(data?.x)
  const y = coordinate(data?.y)
  return area && x !== undefined && y !== undefined
    ? defined({ area, realm: readRealm(data!.realm), x, y })
    : undefined
}

export function parseDeath(value: unknown): DeathSection | undefined {
  const ping = parsePing(value)
  return ping && defined({ area: ping.area, realm: ping.realm, x: ping.x, y: ping.y })
}

export function parseDetect(value: unknown): DetectSection | undefined {
  const data = record(value)
  const area = text(data?.area, limits.area)
  const name = text(data?.name)
  const origin = point(data?.origin)
  if (!data || !area || !name || !origin || !kinds.has(data.kind as string)) return
  const kind = data.kind as Kind
  const realm = readRealm(data.realm)
  if (data.yards === undefined && data.direction === undefined)
    return defined({ area, realm, origin, name, kind })
  const yards = data.yards
  if (
    typeof yards !== 'number' ||
    !Number.isFinite(yards) ||
    yards < 0 ||
    !directions.has(data.direction as string)
  )
    return
  return defined({ area, realm, origin, name, kind, yards, direction: data.direction as Direction })
}

export function parseKill(value: unknown): KillSection | undefined {
  const data = record(value)
  const boss = text(data?.boss)
  const realm = text(data?.realm)
  const at = data?.at
  if (!data || !boss || !realm || typeof at !== 'number' || !Number.isFinite(at)) return
  const areas = Array.isArray(data.areas)
    ? data.areas.slice(0, 4).flatMap((area) => text(area, limits.area) ?? [])
    : []
  const ago =
    typeof data.ago === 'number' && Number.isFinite(data.ago) && data.ago >= 0
      ? data.ago
      : undefined
  return defined({
    boss,
    realm,
    areas,
    ordinal: text(data.ordinal, 8),
    at,
    ago,
    tagId: textId(data.tagId),
    textId: textId(data.textId),
  })
}

export function parseCamps(value: unknown): CampSection[] | undefined {
  if (!Array.isArray(value)) return
  return value.slice(0, limits.camps).flatMap((item) => {
    const data = record(item)
    const boss = text(data?.boss)
    const realm = readRealm(data?.realm)
    return boss && realm ? [{ boss, realm }] : []
  })
}

/** A logged kill needs `ago`: its sender's clock alone cannot place it in time. */
export function parseLoggedKill(value: unknown): LoggedKillSection | undefined {
  const kill = parseKill(value)
  if (kill?.ago === undefined) return
  const by = record(value)?.by
  return {
    ...kill,
    by: Array.isArray(by)
      ? by.slice(0, limits.reporters).flatMap((name) => text(name, 16) ?? [])
      : [],
  }
}

export function parseChat(value: unknown): ChatSection | undefined {
  const message = text(record(value)?.text, limits.chat)
  return message ? { text: message } : undefined
}

export function parseAlert(value: unknown): AlertSection | undefined {
  const data = record(value)
  const id = text(data?.id)
  if (!data || !id || !peerId.test(id)) return
  return defined({
    id,
    area: text(data.area, limits.area),
    realm: readRealm(data.realm),
    cancel: data.cancel === true ? (true as const) : undefined,
  })
}

export function parseAck(value: unknown): AckSection | undefined {
  const data = record(value)
  const id = text(data?.id)
  const to = text(data?.to)
  return id && to && peerId.test(id) && peerId.test(to) ? { id, to } : undefined
}

function section<T>(
  value: unknown,
  parse: (value: unknown) => T | undefined,
): T | null | undefined {
  return value === null ? null : value === undefined ? undefined : parse(value)
}

function events<T>(
  value: unknown,
  parse: (value: unknown) => T | undefined,
  max: number = limits.events,
): T[] | undefined {
  if (!Array.isArray(value)) return
  const parsed = value.slice(0, max).flatMap((item) => parse(item) ?? [])
  return parsed.length ? parsed : undefined
}

/**
 * Check a decrypted message. Returns undefined only when it cannot be attributed to a sender:
 * every other problem drops just the section it is in.
 */
export function parseMessage(value: unknown): Message | undefined {
  const data = record(value)
  if (!data || data.v !== protocolVersion) return
  if (typeof data.from !== 'string' || !peerId.test(data.from)) return
  if (!Number.isSafeInteger(data.seq) || (data.seq as number) < 0) return
  return defined<Message>({
    v: protocolVersion,
    from: data.from,
    seq: data.seq as number,
    name: text(data.name, 16),
    hello: data.hello === true ? (true as const) : undefined,
    view: section(data.view, parseView),
    sightings: section(data.sightings, parseSightings),
    hp: section(data.hp, parseHp),
    camps: section(data.camps, parseCamps),
    killLog: events(data.killLog, parseLoggedKill, limits.killLog),
    pings: events(data.pings, parsePing),
    detects: events(data.detects, parseDetect),
    deaths: events(data.deaths, parseDeath),
    kills: events(data.kills, parseKill),
    chat: events(data.chat, parseChat),
    alerts: events(data.alerts, parseAlert),
    acks: events(data.acks, parseAck),
    accounts: Array.isArray(data.accounts) ? data.accounts.slice(0, limits.accounts) : undefined,
  })
}

/** Whether two sections would be sent the same. */
export function sameSection(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b)
}
