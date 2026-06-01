import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))

const appSource = readFileSync(join(repoRoot, 'src/App.tsx'), 'utf8')
const i18nSource = readFileSync(join(repoRoot, 'src/app/i18n.ts'), 'utf8')
const cssSource = readFileSync(join(repoRoot, 'src/styles.css'), 'utf8')
const settingsSource = readFileSync(join(repoRoot, 'src/components/SettingsPanel.tsx'), 'utf8')
const modelShareChartSource = readFileSync(join(repoRoot, 'src/components/ModelShareChart.tsx'), 'utf8')
const quotaTrendChartSource = readFileSync(join(repoRoot, 'src/components/QuotaTrendChart.tsx'), 'utf8')
const trendChartSource = readFileSync(join(repoRoot, 'src/components/TrendChart.tsx'), 'utf8')
const popupSource = readFileSync(join(repoRoot, 'src/menu-bar-popup/MenuBarPopup.tsx'), 'utf8')

const rootRule = cssRule(':root')

assert.match(
  appSource,
  /<span className="brand-mark" aria-hidden="true">\s*C\s*<\/span>/,
  'dashboard sidebar should keep the compact C brand mark',
)

assert.match(
  cssRule('.brand-mark'),
  /width:\s*34px;[\s\S]*height:\s*34px;[\s\S]*background:\s*var\(--accent-blue\);/,
  'dashboard brand mark should remain small and blue',
)

assert.match(
  appSource,
  /<section className="hero-panel dashboard-toolbar hero-panel-filters hero-panel-filters--controls-only">/,
  'dashboard filters should render inside the compact dashboard toolbar shell',
)

assert.match(
  cssRule('.dashboard-toolbar'),
  /border-radius:\s*var\(--analysis-radius\);[\s\S]*background:[\s\S]*var\(--analysis-surface-strong\)[\s\S]*var\(--analysis-surface\)[\s\S]*box-shadow:\s*var\(--analysis-shadow\);/,
  'dashboard toolbar should use the light analysis surface tokens',
)

assert.match(
  cssRule('.dashboard-toolbar .pill-strip button.active'),
  /color:\s*var\(--text-on-accent\);[\s\S]*background:\s*var\(--accent-blue\);[\s\S]*border-color:\s*var\(--accent-blue\);/,
  'dashboard toolbar selected controls should use the blue active token',
)

assert.match(
  rootRule,
  /--surface-base:\s*#edf2f8;[\s\S]*--surface-panel:\s*rgba\(255,\s*255,\s*255,\s*0\.66\);[\s\S]*--analysis-surface:\s*rgba\(255,\s*255,\s*255,\s*0\.64\);[\s\S]*color-scheme:\s*light;/,
  'dashboard should keep the light surface and analysis token set',
)

assert.doesNotMatch(
  cssSource,
  /color-scheme:\s*dark/,
  'dashboard redesign should not reintroduce a dark color scheme',
)

assert.match(
  rootRule,
  /--chart-axis:\s*#647084;[\s\S]*--chart-grid:\s*rgba\(82,\s*96,\s*126,\s*0\.22\);[\s\S]*--chart-value:\s*var\(--accent-amber\);[\s\S]*--chart-quota:\s*var\(--accent-blue-strong\);[\s\S]*--chart-tooltip-surface:\s*rgba\(255,\s*255,\s*255,\s*0\.96\);/,
  'chart visuals should keep the migrated light chart token set',
)

assert.match(
  trendChartSource,
  /<AreaChart[\s\S]*<Area[\s\S]*stroke="var\(--chart-value\)"[\s\S]*fill="url\(#valueGradient\)"[\s\S]*<Line[\s\S]*stroke="var\(--chart-quota\)"/,
  'overview trend chart should keep the value area plus quota/token line treatment',
)

assert.match(
  quotaTrendChartSource,
  /<ComposedChart[\s\S]*<Area[\s\S]*dataKey="cumulativeApiValueUsd"[\s\S]*stroke="var\(--chart-value\)"[\s\S]*<Line[\s\S]*dataKey="remainingPercent"[\s\S]*stroke="var\(--chart-quota\)"/,
  'live quota chart should keep cumulative value area and remaining quota line tokens',
)

assert.match(
  modelShareChartSource,
  /<Pie[\s\S]*stroke="var\(--chart-pie-stroke\)"[\s\S]*isAnimationActive=\{false\}/,
  'share chart should keep the migrated donut stroke treatment',
)

assert.match(
  cssRule('.share-center'),
  /background:\s*var\(--chart-center-surface\);[\s\S]*box-shadow:\s*0 12px 26px rgba\(64,\s*84,\s*118,\s*0\.12\);/,
  'share chart center label should use the light chart center surface',
)

assert.match(
  cssRule('.metric-card'),
  /border-radius:\s*var\(--analysis-card-radius\);[\s\S]*background:[\s\S]*var\(--analysis-surface-strong\)[\s\S]*var\(--analysis-surface\)[\s\S]*border:\s*1px solid var\(--analysis-line\);/,
  'overview metric cards should use the compact light analysis card treatment',
)

assert.match(
  cssRule('.overview-grid .chart-shell'),
  /border-radius:\s*var\(--analysis-radius\);[\s\S]*background:[\s\S]*rgba\(255,\s*255,\s*255,\s*0\.9\)[\s\S]*var\(--analysis-surface\)[\s\S]*border-color:\s*var\(--analysis-line\);/,
  'overview chart panels should use the light dashboard panel treatment',
)

