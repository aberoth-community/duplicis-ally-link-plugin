# Ally Link for Duplicis

Share what your client sees with your alliance, and see what they share. Ally Link connects
members through a free relay on Cloudflare, in a room only the relay's owner can create, and
keeps everything encrypted with that room's passcode.

What it can share:

| Data                     | From        | What allies see                                           |
| ------------------------ | ----------- | --------------------------------------------------------- |
| Your position            | Map         | You on their maps, in the area you are in.                |
| What you see             | Map         | The mobs, NPCs and players on your screen, on their maps. |
| Map pings                | Map         | Your pings on their maps.                                 |
| Detect creature readings | Map         | Your readings shaded on their maps.                       |
| Your deaths              | Map         | An alert with where you died, and a marker there.         |
| Your HP                  | Numeric HP  | Your HP by your name on their game screens.               |
| Boss kills               | Auto Marker | A notice when you mark a boss killed.                     |
| Bosses you are camping   | Auto Marker | Your camps in their Auto Marker sidebar.                  |
| Your ally and enemy list | Champions   | Your list merged into theirs.                             |
| Alliance chat            | Chat Window | Your messages in their chat window's Alliance tab.        |

Every kind is optional, both ways. Choose what you send and what you show in **Settings → Ally
Link**. Allies who send only some data, or have only some of these plugins, still share the rest.
None of those plugins needs Ally Link; Ally Link leaves out the data of any that is missing or
turned off, and the sidebar lists which it found.

## Getting started

1. One member sets up a relay and creates a room with a passcode: follow
   [relay/README.md](relay/README.md). It is free.
2. Everyone enters the same **Relay address**, **Room name** and **Room passcode** in **Settings → Ally Link**.
3. The Ally Link sidebar shows the link's status, the allies connected, the area each is in,
   their HP and recent boss kills.

## On the map

Allies' map data follows **your** Map settings, as your own data does:

- **Allies** are drawn where they stand, as a green dot with their name.
- **What allies see** is drawn as Map draws nearby characters, only for the kinds Map's
  **Show enemies**, **Show NPCs** and **Show other players** settings show, and with their
  hover-only options. An ally's sightings are ringed in green.
- When you and an ally both see a character, your own sighting is kept, unless its name tag is
  held at the edge of your screen and the ally's is not. Then the ally's view places it better,
  and it is drawn where they see it. Sightings are matched by name tag ID, which the server gives
  every client alike, so two wolves side by side stay two.
- **Pings** appear only while Map's pings are on, for Map's ping duration.
- **Detect readings** appear only while Map's detect setting is on, with its duration, fading,
  colours and kinds. Readings of the same creature from you and your allies highlight where they
  overlap, which narrows down where it is.

Allies on the standard and widescreen layouts see each other: Map's area coordinates are the same
in both.

Realms are separate servers: an ally in your area on another realm sees other characters than you
do. Positions, sightings, pings and detect readings carry the sender's realm, and each is drawn
only on maps showing that realm: your own realm, or the realm you pick under Map's **Preview
realm**. Data that does not say its realm, such as from an older Ally Link, is not drawn. The
sidebar lists each ally's realm. Gurun, the Orb Room and the Inn are one instance shared by every
realm, so allies there are drawn whatever realm they or your map are on.

## HP by allies' names

With **Show allies' HP** on, an ally's HP, such as `32/40`, is drawn by their name on the game
screen while they share it. As with Champions' skill total:

- **Show HP above name** places it above the name; turn it off to show it inline, beside the
  name.
- **Share HP line** lets it share a row with other plugins' labels, such as the skill total;
  turn it off to give it its own row.
- **HP alignment** and **HP color** choose its side in a shared row and its colour.

Each ally sends their name and name tag ID with their HP. The label goes by the tag with that ID
when it carries their name, and otherwise by name alone. HP an ally stopped sending disappears
after 15 seconds.

## Ally and enemy lists

