import type { Duplicis } from '@duplicis/types'

const en = (display_name: string, description: string) => ({ en: { display_name, description } })

export const killNotices = ['Toast', 'In-game notification', 'Both', 'Neither'] as const
export const hpAlignments = ['Default', 'Left', 'Right'] as const

export const defaultInterval = 500
export const minInterval = 250
export const maxInterval = 5_000
export const defaultHpColor = '#ff6666'
export const defaultAlertKey = 'F8'
export const defaultAlertSeconds = 60
export const minAlertSeconds = 5
export const maxAlertSeconds = 600

export function bindings(plugin: Duplicis.Plugin) {
  return {
    relay: plugin.config('relay_url', 'text', {
      default: '',
      placeholder: 'https://ally-link.<your-account>.workers.dev',
      i18n: en(
        'Relay address',
        'The address of your alliance’s Ally Link relay on Cloudflare. Everyone in the alliance uses the same one.',
      ),
    }),
    room: plugin.config('room_name', 'text', {
      default: '',
      placeholder: 'Your alliance’s room',
      i18n: en(
        'Room name',
        'The name of your alliance’s room on the relay, as its owner set it up. Capitals and surrounding spaces do not matter.',
      ),
    }),
    passcode: plugin.config('room_passcode', 'text', {
      default: '',
      placeholder: 'The passcode for your room',
      i18n: en(
        'Room passcode',
        'The passcode the relay’s owner set for your room. It never leaves your client: a hash of it lets you in, and it encrypts what you share.',
      ),
    }),
    connect: plugin.config('connect', 'bool', {
      default: true,
      children: ['update_interval'],
      i18n: en('Connect to your alliance', 'Turn off to stop sharing and receiving for now.'),
    }),
    interval: plugin.config('update_interval', 'int', {
      default: defaultInterval,
      min: minInterval,
      max: maxInterval,
      i18n: en(
        'Update interval (ms)',
        'How often your position, what you see and your HP are sent while they change. Pings, detect readings and kills are sent at once.',
      ),
    }),

    sharePosition: plugin.config('share_position', 'bool', {
      default: true,
      i18n: en('Share your position', 'Send the area you are in and where you stand in it.'),
    }),
    shareSightings: plugin.config('share_sightings', 'bool', {
      default: true,
      i18n: en(
        'Share what you see',
        'Send the mobs, NPCs and players on your screen with their name tag IDs and positions. This also tells allies which area you are in.',
      ),
    }),
    sharePings: plugin.config('share_pings', 'bool', {
      default: true,
      i18n: en('Share your map pings', 'Send the pings you place by right-clicking a map.'),
    }),
    shareDetections: plugin.config('share_detections', 'bool', {
      default: true,
      i18n: en(
        'Share detect creature readings',
        'Send where your detect creature scrolls place what they envision. Each reading includes where you stood.',
      ),
    }),
    shareDeaths: plugin.config('share_deaths', 'bool', {
      default: true,
      i18n: en(
        'Alert allies when you die',
        'Send your character’s name and where you died, as Map placed it. Nothing is sent when Map does not know your area and position.',
      ),
    }),
    shareHp: plugin.config('share_hp', 'bool', {
      default: true,
      i18n: en('Share your HP', 'Send your health as Numeric HP reads it.'),
    }),
    shareKills: plugin.config('share_kills', 'bool', {
      default: true,
      i18n: en(
        'Share boss kills',
        'Send each boss kill Auto Marker marks, and the recent kills it lists to allies who just joined.',
      ),
    }),
    shareCamps: plugin.config('share_camps', 'bool', {
      default: true,
      i18n: en(
        'Share bosses you are camping',
        'Send the bosses you mark as camped in Auto Marker’s sidebar.',
      ),
    }),
    shareAccounts: plugin.config('share_accounts', 'bool', {
      default: true,
      children: ['share_account_details'],
      i18n: en(
        'Share your ally and enemy list',
        'Send who is an ally or enemy in your Champions account list.',
      ),
    }),
    shareAccountDetails: plugin.config('share_account_details', 'bool', {
      default: false,
      i18n: en(
        'Include schools and main accounts',
        'Also send each account’s school of magic and main accounts.',
      ),
    }),

    showAllies: plugin.config('show_allies', 'bool', {
      default: true,
      i18n: en('Show allies on your map', 'Draw allies where they stand on Map’s views.'),
    }),
    showSightings: plugin.config('show_ally_sightings', 'bool', {
      default: true,
      i18n: en(
        'Show what allies see',
        'Draw the mobs, NPCs and players on allies’ screens, as Map’s nearby settings show them.',
      ),
    }),
    showPings: plugin.config('show_ally_pings', 'bool', {
      default: true,
      i18n: en('Show allies’ pings', 'Show allies’ map pings, as Map’s ping settings show them.'),
    }),
    showDetections: plugin.config('show_ally_detections', 'bool', {
      default: true,
      i18n: en(
        'Show allies’ detect readings',
        'Shade allies’ detect creature readings, as Map’s detect settings shade them.',
      ),
    }),
    showDeaths: plugin.config('show_ally_deaths', 'bool', {
      default: true,
      i18n: en(
        'Show allies’ deaths',
        'Alert you when an ally dies, with where, and mark the spot on Map’s views until you remove it. Click the marker and press Delete or Backspace to remove it.',
      ),
    }),
    showCamps: plugin.config('show_ally_camps', 'bool', {
      default: true,
      i18n: en(
        'Show allies’ camps',
        'Highlight the bosses allies are camping in Auto Marker’s sidebar.',
      ),
    }),
    showHp: plugin.config('show_ally_hp', 'bool', {
      default: true,
      children: ['ally_hp_above_name', 'ally_hp_share_line', 'ally_hp_alignment', 'ally_hp_color'],
      i18n: en('Show allies’ HP', 'Show the HP allies share by their names on the game screen.'),
    }),
    hpAbove: plugin.config('ally_hp_above_name', 'bool', {
      default: true,
      i18n: en('Show HP above name', 'Place allies’ HP above their names instead of beside them.'),
    }),
    hpShareLine: plugin.config('ally_hp_share_line', 'bool', {
      default: true,
      i18n: en(
        'Share HP line',
        'Let HP share a row with labels from other plugins, such as Champions’ skill total. Turn off to give it a row of its own.',
      ),
    }),
    hpAlignment: plugin.config('ally_hp_alignment', 'select', {
      default: 0,
      values: [...hpAlignments],
      i18n: en(
        'HP alignment',
        'Preferred side in a shared row. Default yields to the other label.',
      ),
    }),
    hpColor: plugin.config('ally_hp_color', 'text', {
      default: defaultHpColor,
      input: 'color',
      i18n: en('HP color', 'The colour of allies’ HP.'),
    }),
    killNotice: plugin.config('kill_notification', 'select', {
      default: 0,
      values: [...killNotices],
      i18n: en('Notify of allies’ boss kills', 'How to tell you an ally marked a boss killed.'),
    }),
    alertKey: plugin.config('alert_key', 'hotkey', {
      default: defaultAlertKey,
      i18n: en(
        'Under attack key',
        'Press to alert your alliance that you are being attacked, with your area and realm. Press again to cancel it. Click the button and press a key or combination; Escape cancels recording.',
      ),
    }),
    alertSeconds: plugin.config('alert_seconds', 'int', {
      default: defaultAlertSeconds,
      min: minAlertSeconds,
      max: maxAlertSeconds,
      i18n: en(
        'Show allies’ alerts for (seconds)',
        'How long an ally’s under attack or death alert stays on screen, unless you acknowledge or close it.',
      ),
    }),
    chatIndicator: plugin.config('ally_chat_indicator', 'bool', {
      default: true,
      i18n: en(
        'Mark new alliance messages',
        'Show a ! on the chat window’s sidebar icon when an ally sends a message you have not seen.',
      ),
    }),
    receiveAccounts: plugin.config('receive_accounts', 'bool', {
      default: true,
      i18n: en(
        'Merge allies’ ally and enemy lists',
        'Merge the lists allies share into your Champions account list. The most recent edit of each account wins; nothing is deleted.',
      ),
    }),
  }
}

export type AllyLinkBindings = ReturnType<typeof bindings>