assert.match(
  appSource,
  /aria-pressed=\{conversation\.rootSessionId === selectedRootSessionId\}[\s\S]*className=\{`conversation-card \$\{[\s\S]*conversation\.rootSessionId === selectedRootSessionId \? 'active' : ''/,
  'conversation cards should expose selected state through aria-pressed and the active class',
)

assert.match(
  cssRule('.conversation-list'),
  /max-height:\s*min\(72vh,\s*920px\);[\s\S]*overflow:\s*auto;[\s\S]*scrollbar-gutter:\s*stable;/,
  'conversation list should keep bounded scrolling with stable scrollbar space',
)

assert.match(
  cssRule('.conversation-card'),
  /overflow:\s*hidden;[\s\S]*border-radius:\s*var\(--analysis-card-radius\);[\s\S]*box-shadow:\s*inset 0 1px 0 var\(--glass-highlight\);/,
  'conversation cards should keep the compact clipped light-card styling',
)

assert.match(
  cssRule('.conversation-card.active'),
  /rgba\(47,\s*115,\s*246,\s*0\.16\)[\s\S]*border-color:\s*var\(--line-strong\);[\s\S]*color:\s*var\(--text-strong\);/,
  'selected conversation card should keep the blue-tinted active state',
)

assert.match(
  cssRule('.conversation-card.active::before'),
  /width:\s*4px;[\s\S]*background:\s*linear-gradient\(180deg,\s*var\(--accent-blue\),\s*var\(--accent-amber\)\);/,
  'selected conversation card should keep the left accent rail',
)

assert.match(
  cssRule('.conversation-card h4'),
  /-webkit-line-clamp:\s*2;[\s\S]*overflow:\s*hidden;[\s\S]*overflow-wrap:\s*anywhere;/,
  'conversation titles should clamp and wrap safely instead of overflowing',
)

assert.match(
  cssSource,
  /\.token-row span,\s*\.meta-row span\s*\{[\s\S]*?overflow:\s*hidden;[\s\S]*?text-overflow:\s*ellipsis;[\s\S]*?white-space:\s*nowrap;[\s\S]*?\}/,
  'conversation token and metadata rows should ellipsize overflow text',
)

assert.match(
  settingsSource,
  /<div className="modal-panel settings-modal-panel"[\s\S]*<div className="settings-sections">[\s\S]*<section className="settings-section">/,
  'settings should render as the migrated light settings modal with sections',
)

assert.match(
  settingsSource,
  /<div className="field popup-module-editor">[\s\S]*popupModuleOptions\.map/,
  'settings modal should keep the tray popup module editor in the light settings surface',
)

assert.match(
  cssRule('.modal-backdrop'),
  /background:\s*rgba\(226,\s*233,\s*244,\s*0\.62\);[\s\S]*backdrop-filter:\s*blur\(14px\) saturate\(1\.08\);/,
  'settings backdrop should remain a light blurred overlay',
)

assert.match(
  cssRule('.settings-modal-panel'),
  /width:\s*min\(860px,\s*calc\(100vw - 32px\)\);[\s\S]*border-radius:\s*24px;[\s\S]*max-height:\s*min\(90vh,\s*940px\);/,
  'settings panel should keep the migrated light modal dimensions',
)

assert.match(
  cssRule('.settings-section'),
  /border-radius:\s*var\(--analysis-radius\);[\s\S]*background:[\s\S]*var\(--analysis-surface-strong\)[\s\S]*var\(--analysis-surface-soft\)[\s\S]*box-shadow:\s*var\(--analysis-shadow\);/,
  'settings sections should use the light dashboard analysis tokens',
)

assert.match(
  i18nSource,
  /appSettings:\s*'应用设置'[\s\S]*syncAndSubscriptionProfile:\s*'同步与订阅配置'[\s\S]*showApiValue:\s*'显示等价价值'[\s\S]*popupModules:\s*'弹窗附加模块'/,
  'Chinese settings copy should keep the cleaned-up settings and API value terminology',
)

assert.doesNotMatch(
  i18nSource,
  /API 成本|显示成本|成本价值/,
  'Chinese settings copy should not regress to cost wording for API value controls',
)

assert.match(
  popupSource,
  /<div className="menu-popup-shell">/,
  'menu popup should keep a shell for scoped popup styles',
)

assert.match(
  cssRule('.menu-popup-shell'),
  /--popup-surface:[\s\S]*--popup-accent:[\s\S]*--popup-fill:[\s\S]*background:/,
  'popup palette should remain scoped to the popup shell',
)

assert.doesNotMatch(
  rootRule,
  /--popup-/,
  'popup visual tokens should not leak into root dashboard tokens',
)

assert.match(
  cssRule('.popup-brand-mark'),
  /background:\s*var\(--popup-accent\);/,
  'popup brand mark should consume the scoped popup accent token',
)

assert.match(
  cssRule('.popup-progress-fill'),
  /background:\s*linear-gradient\(90deg,\s*var\(--popup-fill\),\s*#db9a6f\);/,
  'popup progress fill should consume the scoped popup fill token',
)

function cssRule(selector) {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  const match = cssSource.match(new RegExp(`(?:^|\\n)\\s*${escapedSelector}\\s*\\{[\\s\\S]*?\\}`))
  assert.ok(match, `expected CSS rule for ${selector}`)
  return match[0]
}
