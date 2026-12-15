/** Full-width top-level left-sidebar panel hosting the Dual-Source Desktop Toolbox. */

import type { ReactNode } from 'react'
import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import { ToolboxSection, type ToolboxSectionInjected } from './ToolboxSection.tsx'
import styles from './XiaoxinSections.module.css'

/** Combined props for the top-level {@link ToolboxPage} main panel. */
export type ToolboxPageProps = Partial<InjectFace<ToolboxSectionInjected>>

/**
 * Render the top-level Desktop Toolbox workspace in the main column.
 * @param props - injected API client, locale translator, and optional Plugin Manager navigator.
 * @returns scrollable full-width toolbox container.
 */
export function ToolboxPage(props: ToolboxPageProps): ReactNode {
  if (props.api === undefined || props.t === undefined) return null
  return (
    <div className={styles.panelShell}>
      <div className={styles.panelInner}>
        <ToolboxSection
          api={props.api}
          t={props.t}
          {...(props.onOpenPluginManager === undefined ? {} : { onOpenPluginManager: props.onOpenPluginManager })}
        />
      </div>
    </div>
  )
}
