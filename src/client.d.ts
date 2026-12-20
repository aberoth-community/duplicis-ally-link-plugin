import '@duplicis/types/client'
import 'vite/client'

// The pinned public types predate the side menu export.
declare module '@duplicis/plugin-settings' {
  export const PluginSideMenu: import('svelte').Component<{
    plugin: import('@duplicis/types').Duplicis.PluginConstructor
    title: string
    settingsLabel?: string
    sticky?: boolean
    actions?: import('svelte').Snippet
    children: import('svelte').Snippet
  }>
}
