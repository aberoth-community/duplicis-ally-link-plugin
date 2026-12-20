/**
 * End-to-end encryption between allies. The alliance passphrase never leaves the client: it is
 * stretched into an AES-GCM key, which seals every message, and a room ID, which is all the relay
 * sees. Anyone who runs the relay can tell how many allies are connected and when they send, but
 * cannot read or forge what they send.
 */

const salt = new TextEncoder().encode('duplicis-ally-link:v1')
/** PBKDF2 rounds. Slows guessing a weak passphrase from a room ID. */
export const iterations = 310_000
const ivBytes = 12

export interface LinkKeys {
  /** 64 hex digits naming the alliance's room on the relay. */
  readonly room: string
  readonly key: CryptoKey
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** Everyone who enters the same passphrase gets the same room and key. */
export async function deriveKeys(passphrase: string): Promise<LinkKeys> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passphrase.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', hash: 'SHA-256', salt, iterations },
    material,
    512,
  )
  const key = await crypto.subtle.importKey('raw', bits.slice(0, 32), { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
  // Hashing the other half keeps the room ID from revealing anything about the key.
  const room = hex(await crypto.subtle.digest('SHA-256', bits.slice(32)))
  return { room, key }
}

/** Encrypt a message as a 12-byte IV followed by the AES-GCM ciphertext. */
export async function seal(key: CryptoKey, message: unknown): Promise<ArrayBuffer> {
  const iv = crypto.getRandomValues(new Uint8Array(ivBytes))
  const plain = new TextEncoder().encode(JSON.stringify(message))
  const sealed = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain))
  const frame = new Uint8Array(ivBytes + sealed.byteLength)
  frame.set(iv)
  frame.set(sealed, ivBytes)
  return frame.buffer
}

/**
 * Decrypt a frame. Undefined when it was not sealed with this key, was altered on the way, or is
 * not JSON.
 */
export async function open(key: CryptoKey, frame: ArrayBuffer): Promise<unknown> {
  if (frame.byteLength <= ivBytes) return
  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: new Uint8Array(frame, 0, ivBytes) },
      key,
      new Uint8Array(frame, ivBytes),
    )
    return JSON.parse(new TextDecoder().decode(plain))
  } catch {
    return
  }
}
