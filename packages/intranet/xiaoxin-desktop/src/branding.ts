/**
 * Host-side Xiaoxin Desktop branding injection (`webserver/index-inject`):
 * injects Qingheng light/dark CSS tokens, window document title (`渝电小信 · 桌面极客版`),
 * and the geometric prism vector favicon without mutating upstream `node_modules`.
 */

import type { Context } from '@deepseek-ai/cordis'
import type {} from '@deepseek-ai/dsh-host-webserver'

/** Default product title shown in browser/Electron window titlebars. */
export const XIAOXIN_DESKTOP_TITLE = '渝电小信 · 桌面极客版'

/** Geometric prism SVG brand mark shared with `dsh-web-intranet`. */
export const XIAOXIN_BRAND_SVG = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96" fill="none">',
  '  <defs>',
  '    <linearGradient id="yx-bg" x1="8" y1="6" x2="88" y2="90" gradientUnits="userSpaceOnUse">',
  '      <stop offset="0%" stop-color="#0EA88D"/>',
  '      <stop offset="50%" stop-color="#006B5B"/>',
  '      <stop offset="100%" stop-color="#003D33"/>',
  '    </linearGradient>',
  '    <linearGradient id="yx-rim" x1="12" y1="6" x2="84" y2="90" gradientUnits="userSpaceOnUse">',
  '      <stop offset="0%" stop-color="#B0FFF0" stop-opacity="0.48"/>',
  '      <stop offset="52%" stop-color="#FFFFFF" stop-opacity="0.10"/>',
  '      <stop offset="100%" stop-color="#002821" stop-opacity="0.35"/>',
  '    </linearGradient>',
  '    <linearGradient id="yx-prism" x1="26" y1="18" x2="70" y2="78" gradientUnits="userSpaceOnUse">',
  '      <stop offset="0%" stop-color="#8DFCE6" stop-opacity="0.26"/>',
  '      <stop offset="100%" stop-color="#00B89C" stop-opacity="0.06"/>',
  '    </linearGradient>',
  '    <linearGradient id="yx-wave" x1="18" y1="48" x2="78" y2="48" gradientUnits="userSpaceOnUse">',
  '      <stop offset="0%" stop-color="#D7FFF6"/>',
  '      <stop offset="48%" stop-color="#FFFFFF"/>',
  '      <stop offset="100%" stop-color="#9BF8E4"/>',
  '    </linearGradient>',
  '  </defs>',
  '  <rect x="4" y="4" width="88" height="88" rx="22" fill="url(#yx-bg)"/>',
  '  <rect x="4.75" y="4.75" width="86.5" height="86.5" rx="21.25" stroke="url(#yx-rim)" stroke-width="1.5"/>',
  '  <polygon points="48,15 76,31.5 76,64.5 48,81 20,64.5 20,31.5" fill="url(#yx-prism)" stroke="#9CF9E6" stroke-opacity="0.34" stroke-width="1.6" stroke-linejoin="round"/>',
  '  <circle cx="48" cy="48" r="22" stroke="#8EF7E2" stroke-opacity="0.22" stroke-width="1.5"/>',
  '  <path d="M19 51H31.5L41.5 27L53.5 68L63 42L68.5 48H77" stroke="url(#yx-wave)" stroke-width="6.2" stroke-linecap="round" stroke-linejoin="round"/>',
  '  <circle cx="19" cy="51" r="4.2" fill="#FFFFFF"/>',
  '  <circle cx="41.5" cy="27" r="3.6" fill="#B8FFF0"/>',
  '  <circle cx="77" cy="48" r="5" fill="#FFFFFF"/>',
  '  <circle cx="77" cy="48" r="8.5" stroke="#9EFBE7" stroke-opacity="0.46" stroke-width="1.8"/>',
  '</svg>',
].join('\n')

/** Base64 data URI for the Xiaoxin brand icon. */
export const XIAOXIN_BRAND_DATA_URI = `data:image/svg+xml;base64,${Buffer.from(XIAOXIN_BRAND_SVG, 'utf8').toString('base64')}`