With **Share your ally and enemy list** on, your Champions account list is sent to allies: who is
an ally or enemy and, with **Include schools and main accounts**, each account's school and mains.
With **Merge allies' ally and enemy lists** on, lists from allies are merged into yours as
Champions' **Merge file** does: field by field, the most recent edit winning. Setting someone back
to Unknown is an edit and is shared; removing an account from your list is not, and nothing is
ever deleted from allies' lists.

## Boss kills

When Auto Marker marks a boss killed, allies get a notice such as "Tester marked Second
Shaman killed in the white realm." **Notify of allies' boss kills** chooses a toast, an in-game
notification, both or neither.

When several allies see the same boss die, you are told once. Reports of the same boss in the
same realm whose deaths were within 30 seconds of each other count as one kill, however late
each ally marked it. When both reports carry the boss's name tag ID, or else the death text's
ID, those decide: the server gives every client the same IDs, so one ID is one death even if
allies' maps placed it differently, and two Shamans dying together stay two kills. Auto Marker can wait up to a minute for an answer about which boss or where.
A report that leaves out the area or which of several bosses it was matches one that has them,
and a later report that adds them updates the notice. Two different areas, or a 1st and a 2nd
Shaman, stay separate kills. A kill you marked yourself shows only Auto Marker's own
notification.

Kills are also listed under **Recently Killed Bosses** in Auto Marker's sidebar, by realm, with
everyone who reported each. When someone joins, allies send them the kills from the last 24 hours
that they know of, including ones other allies told them of. Those are listed without a notice.
Kills allies reported are forgotten when you join another room, so they are never passed on to it.

## Camps

The bosses you mark as camped in Auto Marker's sidebar are highlighted in your allies', with your
name when they point at one. Your camps disappear from theirs when you disconnect. Turn off
**Share bosses you are camping** to keep yours private, or **Show allies' camps** to hide theirs.

## Under attack

Press **F8**, or the **Under attack key** you choose, to alert your alliance that you are being
attacked. Each ally gets a toast such as "Tester is being attacked in Wolf Cave on the white
realm." Unknown parts are left out. It stays for 60 seconds, or the time each ally sets in **Show
allies' alerts for**, with two buttons:

- **View** opens Map on your area, on your realm, so they can see where you and your enemies are
  even from another realm. The toast stays up.
- **Acknowledge** tells you they saw it. You get one notice listing everyone who acknowledged,
  updated as more do.

Press the key again while your alert is running, for as long as your own **Show allies' alerts
for** time, to cancel it if you pressed it by mistake: allies' toasts close and they are told
you cancelled it. The Ally Link sidebar also has a button to send or cancel an alert.

## Deaths

When your character dies, allies get a toast such as "Tester died in Wolf Cave on the white
realm.", with **View** to open Map on that area, and a skull marks the spot on their maps. It is
sent only when Map knows your area and position when "You die." is shown. The toast stays for
**Show allies' alerts for**. Each ally keeps one marker per ally, the latest death, until they
click it and press Delete or Backspace, or Map stops. Like other map data, the marker is drawn
only on maps showing the realm the ally died on. Turn off **Alert allies when you die** to stop
sending deaths, or **Show allies' deaths** to stop receiving them.

## Alliance chat

While Ally Link is on, the chat window has an **Alliance** tab. What you type there goes only to
allies in your room, encrypted like everything else, and is never said in the game. Messages from
allies appear there with their names. Unlike the rest, chat is always shared while you are
connected; it is only sent when you type it.

When an ally's message arrives and the Alliance tab is not on screen, the chat window's sidebar
icon shows a **!**, and the tab a dot, until you open it. Turn off **Mark new alliance messages**
to receive messages without the mark. Messages are kept for the session only, up to 256.

## Privacy

- Your passcode never leaves your client. A hash of it lets you into the room, and messages are
  encrypted with AES-GCM using a key derived from it, so the relay passes them on without
  reading or altering them.
- The relay's owner stores each room's passcode, so they, or anyone with access to their
  Cloudflare account, could read that room. Nobody else can.
