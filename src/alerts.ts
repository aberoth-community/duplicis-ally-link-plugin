import type { AlertSection } from './protocol'

type Where = Pick<AlertSection, 'area' | 'realm'>

/** " in Wolf Cave on the white realm", leaving out what is unknown. */
function where({ area, realm }: Where): string {
  return `${area ? ` in ${area}` : ''}${realm ? ` on the ${realm} realm` : ''}`
}

/** "Tester is being attacked in Wolf Cave on the white realm." */
export function alertText(name: string, alert: Where): string {
  return `${name || 'An ally'} is being attacked${where(alert)}.`
}

/** "Tester died in Wolf Cave on the white realm." */
export function deathText(name: string, death: Where): string {
  return `${name || 'An ally'} died${where(death)}.`
}

/** What the alerting client is told it sent. */
export function ownAlertText(alert: Where): string {
  return `You are being attacked${where(alert)}.`
}

/** Names in a sentence: "Ann", "Ann and Bob", "Ann, Bob and Cy". */
export function nameList(names: readonly string[]): string {
  return names.length < 2
    ? (names[0] ?? '')
    : `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`
}
