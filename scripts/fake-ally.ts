/**
 * A pretend ally for testing Ally Link with a single client. It joins the alliance room, prints
 * what your client shares, and shares back: it stands next to you in your area, sees a mob and
 * echoes your own sightings without their screen-edge flag, and reports HP. Type a command and
 * press Enter to send an event, or `c` and a message to send it to the alliance chat. It stands on
 * your realm, so your client draws it; `x` alerts that it is under attack, or cancels the alert, and
 * `y` acknowledges your latest alert. `m` marks Skaldor camped, or no longer, and `l` sends an hour
 * old kill, as to someone who just joined.
 *
 *   pnpm fake-ally -- --relay http://127.0.0.1:8787 --room "Our alliance" --passcode "our room passcode" --name Bob
 *
 * Options: --relay, --room (the room's name), --passcode, --name (the ally's character name; use a name tag on your
 * screen to see HP labels), --quiet (do not print what your client sends).
 */
import { createInterface } from 'node:readline'
import { RelayConnection, roomUrl } from '../src/connection.ts'
import { deriveKeys, open, roomKey, seal } from '../src/crypto.ts'
import { parseMessage, type Message, type Sighting, type ViewSection } from '../src/protocol.ts'

function option(name: string, fallback?: string): string {
  const index = process.argv.indexOf(`--${name}`)
  const value = index >= 0 ? process.argv[index + 1] : undefined
  if (value) return value
  if (fallback !== undefined) return fallback
  console.error(`Missing --${name}`)
  process.exit(1)
}

const relay = option('relay', 'http://127.0.0.1:8787')
const room = roomKey(option('room')) ?? ''
const passcode = option('passcode')
const name = option('name', 'Fakeally')
const quiet = process.argv.includes('--quiet')

const keys = await deriveKeys(room, passcode)
const peer = `fake-${Math.random().toString(36).slice(2, 10)}`
let seq = 0
/** What the real client last shared. */
let yourView: ViewSection | undefined
let yourSightings: readonly Sighting[] = []
let hp = 40
/** This fake ally's alert, while it can be cancelled. */
let alertId: string | undefined
/** Whether this fake ally is camping Skaldor. */
let camping = false
/** The latest alert your client sent, and who sent it. */
let yourAlert: { id: string; from: string } | undefined

const connection = new RelayConnection(roomUrl(relay, keys.room, peer)!, keys.token, {
  status: (status, detail) => console.log(`[link] ${status}${detail ? `: ${detail}` : ''}`),
  open: () => {
    void send({ hello: true })
    tick(true)
  },
  frame: async (data) => {
    const message = parseMessage(await open(keys.key, data))
    if (!message) return console.log('[in] a frame this passcode cannot read')
    if (message.view !== undefined) yourView = message.view ?? undefined
    if (message.sightings !== undefined) yourSightings = message.sightings?.list ?? []
    if (message.hello) tick(true)
    for (const alert of message.alerts ?? [])
      yourAlert = alert.cancel ? undefined : { id: alert.id, from: message.from }
    for (const ack of message.acks ?? [])
      if (ack.to === peer) console.log(`[ack] ${message.name ?? message.from} acknowledged`)
    if (!quiet) {
      const { v, from, seq, ...sections } = message
      console.log(`[in] ${message.name ?? from} #${seq}`, JSON.stringify(sections))
    }
  },
  notice: (notice) => console.log('[relay]', JSON.stringify(notice)),
})

async function send(sections: Omit<Message, 'v' | 'from' | 'seq' | 'name'>) {
  const message: Message = { v: 1, from: peer, seq: ++seq, name, ...sections }
  connection.send(await seal(keys.key, message))
}

/** Stand 24 pixels to your right, see a mob beside us, and echo your sightings unclipped. */
function tick(full = false) {
  const area = yourView?.area
  const at = yourView?.position
  if (!area || !at) {
    if (full) void send({ view: null, sightings: null, hp: { current: hp, max: 40 } })
    return
  }
  const position = { x: at.x + 24, y: at.y }
  const realm = yourView?.realm
  const mob: Sighting = {
    id: 999_999,
    kind: 'mob',
    name: 'Fake Wolf',
    color: '#ff8080',
    x: position.x + 40,
    y: position.y + 10,
  }
  const echoed = yourSightings.map(({ edge: _edge, ...sighting }) => sighting)
  void send({
    view: { area, realm, layout: yourView?.layout, position },
    sightings: { area, realm, list: [mob, ...echoed] },
    hp: { current: hp, max: 40 },
  })
}

const timer = setInterval(() => tick(), 1_000)
connection.start()

console.log(
  `Joined as ${name}. Commands: p ping, d detect, k kill, l old kill, m camp, a ally list, c <message> chat, x alert, y acknowledge, h hurt, q quit`,
)
const input = createInterface({ input: process.stdin })
input.on('line', (line) => {
  const area = yourView?.area
  const at = yourView?.position ?? { x: 0, y: 0 }
  const realm = yourView?.realm
  const chat = /^c\s+(.+)$/.exec(line.trim())?.[1]
  if (chat) return void send({ chat: [{ text: chat }] })
  switch (line.trim()) {
    case 'p':
      if (!area) return console.log('Your client has not shared an area yet.')
      return void send({ pings: [{ area, realm, x: at.x + 30, y: at.y + 30 }] })
    case 'd':
      if (!area) return console.log('Your client has not shared an area yet.')
      return void send({
        detects: [
          {
            area,
            realm,
            origin: { x: at.x - 200, y: at.y },
            name: 'Deer',
            kind: 'mob',
            yards: 20,
            direction: 'east',
          },
        ],
      })
    case 'k':
      return void send({
        kills: [{ boss: 'Shaman', realm: 'white', areas: area ? [area] : [], at: Date.now() }],
      })
    case 'l':
      return void send({
        killLog: [
          {
            boss: 'Lich',
            realm: realm ?? 'white',
            areas: [],
            at: Date.now() - 3_600_000,
            ago: 3_600_000,
            tagId: 4321,
            by: [name, 'Someone'],
          },
        ],
      })
    case 'm':
      camping = !camping
      void send({ camps: camping ? [{ boss: 'Skaldor', realm: realm ?? 'white' }] : [] })
      return console.log(camping ? 'Camping Skaldor.' : 'No longer camping.')
    case 'a':
      return void send({
        accounts: [
          {
            name: 'Testenemy',
            relation: 'enemy',
            school: null,
            mains: [],
            updated: { relation: Date.now(), school: 0, mains: 0 },
          },
        ],
      })
    case 'x':
      if (alertId) {
        void send({ alerts: [{ id: alertId, cancel: true }] })
        alertId = undefined
        return console.log('Alert cancelled.')
      }
      alertId = `alert-${Math.random().toString(36).slice(2, 10)}`
      void send({
        alerts: [{ id: alertId, ...(area ? { area } : {}), ...(realm ? { realm } : {}) }],
      })
      return console.log('Alert sent. Press x again to cancel it.')
    case 'y':
      if (!yourAlert) return console.log('Your client has not sent an alert.')
      void send({ acks: [{ id: yourAlert.id, to: yourAlert.from }] })
      return console.log('Acknowledged your alert.')
    case 'h':
      hp = hp > 5 ? hp - 5 : 40
      return console.log(`HP now ${hp}/40`)
    case 'q':
      clearInterval(timer)
      connection.stop()
      input.close()
      return process.exit(0)
    default:
      console.log(
        'Commands: p ping, d detect, k kill, l old kill, m camp, a ally list, c <message> chat, x alert, y acknowledge, h hurt, q quit',
      )
  }
})
