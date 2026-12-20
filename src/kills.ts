import type { KillSection } from './protocol'

/** Several allies may mark the same kill; one notice is enough. */
export const killRepeatMs = 60_000

/** Lets through the first notice of each kill, by boss, realm and area. */
export class KillNotices {
  private readonly seen = new Map<string, number>()

  /** Whether this kill is new, marking it seen. */
  fresh(kill: KillSection, now: number): boolean {
    for (const [key, at] of this.seen) if (now - at > killRepeatMs) this.seen.delete(key)
    const key = [kill.boss, kill.realm, ...kill.areas, kill.ordinal ?? ''].join('|').toLowerCase()
    if (this.seen.has(key)) return false
    this.seen.set(key, now)
    return true
  }

  /** Remember a kill this client marked itself, so allies' copies of it stay quiet. */
  own(kill: KillSection, now: number) {
    this.fresh(kill, now)
  }
}

function realmPhrase(realm: string): string {
  return realm === 'unknown' ? 'an unknown realm' : `the ${realm} realm`
}

/** "Tester marked Shaman (2nd) killed in Wolf Cave, the white realm." */
export function killText(by: string, kill: KillSection): string {
  const boss = kill.ordinal ? `${kill.boss} (${kill.ordinal})` : kill.boss
  const where = kill.areas.length ? ` in ${kill.areas.join(' or ')},` : ' in'
  return `${by || 'An ally'} marked ${boss} killed${where} ${realmPhrase(kill.realm)}.`
}
