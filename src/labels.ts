import type { HpSection } from './protocol'

/** An ally's last reported health. */
export interface AllyHp extends HpSection {
  /** The ally's character name. */
  readonly name: string
  /** When it arrived, in milliseconds since the epoch. */
  readonly at: number
}

export interface HpLabelOptions {
  readonly above: boolean
  readonly shareLine: boolean
  readonly alignment: 'default' | 'left' | 'right'
  readonly color: string
}

/** Health older than this is not shown: the ally stopped sending it or left. */
export const hpStaleMs = 15_000

interface NameTag {
  readonly id: number
  readonly text?: string | null
}

export interface HpLabel {
  readonly key: string
  readonly targetId: number
  readonly name: string
  readonly text: string
  readonly position: 'above' | 'right'
  readonly shareLine: boolean
  readonly alignment: 'default' | 'left' | 'right'
  readonly color: string
}

/**
 * Labels showing allies' health by their names. An ally is matched to the name tag with the text
 * ID they sent, which the server gives every client alike, when it carries their name, and
 * otherwise by name alone, as when they sent no ID.
 */
export function hpLabels(
  tags: readonly NameTag[],
  allies: readonly AllyHp[],
  options: HpLabelOptions,
  plain: (name: string) => string,
  own: string,
  now: number,
): HpLabel[] {
  const byName = new Map<string, AllyHp>()
  for (const ally of allies) {
    if (now - ally.at > hpStaleMs) continue
    const key = plain(ally.name).toLowerCase()
    if (key && key !== own) byName.set(key, ally)
  }
  if (!byName.size) return []
  const labels: HpLabel[] = []
  for (const tag of tags) {
    if (!tag.text) continue
    const key = plain(tag.text).toLowerCase()
    const ally = byName.get(key)
    if (!ally) continue
    // Prefer the tag with the ally's own ID when their name appears more than once.
    if (
      ally.id !== undefined &&
      ally.id !== tag.id &&
      tags.some(
        (other) => other.id === ally.id && !!other.text && plain(other.text).toLowerCase() === key,
      )
    )
      continue
    labels.push({
      key: `hp:${tag.id}`,
      targetId: tag.id,
      name: tag.text,
      text: `${ally.current}/${ally.max}`,
      position: options.above ? 'above' : 'right',
      shareLine: options.shareLine,
      alignment: options.alignment,
      color: options.color,
    })
  }
  return labels
}
