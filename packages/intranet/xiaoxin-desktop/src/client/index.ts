/**
 * Client face entrypoint for `@deepseek-ai/dsh-intranet-desktop`.
 * Registers locale dictionaries, Intranet Models & Services, Dual-Source Desktop Toolbox,
 * pure-local Personal Memory settings sections, and Xiaoxin sidebar brand slots.
 */

import type { Context as ClientContext } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-client-locale/client'
import type {} from '@deepseek-ai/dsh-client-ui-conversation/client'
import type { MainPanelId } from '@deepseek-ai/dsh-client-ui-layout/client'
import type {} from '@deepseek-ai/dsh-client-ui-renderer/client'
import type {} from '@deepseek-ai/dsh-client-ui-settings/client'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'
import type {} from '@deepseek-ai/dsh-client-ui-slots'
import { createXiaoxinDesktopApi } from './api.ts'
import { XiaoxinBrandMark, XiaoxinBrandName, type XiaoxinBrandInjected } from './BrandMark.tsx'
import { IntranetModelsSection, type IntranetModelsSectionInjected } from './IntranetModelsSection.tsx'
import { en, zh, type XiaoxinDesktopLocaleKey } from './locales.ts'
import { MemorySection, type MemorySectionInjected } from './MemorySection.tsx'
import { ToolboxPage } from './ToolboxPage.tsx'
import { ToolboxPanelIcon } from './ToolboxPanelIcon.tsx'
import { ToolboxSection, type ToolboxSectionInjected } from './ToolboxSection.tsx'

export { createXiaoxinDesktopApi, type XiaoxinDesktopApi, type XiaoxinFetch, type XiaoxinMutationResult } from './api.ts'
export { XiaoxinBrandMark, XiaoxinBrandName, type XiaoxinBrandInjected, type XiaoxinBrandProps } from './BrandMark.tsx'
export { IntranetModelsSection, type IntranetModelsSectionInjected, type IntranetModelsSectionProps } from './IntranetModelsSection.tsx'
export { en, zh, type XiaoxinDesktopLocaleKey } from './locales.ts'
export { MemorySection, type MemorySectionInjected, type MemorySectionProps } from './MemorySection.tsx'
export { ToolboxPage, type ToolboxPageProps } from './ToolboxPage.tsx'
export { ToolboxPanelIcon } from './ToolboxPanelIcon.tsx'
export { ToolboxSection, type ToolboxSectionInjected, type ToolboxSectionProps } from './ToolboxSection.tsx'

declare module '@deepseek-ai/dsh-client-ui-slots' {
  interface LocaleNamespaceMap {
    /** Xiaoxin Desktop intranet settings, toolbox, memory, and brand copy. */
    'xiaoxin.desktop': XiaoxinDesktopLocaleKey
  }
}

const NS = 'xiaoxin.desktop'

/** Top-level left-sidebar panel identifier for the Xiaoxin Desktop Toolbox. */
export const TOOLBOX_PANEL_ID = 'xiaoxin-toolbox' as MainPanelId

/** Stable Cordis client plugin name. */
export const name = 'xiaoxin-desktop-client'

/** Required client services. */
export const inject = ['slots', 'locale'] as const

/**
 * Activate the Xiaoxin Desktop client plugin.
 * @param ctx - Client Cordis context.
 */
export function apply(ctx: ClientContext): void {
  ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'xiaoxin-desktop: locale dictionaries')
  const t = ctx.locale.bind(NS) as (key: XiaoxinDesktopLocaleKey) => string
  const api = createXiaoxinDesktopApi()

  const openPluginManager = (): void => {
    const layout = ctx.get('layout')
    if (layout !== undefined) layout.selectPanel('plugins' as MainPanelId)
  }

  ctx.slots.inject('main', () => ctx.slots.register({
    name: 'main',
    key: TOOLBOX_PANEL_ID,
    locale: NS,
    inject: (): ToolboxSectionInjected => ({ api, t, onOpenPluginManager: openPluginManager }),
  }, ToolboxPage))

  ctx.slots.inject('sidebar.panellist', () => ctx.slots.register({
    name: 'sidebar.panellist',
    id: TOOLBOX_PANEL_ID,
    order: 5,
    locale: NS,
    label: () => t('nav.sidebarToolbox'),
  }, ToolboxPanelIcon))

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'xiaoxin-intranet-models',
    order: 15,
    locale: NS,
    label: () => t('nav.intranetModels'),
    inject: (): IntranetModelsSectionInjected => ({ api, t }),
  }, IntranetModelsSection))

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'xiaoxin-toolbox',
    order: 25,
    locale: NS,
    label: () => t('nav.toolbox'),
    inject: (): ToolboxSectionInjected => ({ api, t, onOpenPluginManager: openPluginManager }),
  }, ToolboxSection))

  ctx.slots.inject('settings.section', () => ctx.slots.register({
    name: 'settings.section',
    id: 'xiaoxin-memory',
    order: 35,
    locale: NS,
    label: () => t('nav.memory'),
    inject: (): MemorySectionInjected => ({ api, t }),
  }, MemorySection))

  ctx.slots.inject('sidebar.brand.mark', () => ctx.slots.register({
    name: 'sidebar.brand.mark',
    locale: NS,
    inject: (): XiaoxinBrandInjected => ({ t }),
  }, XiaoxinBrandMark))

  ctx.slots.inject('sidebar.brand.name', () => ctx.slots.register({
    name: 'sidebar.brand.name',
    locale: NS,
    inject: (): XiaoxinBrandInjected => ({ t }),
  }, XiaoxinBrandName))

  ctx.slots.inject('conversation.hero.brand.mark', () => ctx.slots.register({
    name: 'conversation.hero.brand.mark',
    locale: NS,
    inject: (): XiaoxinBrandInjected => ({ t }),
  }, XiaoxinBrandMark))
}
