/** Left-sidebar entry icon for the Xiaoxin Desktop Toolbox main panel. */

import type { ReactNode } from 'react'
import type { PropsRuntime } from '@deepseek-ai/dsh-client-ui-slots'
import type {} from '@deepseek-ai/dsh-client-ui-sidebar/client'

/**
 * Render a crisp line-art toolbox icon at the edge size requested by the sidebar.
 * @param props - sidebar icon props carrying `size`.
 * @returns SVG icon element.
 */
export function ToolboxPanelIcon({ size }: PropsRuntime<'sidebar.panellist'>): ReactNode {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M9 6V5a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2v1" />
      <rect x="3" y="6" width="18" height="14" rx="2.5" />
      <path d="M3 12h18" />
      <path d="M10 12v2h4v-2" />
    </svg>
  )
}
