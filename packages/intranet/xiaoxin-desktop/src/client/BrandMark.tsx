/** Xiaoxin Desktop sidebar and hero brand mark and wordmark occupying `*.brand.*` slots. */

import { useId } from 'react'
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
 * Full official 「渝电小信」 Qingheng prism & signal-pulse icon mark shared with `dsh-web-intranet`.
 * Uses unique per-instance gradient IDs so sidebar and hero marks never collide in the DOM.
 * @param props - optional owner `size`/`className` plus injected `t` translator.
 * @returns inline SVG brand mark.
 */
export function XiaoxinBrandMark(props: XiaoxinBrandProps) {
  const uid = useId().replace(/:/gu, '')
  const bgId = `yx-bg-${uid}`
  const rimId = `yx-rim-${uid}`
  const prismId = `yx-prism-${uid}`
  const waveId = `yx-wave-${uid}`
  const alt = props.t?.('brand.markAlt') ?? ''
  const size = props.size ?? 24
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
        <linearGradient id={bgId} x1="8" y1="6" x2="88" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#0EA88D" />
          <stop offset="50%" stopColor="#006B5B" />
          <stop offset="100%" stopColor="#003D33" />
        </linearGradient>
        <linearGradient id={rimId} x1="12" y1="6" x2="84" y2="90" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#B0FFF0" stopOpacity="0.48" />
          <stop offset="52%" stopColor="#FFFFFF" stopOpacity="0.10" />
          <stop offset="100%" stopColor="#002821" stopOpacity="0.35" />
        </linearGradient>
        <linearGradient id={prismId} x1="26" y1="18" x2="70" y2="78" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#8DFCE6" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#00B89C" stopOpacity="0.06" />
        </linearGradient>
        <linearGradient id={waveId} x1="18" y1="48" x2="78" y2="48" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#D7FFF6" />
          <stop offset="48%" stopColor="#FFFFFF" />
          <stop offset="100%" stopColor="#9BF8E4" />
        </linearGradient>
      </defs>
      <rect x="4" y="4" width="88" height="88" rx="22" fill={`url(#${bgId})`} />
      <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="21.25" stroke={`url(#${rimId})`} strokeWidth="1.5" />
      <polygon
        points="48,15 76,31.5 76,64.5 48,81 20,64.5 20,31.5"
        fill={`url(#${prismId})`}
        stroke="#9CF9E6"
        strokeOpacity="0.34"
        strokeWidth="1.6"
        strokeLinejoin="round"
      />
      <circle cx="48" cy="48" r="22" stroke="#8EF7E2" strokeOpacity="0.22" strokeWidth="1.5" />
      <path
        d="M19 51H31.5L41.5 27L53.5 68L63 42L68.5 48H77"
        stroke={`url(#${waveId})`}
        strokeWidth="6.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="19" cy="51" r="4.2" fill="#FFFFFF" />
      <circle cx="41.5" cy="27" r="3.6" fill="#B8FFF0" />
      <circle cx="77" cy="48" r="5" fill="#FFFFFF" />
      <circle cx="77" cy="48" r="8.5" stroke="#9EFBE7" strokeOpacity="0.46" strokeWidth="1.8" />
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
