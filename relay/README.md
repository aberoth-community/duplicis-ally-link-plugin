# Setting up an Ally Link relay on Cloudflare

Ally Link clients talk to each other through a small relay: a Cloudflare Worker that passes each
member's messages on to the rest of the alliance. One person sets it up once, for free, and
shares its address with the alliance. This takes about ten minutes.

The relay cannot read what allies share. Every message is encrypted in the client with a key
made from the alliance passphrase, which never leaves the client. The relay sees only a room ID
made from the passphrase, how many members are connected, and how often they send.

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

## Connect your alliance

Each member, in Duplicis:

1. Installs and turns on **Ally Link** in Settings.
2. Under **Settings → Ally Link**, enters:
   - **Relay address**: the address from your deploy.
   - **Alliance passphrase**: the same passphrase for everyone. Use a long phrase that only the
     alliance knows, such as five or six unrelated words. Anyone with the relay address and
     the passphrase can join and read what is shared.
3. Opens the Ally Link sidebar. It should say **Connected**, and list allies as they connect.

To change who can read the alliance's data, choose a new passphrase and share it only with
current members. Everyone who keeps the old one stays in the old room, alone.

Several alliances can share one relay: each passphrase is its own room. A relay serves any
passphrase, so share its address only with people you trust not to use it heavily; see
[Costs](#costs).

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
| `MAX_PEERS`         | `50`     | Most members connected to one alliance room at a time.                          |
| `MAX_MESSAGE_BYTES` | `262144` | Largest message the relay passes on. Larger ones close the sender's connection. |

The relay also limits each member to 20 messages a second, with bursts of up to 60. To rename
the relay, change `name` in `wrangler.toml` before the first deploy; its address changes with
it.

## Try it locally

```sh
npm run dev
```

This runs the relay at `http://127.0.0.1:8787`. Enter that as the relay address in a development
build of Duplicis (`pnpm start`).

## Update or remove

- Update: a relay connected to the repository redeploys itself when `relay` changes on `main`. A
  one-click copy redeploys when you bring those changes into your copy. Otherwise get the new
  `relay` folder and run `npx wrangler deploy` again. Members reconnect on their own if dropped.
- Remove: `npx wrangler delete`, or delete the `ally-link` Worker in the Cloudflare dashboard.

## How it works

Clients connect with a WebSocket to `/rooms/<room ID>?peer=<connection ID>`. The room ID is 64
hex digits, derived with the encryption key from the passphrase (PBKDF2-SHA-256). Each room is a
Durable Object that accepts members with the WebSocket Hibernation API and:

- sends every binary frame a member sends to every other member of the room, unchanged;
- tells members in text frames who is connected when they join (`welcome`), and when others
  `join` or `leave`;
- answers the keep-alive text `ping` with `pong` without waking.

Binary frames are a 12-byte IV followed by AES-GCM ciphertext of a JSON message. The relay never
decrypts them. See `../src/protocol.ts` for the message format.
