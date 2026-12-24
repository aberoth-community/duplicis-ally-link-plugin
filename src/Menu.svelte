<script lang="ts">
  import { PluginSideMenu } from '@duplicis/plugin-settings'
  import type { AllyLinkPlugin } from './plugin.svelte'

  const { Plugin, plugin }: { Plugin: typeof AllyLinkPlugin; plugin: AllyLinkPlugin } = $props()

  const statusText = $derived(
    {
      off: plugin.disconnected ? 'Disconnected' : 'Not connected',
      connecting: 'Connecting…',
      connected: `Connected to ${plugin.roomName}`,
      retrying: 'Reconnecting…',
      refused: 'Refused by the relay',
    }[plugin.status],
  )
  const sources = $derived([
    {
      name: 'Map',
      found: plugin.found.map,
      shares: 'position, sightings, pings, detect readings and deaths',
    },
    { name: 'Numeric HP', found: plugin.found.hp, shares: 'HP' },
    { name: 'Auto Marker', found: plugin.found.autoMarker, shares: 'boss kills and camps' },
    { name: 'Champions', found: plugin.found.champions, shares: 'ally and enemy lists' },
    { name: 'Chat Window', found: plugin.found.chatWindow, shares: 'alliance chat' },
  ])

  let now = $state(Date.now())
  $effect(() => {
    const timer = setInterval(() => (now = Date.now()), 5_000)
    return () => clearInterval(timer)
  })

  function ago(at: number) {
    const seconds = Math.max(0, Math.round((now - at) / 1000))
    return seconds < 5 ? 'now' : `${seconds}s ago`
  }
</script>

<PluginSideMenu plugin={Plugin} title="Ally Link">
  <div class="menu">
    <section>
      <p class="status" data-status={plugin.status} role="status">
        <span class="dot" aria-hidden="true"></span>{statusText}
      </p>
      {#if plugin.setupHint}<p class="hint">{plugin.setupHint}</p>{/if}
      {#if plugin.statusDetail && plugin.status !== 'connected'}
        <p class="hint">{plugin.statusDetail}</p>
      {/if}
      <div class="actions">
        <button
          class="btn preset-tonal-surface"
          type="button"
          disabled={plugin.status === 'connected'}
          onclick={() => plugin.connect()}>Connect</button
        >
        <button
          class="btn preset-tonal-surface"
          type="button"
          disabled={plugin.status === 'off' || plugin.status === 'refused'}
          onclick={() => plugin.disconnect()}>Disconnect</button
        >
      </div>
    </section>

    <section>
      <h3>Under attack</h3>
      <button
        class={['btn', plugin.alertActive ? 'preset-tonal-surface' : 'preset-filled-error-500']}
        type="button"
        disabled={plugin.status !== 'connected' && !plugin.alertActive}
        onclick={() => plugin.toggleAlert()}
        >{plugin.alertActive ? 'Cancel alert' : 'Alert your alliance'}</button
      >
      <p class="hint">
        Or press {plugin.alertKeyName}. Allies see where you are and can acknowledge it.
      </p>
    </section>

    <section>
      <h3>Allies ({plugin.allies.length})</h3>
      {#if plugin.allies.length}
        <ul class="allies">
          {#each plugin.allies as ally (ally.id)}
            <li>
              <div class="row">
                <strong>{ally.name}</strong>
                {#if ally.hp}<span class="hp">{ally.hp.current}/{ally.hp.max}</span>{/if}
              </div>
              <div class="row detail">
                <span
                  >{ally.area ?? 'Area not shared'}{ally.area && !ally.located
                    ? ' (no position)'
                    : ''}{ally.area
                    ? ally.crossRealm
                      ? ' · every realm'
                      : ally.realm
                        ? ` · ${ally.realm} realm`
                        : ' · realm unknown, not drawn'
                    : ''}</span
                >
                <span>{ago(ally.seen)}</span>
              </div>
              {#if ally.sightings !== undefined}
                <div class="detail">
                  Sees {ally.sightings}
                  {ally.sightings === 1 ? 'character' : 'characters'}
                </div>
              {/if}
            </li>
          {/each}
        </ul>
      {:else if plugin.status === 'connected'}
        <p class="hint">No allies are in this room yet.</p>
      {/if}
    </section>

    {#if plugin.recentKills.length}
      <section>
        <h3>Recent boss kills</h3>
        <ul class="kills">
          {#each plugin.recentKills as kill (kill.id)}
            <li>{kill.text} <span class="detail">{ago(kill.at)}</span></li>
          {/each}
        </ul>
      </section>
    {/if}

    <section>
      <h3>Shared from</h3>
      <ul class="sources">
        {#each sources as source (source.name)}
          <li class:missing={!source.found}>
            <strong>{source.name}</strong>
            <span class="detail">
              {source.found ? source.shares : 'not installed: its data is left out'}
            </span>
          </li>
        {/each}
      </ul>
      <p class="hint">
        Choose what you send and what you show in Ally Link’s settings. Allies’ map data follows
        your own Map settings.
      </p>
    </section>
  </div>
</PluginSideMenu>

<style>
  /* The same frame as Map, Hotkeys and the other plugin menus. */
  .menu {
    display: grid;
    gap: 0.75rem;
    padding: 1rem;
    overflow-wrap: anywhere;
  }

  section {
    display: grid;
    gap: 0.5rem;
  }

  h3 {
    font-weight: 600;
  }

  ul {
    display: grid;
    gap: 0.5rem;
  }

  .allies li,
  .sources li {
    display: grid;
    gap: 0.25rem;
    padding: 0.75rem;
    border-radius: var(--radius-container, 0.5rem);
    background: light-dark(var(--color-surface-200), var(--color-surface-800));
  }

  .actions {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 0.5rem;
  }

  .row {
    display: flex;
    justify-content: space-between;
    gap: 0.5rem;
  }

  .hp {
    color: #ff6666;
    font-variant-numeric: tabular-nums;
  }

  .detail,
  .hint {
    opacity: 0.8;
  }

  .missing {
    opacity: 0.6;
  }

  .status {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    font-weight: 600;
  }

  .dot {
    width: 0.6rem;
    height: 0.6rem;
    border-radius: 50%;
    background: var(--color-surface-500);
  }

  [data-status='connected'] .dot {
    background: #4ade80;
  }

  [data-status='refused'] .dot {
    background: #f87171;
  }

  [data-status='connecting'] .dot,
  [data-status='retrying'] .dot {
    background: #facc15;
  }
</style>
