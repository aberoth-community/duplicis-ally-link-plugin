# Setting up an Ally Link relay on Cloudflare

Ally Link clients talk to each other through a small relay: a Cloudflare Worker that passes each
member's messages on to the rest of their room. One person, the relay's owner, sets it up once
for free, creates a named room with a passcode for each alliance, and gives each alliance its
room name and passcode. This takes about fifteen minutes.

Only rooms the owner creates exist. The relay refuses anyone who asks for another room name or
gives the wrong passcode, so nobody else can run their own rooms on your relay. Members never
send the passcode itself: a hash of it lets them in, and every message is encrypted with a key
made from it. Only people who know the passcode, including the owner who set it, can read a
room.

You need a free Cloudflare account: sign up at <https://dash.cloudflare.com/sign-up>. No card
is needed for the Workers Free plan. Then deploy from GitHub in the browser, or from your
computer with the command line.

## Deploy from GitHub

Cloudflare builds the relay straight from the
[Ally Link repository](https://github.com/aberoth-community/duplicis-ally-link-plugin), and
redeploys it whenever the `relay` folder changes on `main`.

### One click

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/aberoth-community/duplicis-ally-link-plugin/tree/main/relay)

The button copies the `relay` folder into a new repository on your GitHub account and deploys it
to your Cloudflare account. Sign in to both when asked, keep the suggested names, and select
**Create and deploy**. It works while the Ally Link repository is public.

### Connect the repository

To deploy the shared repository itself, or a fork of it:

1. In the Cloudflare dashboard, go to **Workers & Pages** and select **Create application**.
2. Select **Import a repository** (**Continue with GitHub**), and sign in to GitHub. Allow the
   Cloudflare Workers and Pages app access to the repository. For a repository in an
   organization, an owner of the organization may need to approve this.
