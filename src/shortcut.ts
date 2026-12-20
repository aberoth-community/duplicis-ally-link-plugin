/** Hotkeys as the settings record them, such as `F8` or `Control+M`; the same reading as Map's. */

const modifierNames = ['Control', 'Shift', 'Alt', 'Meta'] as const
type Modifier = (typeof modifierNames)[number]
export type Shortcut = { key: string; modifiers: ReadonlySet<Modifier> }

export function parseShortcut(value: unknown): Shortcut | undefined {
  if (typeof value !== 'string' || !value) return
  const parts = value.endsWith('+')
    ? [...value.slice(0, -1).split('+').filter(Boolean), '+']
    : value.split('+')
  const key = parts.pop()
  if (!key || key === 'Escape') return
  const modifiers = new Set<Modifier>()
  for (const part of parts) {
    const name = modifierNames.find((modifier) => modifier.toLowerCase() === part.toLowerCase())
    if (!name) return
    modifiers.add(name)
  }
  return { key: key.toLowerCase(), modifiers }
}

/** The names a key press can be recorded as: its character, and its physical letter or digit. */
function keyNames(event: KeyboardEvent) {
  const names = [event.key === 'Space' ? ' ' : event.key.toLowerCase()]
  const physical = /^(?:Key|Digit)(.)$/.exec(event.code)?.[1]
  if (physical) names.push(physical.toLowerCase())
  return names
}

/** Whether a key press is the shortcut: its key, with exactly its modifiers held. */
export function matchesShortcut(event: KeyboardEvent, shortcut: Shortcut) {
  const key = shortcut.key === 'space' ? ' ' : shortcut.key
  if (!keyNames(event).includes(key)) return false
  const held: Record<Modifier, boolean> = {
    Control: event.ctrlKey,
    Shift: event.shiftKey,
    Alt: event.altKey,
    Meta: event.metaKey,
  }
  // A lone modifier key is itself held while it is pressed.
  return modifierNames.every(
    (name) => name.toLowerCase() === key || held[name] === shortcut.modifiers.has(name),
  )
}
