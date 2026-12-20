/**
 * Encryption and admission for a room. The room's passcode never leaves the client. A hash of it
 * proves to the relay that the client may join, and a key stretched from it seals every message,
 * so the relay passes messages on without reading them. Whoever runs the relay keeps the
 * passcodes in its room list, so they could read their own rooms; nobody else can.
 */

/** PBKDF2 rounds. Slows guessing a weak passcode from captured messages. */
export const iterations = 310_000
const ivBytes = 12

/** Longest room name, in characters. The relay refuses longer ones. */
export const maxRoomName = 64

/**
 * A room name as it is sent and hashed: without surrounding spaces, in lower case, so "Our
 * Alliance " and "our alliance" are the same room. Undefined when it cannot name a room.
 */
export function roomKey(name: string): string | undefined {
  const key = name.normalize('NFC').trim().toLowerCase()
  // eslint-disable-next-line no-control-regex
  return key && key.length <= maxRoomName && !/[\u0000-\u001f\u007f]/.test(key) ? key : undefined
}

export interface LinkKeys {
  /** The room's name as the relay is asked for it; see {@link roomKey}. */
  readonly room: string
  /** Sent to the relay as `auth.<token>` to join the room. */
  readonly token: string
  readonly key: CryptoKey
}

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, '0')).join('')
}

/** What joins a room. The relay hashes its stored passcode the same way. */
export async function authToken(room: string, passcode: string): Promise<string> {
  const text = `duplicis-ally-link:auth:v3:${room}:${passcode.normalize('NFC')}`
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
}

/**
 * Everyone who enters the same room and passcode gets the same token and key. `room` is a room
 * key from {@link roomKey}.
 */
export async function deriveKeys(room: string, passcode: string): Promise<LinkKeys> {
  const material = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(passcode.normalize('NFC')),
    'PBKDF2',
    false,
    ['deriveBits'],
  )
  const bits = await crypto.subtle.deriveBits(
    {
      name: 'PBKDF2',
      hash: 'SHA-256',
      salt: new TextEncoder().encode(`duplicis-ally-link:key:v3:${room}`),
      iterations,
    },
    material,
    256,
  )
  const key = await crypto.subtle.importKey('raw', bits, { name: 'AES-GCM' }, false, [
    'encrypt',
    'decrypt',
  ])
  return { room, token: await authToken(room, passcode), key }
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
