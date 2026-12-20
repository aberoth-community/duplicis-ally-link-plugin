/** Champions account list entries, as Ally Link reads and sends them. */
export interface SharedAccount {
  readonly name: string
  readonly school: string | null
  readonly relation: string | null
  readonly mains: readonly string[]
  readonly updated: Readonly<{ school: number; mains: number; relation: number }>
}

/** How many accounts go in one message. */
export const accountsPerMessage = 250

/**
 * The part of an account to send: whether it is an ally or enemy, and its school and main
 * accounts only when `details` is on. Fields left out are sent as never set, so they never
 * replace an ally's own values. Undefined when nothing in it was ever set.
 */
export function outgoingAccount(
  account: SharedAccount,
  details: boolean,
): SharedAccount | undefined {
  const updated = {
    school: details ? account.updated.school : 0,
    mains: details ? account.updated.mains : 0,
    relation: account.updated.relation,
  }
  if (!updated.school && !updated.mains && !updated.relation) return
  return {
    name: account.name,
    school: details ? account.school : null,
    relation: account.relation,
    mains: details ? [...account.mains] : [],
    updated,
  }
}

/**
 * Remembers what was last sent of each account, so only accounts edited since are sent again.
 * An ally's account merged into the list comes back once as a change and is passed on; allies who
 * already have it merge it without change, so the exchange settles.
 */
export class AccountOutbox {
  private readonly sent = new Map<string, string>()

  /** Accounts that differ from what was last sent, now marked as sent. */
  changed(accounts: readonly SharedAccount[], details: boolean): SharedAccount[] {
    const result: SharedAccount[] = []
    for (const account of accounts) {
      const outgoing = outgoingAccount(account, details)
      if (!outgoing) continue
      const key = account.name.toLowerCase()
      const signature = JSON.stringify(outgoing)
      if (this.sent.get(key) === signature) continue
      this.sent.set(key, signature)
      result.push(outgoing)
    }
    return result
  }

  /** Every account with something set, as for an ally who just joined. */
  all(accounts: readonly SharedAccount[], details: boolean): SharedAccount[] {
    this.sent.clear()
    return this.changed(accounts, details)
  }

  reset() {
    this.sent.clear()
  }
}

/** Split a list into message-sized parts. */
export function chunks<T>(items: readonly T[], size = accountsPerMessage): T[][] {
  const result: T[][] = []
  for (let index = 0; index < items.length; index += size)
    result.push(items.slice(index, index + size))
  return result
}
