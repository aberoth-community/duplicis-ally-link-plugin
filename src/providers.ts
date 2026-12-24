/**
 * The plugins Ally Link shares data from and shows data in. Each is optional and found at run time,
 * so Ally Link works with any of them missing, and none of them needs Ally Link. The shapes below
 * are the parts of their public exports Ally Link uses; older versions lacking a function simply
 * leave that data out.
 */
import type { Direction, Edge, Kind, Point, Realm } from './protocol'
import type { SharedAccount } from './accounts'

type Unsubscribe = () => void

export interface MapSnapshotLike {
  readonly layout: 'standard' | 'widescreen'
  readonly status: string
  readonly area?: { readonly name: string }
  readonly position?: Point
}

export interface MapSightingLike {
  readonly id?: number
  readonly kind: Kind
  readonly name: string
  readonly color: string
  readonly point: Point
  readonly edge?: Edge
}

export interface MapPeerViewLike {
  readonly name: string
  readonly nameColor?: string
  readonly id?: number
  readonly area: string
  readonly position?: Point
  readonly sightings?: readonly MapSightingLike[]
  readonly realm?: Realm
}

export interface MapProvider {
  subscribeToMap(listener: (snapshot: MapSnapshotLike | undefined) => void): Unsubscribe
  observeMapSightings?(
    listener: (
      sightings: { area: string; sightings: readonly MapSightingLike[] } | undefined,
    ) => void,
  ): Unsubscribe
  observeMapPings?(
    listener: (ping: { area: string; point: Point; realm?: Realm }) => void,
  ): Unsubscribe
  observeMapDetections?(
    listener: (detection: {
      area: string
      origin: Point
      name: string
      kind: Kind
      yards?: number
      direction?: Direction
      realm?: Realm
    }) => void,
  ): Unsubscribe
  /** Older versions of Map lack it. */
  observeMapDeaths?(
    listener: (death: { area: string; point: Point; name: string; realm?: Realm }) => void,
  ): Unsubscribe
  addMapPing?(ping: { area: string; point: Point; name: string; realm?: Realm }): boolean
  /** Older versions of Map lack it. */
  addMapDeath?(death: { area: string; point: Point; name: string; realm?: Realm }): boolean
  addMapDetection?(detection: {
    area: string
    origin: Point
    name: string
    kind: Kind
    yards?: number
    direction?: Direction
    by?: string
    realm?: Realm
  }): boolean
  setMapPeer?(key: string, view: MapPeerViewLike | undefined): void
  /** Whether every realm shares one instance of an area. Older versions of Map lack it. */
  isCrossRealmArea?(area: string): boolean
  /** Open Map's sidebar on an area, on a realm. Older versions of Map lack it. */
  previewMapArea?(area: string, realm?: Realm): boolean
}

export interface HpProvider {
  subscribeToHP(listener: (hp: { current: number; max: number } | undefined) => void): Unsubscribe
}

export interface ChampionsProvider {
  subscribeToAccounts(
    listener: (accounts: readonly SharedAccount[] | undefined) => void,
  ): Unsubscribe
  mergeSharedAccounts(accounts: readonly unknown[]): Promise<number>
}

/** A boss an ally is camping, on one realm. */
export interface CampLike {
  boss: string
  realm: Realm
}

/** A kill in Auto Marker's list, with the characters who reported it. */
export interface SharedKillLike {
  boss: string
  realm: string
  areas: readonly string[]
  ordinal?: string
  /** When the boss died, by this client's clock. */
  at: number
  tagId?: number
  textId?: number
  by: readonly string[]
}

export interface AutoMarkerProvider {
  /** Older versions of Auto Marker lack camps and the kill list. */
  subscribeToCamps?(listener: (camps: readonly CampLike[]) => void): Unsubscribe
  setAllyCamps?(id: string, ally: { name: string; camps: readonly CampLike[] } | undefined): void
  addAllyKills?(kills: readonly SharedKillLike[]): void
  getRecentKills?(): readonly SharedKillLike[]
  forgetAllyKills?(): void
  observeMarkedKills(
    listener: (kill: {
      boss: string
      realm: string
      areas: readonly string[]
      ordinal?: string
      at: number
      tagId?: number
      textId?: number
    }) => void,
  ): Unsubscribe
}

export interface ChatChannelLike {
  receive(message: { author?: string; message: string; own?: boolean; unread?: boolean }): void
  close(): void
}

export interface ChatWindowProvider {
  openChatChannel(options: {
    id: string
    label: string
    placeholder?: string
    empty?: string
    maxLength?: number
    /** Undefined when sent, or why it was not. */
    send(text: string): string | undefined
  }): ChatChannelLike
}

export interface Providers {
  map?: MapProvider
  hp?: HpProvider
  champions?: ChampionsProvider
  autoMarker?: AutoMarkerProvider
  chatWindow?: ChatWindowProvider
}

/** Import a plugin's module by name. Undefined when it is not installed or lacks `required`. */
async function load<T>(name: string, required: readonly string[]): Promise<T | undefined> {
  try {
    // A variable keeps the bundler from resolving it: the client's import map does, at run time.
    const module = (await import(/* @vite-ignore */ name)) as Record<string, unknown>
    return required.every((key) => typeof module[key] === 'function') ? (module as T) : undefined
  } catch {
    return
  }
}

export async function loadProviders(): Promise<Providers> {
  const [map, hp, champions, autoMarker, chatWindow] = await Promise.all([
    load<MapProvider>('@duplicis/plugin-map', ['subscribeToMap']),
    load<HpProvider>('@duplicis/plugin-numeric-hp', ['subscribeToHP']),
    load<ChampionsProvider>('@duplicis/plugin-champions', [
      'subscribeToAccounts',
      'mergeSharedAccounts',
    ]),
    load<AutoMarkerProvider>('@duplicis/plugin-auto-marker', ['observeMarkedKills']),
    load<ChatWindowProvider>('@duplicis/plugin-chat-window', ['openChatChannel']),
  ])
  return { map, hp, champions, autoMarker, chatWindow }
}