- Anyone with the relay address, room name and passcode can join and read everything shared.
  Rooms should have long passcodes, changed when members leave.
- Sharing what you see, a detect reading or a death also tells allies where you are.

## Settings

| Setting                            | Default | Notes                                                             |
| ---------------------------------- | ------- | ----------------------------------------------------------------- |
| Relay address                      | —       | From your relay's setup.                                          |
| Room name                          | —       | The room name the relay's owner gave you; capitals do not matter. |
| Room passcode                      | —       | The room's passcode, exactly as the relay's owner set it.         |
| Connect to your alliance           | On      | Turn off to stop sharing and receiving.                           |
| Update interval (ms)               | 500     | 250–5000. How often changing position, sightings and HP are sent. |
| Share your position                | On      |                                                                   |
| Share what you see                 | On      | Includes name tag IDs.                                            |
| Share your map pings               | On      |                                                                   |
| Share detect creature readings     | On      |                                                                   |
| Alert allies when you die          | On      | Needs Map to know your area and position.                         |
| Share your HP                      | On      | Needs Numeric HP.                                                 |
| Share boss kills                   | On      | Needs Auto Marker.                                                |
| Share bosses you are camping       | On      | Needs Auto Marker.                                                |
| Share your ally and enemy list     | On      | Needs Champions.                                                  |
| Include schools and main accounts  | Off     |                                                                   |
| Show allies on your map            | On      |                                                                   |
| Show what allies see               | On      | Follows Map's nearby settings.                                    |
| Show allies' pings                 | On      | Follows Map's ping settings.                                      |
| Show allies' detect readings       | On      | Follows Map's detect settings.                                    |
| Show allies' deaths                | On      | A toast and a map marker you can remove.                          |
| Show allies' camps                 | On      | In Auto Marker's sidebar.                                         |
| Show allies' HP                    | On      | With above/inline, shared line, alignment and colour.             |
| Notify of allies' boss kills       | Toast   |                                                                   |
| Under attack key                   | F8      | Press again to cancel the alert.                                  |
| Show allies' alerts for (seconds)  | 60      | 5–600. Also death alerts, and how long yours can be cancelled.    |
| Mark new alliance messages         | On      | A ! on the chat window's icon until you read them.                |
| Merge allies' ally and enemy lists | On      |                                                                   |

## Client requirements

- A Duplicis client whose content security policy allows `wss://*.workers.dev`.
- For each kind of data, a version of its plugin with the sharing exports: Map
  (`observeMapSightings`, `setMapPeer`, …), Numeric HP (`subscribeToHP`), Auto Marker
  (`observeMarkedKills`, `subscribeToCamps`, …) and Champions (`subscribeToAccounts`, `mergeSharedAccounts`). Older
  versions still work; Ally Link leaves out what they cannot provide.

## Development

Use Node 22.12+ and pnpm 11.15.1:

```sh
pnpm install --frozen-lockfile
pnpm lint:tsc
pnpm lint:svelte
pnpm build
```

The source lives at <https://github.com/aberoth-community/duplicis-ally-link-plugin>. In the
Duplicis checkout it is a submodule at `packages/plugin-ally-link`, outside the pnpm workspace
like Auto Marker. `pnpm start:external` from the Duplicis root builds and loads it.

To try it with one client, run the relay locally (`npm run dev` in `relay`) and start a
pretend ally that shares back and prints what your client sends:

```sh
pnpm fake-ally -- --relay http://127.0.0.1:8787 --room Test --passcode "test passcode" --name Bob
```

Its unit tests live in Duplicis at `test/unit/ally-link.test.ts`, with Map's sighting merge in
`test/unit/map-peers.test.ts`:

```sh
pnpm test:unit test/unit/ally-link.test.ts test/unit/map-peers.test.ts
```

To install a build, copy `package.json`, `LICENSE` and `dist` into a folder under Duplicis'
external `plugins` folder and restart the client.

Free to use with Duplicis, but not to redistribute; see [LICENSE](LICENSE).
