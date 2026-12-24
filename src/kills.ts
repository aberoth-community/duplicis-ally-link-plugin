import type { KillSection } from './protocol'

/**
 * Allies who watch the same boss die see it within moments of each other, but may mark it much
 * later: Auto Marker waits up to a minute for an answer about which boss or where. Kills are
 * matched by when the boss died, so deaths this close together are taken to be one.
 */
export const sameKillMs = 30_000
/** How long a kill is remembered, so late reports of it are still matched. */
export const rememberKillMs = 5 * 60_000
/** The longest a sender may say a boss died before: older reports are taken as sent now. */
export const maxKillAgeMs = 10 * 60_000

/** One boss death, as several allies may report it. */
export interface KillNotice {
  /** Stable for the kill, however many reports of it arrive. */
  readonly id: number
  /** The kill with every detail any report added: the area and which of several. */
  kill: KillSection
  /** When the boss died, by this client's clock. */
  readonly diedAt: number
  /** Who reported it first. */
  readonly by: string
  /** Whether this client marked it itself, so no notice is shown. */
  own: boolean
  /** The toast showing it, to update when a later report adds detail. */
  toast?: string
}

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

/**
 * Whether two reports can be the same death: the same boss in the same realm, dying within
 * {@link sameKillMs}. The server gives every client the same text IDs, so when both reports carry
 * the boss's tag ID, or else the death text's ID, those decide: one ID is one death, even if
 * the allies' maps placed it in different areas, and two IDs are two bosses dying together.
 * Without IDs, as from clients that predate them, a report without the area or without which of
 * several boss it was matches one with them, and two different areas or ordinals do not.
 */
export function sameKill(
  a: KillSection,
  aDiedAt: number,
  b: KillSection,
  bDiedAt: number,
): boolean {
  if (!same(a.boss, b.boss) || Math.abs(aDiedAt - bDiedAt) > sameKillMs) return false
  if (a.realm !== 'unknown' && b.realm !== 'unknown' && !same(a.realm, b.realm)) return false
  if (a.tagId !== undefined && b.tagId !== undefined) return a.tagId === b.tagId
  if (a.textId !== undefined && b.textId !== undefined) return a.textId === b.textId
  if (
    a.areas.length &&
    b.areas.length &&
    !a.areas.some((area) => b.areas.some((other) => same(area, other)))
  )
    return false
  return !a.ordinal || !b.ordinal || same(a.ordinal, b.ordinal)
}

/** A kill with the details of another report of it filled in. */
function merge(kill: KillSection, other: KillSection): KillSection {
  return {
    ...kill,
    realm: kill.realm === 'unknown' ? other.realm : kill.realm,
    areas: kill.areas.length ? kill.areas : other.areas,
    ...(kill.ordinal || other.ordinal ? { ordinal: kill.ordinal ?? other.ordinal } : {}),
    ...((kill.tagId ?? other.tagId) !== undefined ? { tagId: kill.tagId ?? other.tagId } : {}),
    ...((kill.textId ?? other.textId) !== undefined ? { textId: kill.textId ?? other.textId } : {}),
  }
}

/** When a reported kill's boss died, by this client's clock. */
export function diedAt(kill: KillSection, receivedAt: number): number {
  const ago = kill.ago
  return typeof ago === 'number' && ago >= 0 && ago <= maxKillAgeMs ? receivedAt - ago : receivedAt
}

/** Gathers every report of one boss death into a single notice. */
export class KillNotices {
  private notices: KillNotice[] = []
  private nextId = 0

  /**
   * Record a report. `fresh` is true for the first report of a death, when a notice should be
   * shown; `improved` is true when a later report adds a detail the notice lacked.
   */
  note(
    kill: KillSection,
    died: number,
    by: string,
    own = false,
  ): { notice: KillNotice; fresh: boolean; improved: boolean } {
    this.notices = this.notices.filter((notice) => Math.abs(died - notice.diedAt) <= rememberKillMs)
    const notice = this.notices.find((earlier) =>
      sameKill(earlier.kill, earlier.diedAt, kill, died),
    )
    if (!notice) {
      const created: KillNotice = { id: ++this.nextId, kill, diedAt: died, by, own }
      this.notices.push(created)
      return { notice: created, fresh: true, improved: false }
    }
    const merged = merge(notice.kill, kill)
    const improved = JSON.stringify(merged) !== JSON.stringify(notice.kill)
    notice.kill = merged
    if (own) notice.own = true
    return { notice, fresh: false, improved }
  }
}

function realmPhrase(realm: string): string {
  return realm === 'unknown' ? 'an unknown realm' : `the ${realm} realm`
}

/** "Tester marked Second Shaman killed in the white realm.", with the area when one was sent. */
export function killText(by: string, kill: KillSection): string {
  const boss = kill.ordinal ? `${kill.ordinal} ${kill.boss}` : kill.boss
  const where = kill.areas.length ? ` in ${kill.areas.join(' or ')},` : ' in'
  return `${by || 'An ally'} marked ${boss} killed${where} ${realmPhrase(kill.realm)}.`
}
