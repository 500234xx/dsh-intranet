/** Xiaoxin Desktop sidebar brand mark and wordmark occupying `sidebar.brand.*` slots. */

import type { InjectFace } from '@deepseek-ai/dsh-client-ui-slots'
import type { XiaoxinDesktopLocaleKey } from './locales.ts'

/** Injected translation face for Xiaoxin sidebar brand components. */
export interface XiaoxinBrandInjected {
  readonly t: (key: XiaoxinDesktopLocaleKey) => string
}

/** Props accepted by {@link XiaoxinBrandMark} and {@link XiaoxinBrandName}. */
export type XiaoxinBrandProps = Partial<InjectFace<XiaoxinBrandInjected>> & {
  readonly size?: number | undefined
  readonly className?: string | undefined
}

/**
 * Geometric prism icon mark for 「渝电小信 · 桌面极客版」.
 * @param props - optional owner `size`/`className` plus injected `t` translator.
 * @returns inline SVG brand mark.
 */
export function XiaoxinBrandMark(props: XiaoxinBrandProps) {
  const alt = props.t?.('brand.markAlt') ?? ''
  const size = props.size ?? 22
  return (
    <svg
      viewBox="0 0 96 96"
      width={size}
      height={size}
      className={props.className}
      fill="none"
      role="img"
      aria-label={alt}
    >
      <defs>
        <linearGradient id="xiaoxin-mark-bg" x1="8" y1="6" x2="88" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0EA88D" />
          <stop offset="50%" stopColor="#006B5B" />
          <stop offset="100%" stopColor="#003D33" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="88" height="88" rx="22" fill="url(#xiaoxin-mark-bg)" />
      <polygon
        points="48,15 76,31.5 76,64.5 48,81 20,64.5 20,31.5"
        fill="#8DFCE6"
        fillOpacity="0.18"
        stroke="#9CF9E6"
        strokeOpacity="0.4"
        strokeWidth="2"
      />
      <path
        d="M19 51H31.5L41.5 27L53.5 68L63 42L68.5 48H77"
        stroke="#FFFFFF"
        strokeWidth="6.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * Localized 「渝电小信」 wordmark rendered in the wide sidebar header.
 * @param props - injected `t` translator.
 * @returns wordmark span.
 */
export function XiaoxinBrandName(props: XiaoxinBrandProps) {
  if (props.t === undefined) return null
  return (
    <span style={{ fontWeight: 650, letterSpacing: '0.02em', fontSize: '15px' }}>
      {props.t('brand.name')}
    </span>
  )
}