3. Choose the repository and set:
   - **Project name**: `ally-link`. It must match `name` in `relay/wrangler.toml`, or the build
     fails.
   - **Build command**: `pnpm run build` (Cloudflare's suggestion). The repository root is the
     plugin's pnpm workspace, so Cloudflare installs the plugin's packages first; the relay's
     `build` script then installs its own with npm, including the Wrangler version it was
     tested with.
   - **Deploy command**: `npx wrangler deploy` (the default).
   - Under **Advanced settings**, **Root directory** (or **Path**): `relay`. Without it the
     plugin is built instead of the relay.

   These settings can be changed later under the Worker's **Settings → Builds**.

4. Select **Create and deploy**. The first build takes a minute or two; follow it under the
   Worker's **Deployments** tab.
5. Open **Settings → Domains & Routes**. The `workers.dev` address there, such as
   `https://ally-link.your-subdomain.workers.dev`, is the relay address. Open it in a browser:
   it should say **Ally Link relay is running.**

Pushes to `main` that change `relay` redeploy it. To deploy only on changes to the relay, set
**Settings → Builds → Build watch paths** to `relay/*`.

## Deploy from your computer

You need [Node.js](https://nodejs.org) 22 or newer and the `relay` folder, from a clone or
download of the repository. Open a terminal in the `relay` folder, then:

1. Install the Cloudflare tools:

   ```sh
   npm install
   ```

2. Sign in to Cloudflare. A browser window opens; allow Wrangler access to your account.

   ```sh
   npx wrangler login
   ```

3. Deploy:

   ```sh
   npx wrangler deploy
   ```

   The first time, Cloudflare may ask you to choose a `workers.dev` subdomain for your account.
   Pick any name; it becomes part of the relay's address.

   When it finishes, Wrangler prints the address, such as:

   ```text
   https://ally-link.your-subdomain.workers.dev
   ```

4. Open that address in a browser. It should say **Ally Link relay is running.**

That address is your alliance's **relay address**.

## Create rooms

Rooms live in the relay's D1 database, which Cloudflare created with the first deploy. Until you
create a room, the relay refuses everyone.

1. In the Cloudflare dashboard, open **Workers & Pages → ally-link → Settings → Bindings**, and
   select the `ALLY_DB` database. (It is also listed under **Storage & databases → D1 SQL
   database**, with a name starting with `ally-link`.)
2. Open its **Console** tab.
3. Choose a passcode: a long phrase, such as five or six unrelated words. Anyone who knows the
   relay address, room name and passcode can join and read the room.
4. Paste this, with your passcode, and select **Execute**:

   ```sql
   CREATE TABLE IF NOT EXISTS rooms (
     id INTEGER PRIMARY KEY,
     name TEXT NOT NULL DEFAULT '',
     passcode TEXT NOT NULL,
     enabled INTEGER NOT NULL DEFAULT 1,
     max_peers INTEGER
   );
   INSERT INTO rooms (name, passcode) VALUES ('Our alliance', 'your long passcode here');
   ```

   The relay creates the table on its own too, so `CREATE TABLE` only matters the first time.
   Members type the room's name to join it. Capitals and spaces around it do not matter, so
   `our alliance` joins `Our alliance`. Names are up to 64 characters, and each must be
   unique.

Managing rooms, in the same console:

| To                                 | Run                                                                          |
| ---------------------------------- | ---------------------------------------------------------------------------- |
| Add a room for another alliance    | `INSERT INTO rooms (name, passcode) VALUES ('Name', '…');`                   |
| Change a passcode                  | `UPDATE rooms SET passcode = '…' WHERE name = 'Our alliance';`               |
| Rename a room                      | `UPDATE rooms SET name = 'New name' WHERE name = 'Our alliance';`            |
| Turn a room off, or back on        | `UPDATE rooms SET enabled = 0 WHERE name = 'Our alliance';` (`1` to turn on) |
| Limit how many can connect at once | `UPDATE rooms SET max_peers = 20 WHERE name = 'Our alliance';` (empty: 50)   |
| Remove a room                      | `DELETE FROM rooms WHERE name = 'Our alliance';`                             |
| See the rooms                      | `SELECT name, enabled, max_peers FROM rooms;`                                |

Changes apply to new connections within a minute. Members already connected stay until they
next reconnect, such as when they restart the client.

A passcode is stored as you type it, so anyone with access to your Cloudflare account can read
it, and with it the room. A room keeps its members together when renamed, but each member must
then enter the new name.

## Connect members

Give each alliance its room name and passcode privately, never in a public channel. Each
member, in Duplicis:

1. Installs and turns on **Ally Link** in Settings.
2. Under **Settings → Ally Link**, enters:
   - **Relay address**: the address from your deploy.
   - **Room name**: the room's name, such as `Our alliance`.
   - **Room passcode**: the room's passcode, exactly as stored, including capitals and spaces.
3. Opens the Ally Link sidebar. It should say **Connected to Our alliance**, and list allies as they
   connect.

If the relay refuses them, the sidebar says why and stops trying until they change a setting or
select **Reconnect**:

| Sidebar says                                   | Fix                                              |
| ---------------------------------------------- | ------------------------------------------------ |
| The passcode is wrong for this room.           | Check the passcode against the room's row.       |
| No room with this name is set up on the relay. | Create the room, or check the room name.         |
| This room is turned off on the relay.          | `UPDATE rooms SET enabled = 1 WHERE name = '…';` |

To lock out former members, change the room's passcode and give the new one only to current
members.

Refusing a stranger costs one Worker request against the free 100,000 a day, so share the relay
address with your alliances rather than publicly; see [Costs](#costs).

## Requirements

- Duplicis allows connections only to relays on `workers.dev` addresses (`wss://*.workers.dev`).
  A relay on a custom domain needs that domain added to the client's content security policy.
- In development builds the client also allows `wrangler dev` at `ws://localhost:8787` and
  `ws://127.0.0.1:8787`.

## Costs

The relay is built to stay inside the [Workers Free plan](https://developers.cloudflare.com/durable-objects/platform/pricing/):

- Each alliance room is a SQLite-backed Durable Object, the kind the Free plan includes. It
  stores nothing.
- Durable Objects allow 100,000 requests a day for free. Each message a member sends counts as
  1/20 of a request, so that is about 2,000,000 messages a day. Messages the relay sends out,
  and keep-alive pings, are free.
- Ally Link sends at most one update per **Update interval** (1 second by default) while your
  position, view or HP changes, and a short heartbeat every 10 seconds. Pings, readings, kills
  and list changes are sent as they happen.

For example, 20 allies who each play 4 hours a day while always moving send about 290,000
messages, or roughly 15,000 billed requests: well under the free limit. Rooms sleep between
messages, so their running time stays far below the free 13,000 GB-s a day.

If the Free plan's daily limit is reached, the relay stops passing messages until 00:00 UTC.
Cloudflare does not charge you on the Free plan. You can watch usage under **Workers & Pages →
ally-link → Metrics** in the Cloudflare dashboard. If an alliance needs more, raise
**Update interval** in Ally Link's settings.

## Settings

`wrangler.toml` sets two limits. Edit them and run `npx wrangler deploy` again:

| Variable            | Default  | Meaning                                                                         |
| ------------------- | -------- | ------------------------------------------------------------------------------- |
| `MAX_PEERS`         | `50`     | Most members connected to one room at a time, unless its `max_peers` is set.    |
| `MAX_MESSAGE_BYTES` | `262144` | Largest message the relay passes on. Larger ones close the sender's connection. |

The relay also limits each member to 20 messages a second, with bursts of up to 60. To rename
the relay, change `name` in `wrangler.toml` before the first deploy; its address changes with
it.

## Try it locally

```sh
npm run dev
```

This runs the relay at `http://127.0.0.1:8787`, with its own local database. Create a room in it
from another terminal in the `relay` folder:

```sh
npx wrangler d1 execute ALLY_DB --local --command "CREATE TABLE IF NOT EXISTS rooms (id INTEGER PRIMARY KEY, name TEXT NOT NULL DEFAULT '', passcode TEXT NOT NULL, enabled INTEGER NOT NULL DEFAULT 1, max_peers INTEGER); INSERT INTO rooms (name, passcode) VALUES ('Test', 'test passcode');"
```

Then enter `http://127.0.0.1:8787`, room name `Test` and that passcode in a development build of
Duplicis (`pnpm start`).

## Update or remove

- Update: a relay connected to the repository redeploys itself when `relay` changes on `main`. A
  one-click copy redeploys when you bring those changes into your copy. Otherwise get the new
  `relay` folder and run `npx wrangler deploy` again. Members reconnect on their own if dropped.
- Remove: `npx wrangler delete`, or delete the `ally-link` Worker in the Cloudflare dashboard.

## How it works

Clients connect with a WebSocket to `/rooms/<room name>?peer=<connection ID>`, with the name
trimmed, lower-cased and URL-encoded, offering the subprotocols `ally-link.v1` and
`auth.<hash>`. The hash is SHA-256 of `duplicis-ally-link:auth:v3:<room name>:<passcode>`. The
Worker looks the room up in D1 by name, ignoring case (remembering it for a minute), hashes the stored passcode the same way, and compares the two in constant
time. A missing room, wrong passcode or room turned off completes the handshake only to close
it with code 4404, 4401 or 4403, so the client can say why. Otherwise the connection goes on to
the room's Durable Object, named after its row's `id`, which accepts members with the WebSocket Hibernation API and:

- sends every binary frame a member sends to every other member of the room, unchanged;
- tells members in text frames who is connected when they join (`welcome`), and when others
  `join` or `leave`;
- answers the keep-alive text `ping` with `pong` without waking.

Binary frames are a 12-byte IV followed by AES-GCM ciphertext of a JSON message, under a key
derived from the passcode with PBKDF2-SHA-256 and a salt naming the room. The relay never decrypts
them. See `../src/protocol.ts` for the message format.