/** Qingheng light/dark accent CSS tokens aligned with `dsh-web-intranet`. */
export const QINGHENG_THEME_CSS = `
:root {
  --sgcc-green: #006B5B;
  --sgcc-green-hover: #008773;
  --sgcc-green-dark: #004E42;
  --sgcc-green-soft: rgba(0, 107, 91, 0.09);
  --sgcc-green-ring: rgba(0, 107, 91, 0.22);
  --dsh-accent: #006B5B;
}
body[data-ds-dark-theme] {
  --sgcc-green: #2DD4BF;
  --sgcc-green-hover: #5EEAD4;
  --sgcc-green-soft: rgba(45, 212, 191, 0.14);
  --sgcc-green-ring: rgba(45, 212, 191, 0.35);
  --dsh-accent: #2DD4BF;
}
@media (prefers-color-scheme: dark) {
  :root {
    --sgcc-green: #2DD4BF;
    --sgcc-green-hover: #5EEAD4;
    --sgcc-green-soft: rgba(45, 212, 191, 0.14);
    --sgcc-green-ring: rgba(45, 212, 191, 0.35);
    --dsh-accent: #2DD4BF;
  }
}
::selection { background: rgba(0, 107, 91, 0.20); }
*:focus-visible { outline-color: var(--sgcc-green) !important; }
::-webkit-scrollbar { width: 7px; height: 7px; }
::-webkit-scrollbar-thumb { background: rgba(0, 107, 91, 0.24); border-radius: 999px; }
::-webkit-scrollbar-thumb:hover { background: rgba(0, 107, 91, 0.42); }
/* 主页中心品牌标题与徽章收敛为「渝电小信 桌面极客版」（与 dsh-web-intranet 同源） */
[class*="_headline"] {
  column-gap: 12px !important;
}
[class*="_headline"] [class*="_fish"] {
  animation: none !important;
}
[class*="_headline"] > [class*="_titleGroup"] > span:first-child {
  font-size: 0 !important;
  line-height: 0 !important;
}
[class*="_headline"] > [class*="_titleGroup"] > span:first-child::after {
  content: "渝电小信";
  font-size: 27px;
  line-height: 36px;
  font-weight: 650;
  letter-spacing: 0.02em;
  color: var(--dsw-alias-label-primary, #111B19);
}
[class*="_headline"] > [class*="_titleGroup"] > [class*="_previewBadge"] {
  font-size: 0 !important;
  line-height: 0 !important;
  padding: 2px 8px !important;
  background: var(--sgcc-green-soft) !important;
  border: 1px solid var(--sgcc-green-ring) !important;
  color: var(--sgcc-green) !important;
}
[class*="_headline"] > [class*="_titleGroup"] > [class*="_previewBadge"]::after {
  content: "桌面极客版";
  font-size: 12px;
  line-height: 18px;
  font-weight: 600;
  letter-spacing: 0.02em;
  color: var(--sgcc-green);
}
`

/**
 * Subscribe to `webserver/index-inject` so Web/Electron shell HTML carries Qingheng CSS tokens,
 * the Xiaoxin brand title, and the SVG favicon.
 * @param ctx - Host Cordis context.
 * @returns disposer removing the index-inject listener.
 */
export function registerXiaoxinBranding(ctx: Context): () => void {
  const titleLiteral = JSON.stringify(XIAOXIN_DESKTOP_TITLE)
  const logoLiteral = JSON.stringify(XIAOXIN_BRAND_DATA_URI)
  return ctx.on('webserver/index-inject', (table) => {
    table.push({
      kind: 'style',
      text: QINGHENG_THEME_CSS,
    })
    table.push({
      kind: 'script',
      placement: 'head',
      text: `(function(){var t=${titleLiteral};var logo=${logoLiteral};window.__DSH_PRODUCT_NAME__=t;window.__DSH_BRAND_LOGO__=logo;var rewrite=function(){var cur=document.title||'';var next=cur.replace(/(?:DSH\\s*本地构建|DSH\\s*Local\\s*Build|DeepSeek\\s*Harness)/g,t);if(!next)next=t;if(next!==cur)document.title=next;};rewrite();if(typeof MutationObserver!=='undefined'){var bind=function(){var el=document.querySelector('title');if(!el&&document.head){el=document.createElement('title');document.head.appendChild(el);}if(el){rewrite();new MutationObserver(rewrite).observe(el,{childList:true,characterData:true,subtree:true});}};if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',bind,{once:true});else bind();}var links=document.querySelectorAll('link[rel*="icon"]');if(!links.length&&document.head){var lk=document.createElement('link');lk.rel='icon';lk.type='image/svg+xml';lk.href=logo;document.head.appendChild(lk);}else{links.forEach(function(l){l.type='image/svg+xml';if(l.href!==logo)l.href=logo;});}})();`,
    })
  })
}
