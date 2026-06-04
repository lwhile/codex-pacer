import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const popupSource = readFileSync(join(repoRoot, 'src/menu-bar-popup/MenuBarPopup.tsx'), 'utf8')
const popupChartSource = readFileSync(join(repoRoot, 'src/components/PopupSevenDayUsageChart.tsx'), 'utf8')
const mainSource = readFileSync(join(repoRoot, 'src/main.tsx'), 'utf8')
const cssSource = readFileSync(join(repoRoot, 'src/styles.css'), 'utf8')
const i18nSource = readFileSync(join(repoRoot, 'src/app/i18n.ts'), 'utf8')
const apiSource = readFileSync(join(repoRoot, 'src/app/api.ts'), 'utf8')
const rustSource = readFileSync(join(repoRoot, 'src-tauri/src/lib.rs'), 'utf8')
const cargoTomlSource = readFileSync(join(repoRoot, 'src-tauri/Cargo.toml'), 'utf8')
const tauriConfigSource = readFileSync(join(repoRoot, 'src-tauri/tauri.conf.json'), 'utf8')

const popupShellMatch = cssSource.match(/\.menu-popup-shell\s*\{([\s\S]*?)\n\}/)
assert.ok(popupShellMatch, 'menu bar popup should define a shell style block')
const popupShellCss = popupShellMatch[1]

assert.doesNotMatch(
  popupSource,
  /QuotaRingCard/,
  'menu bar popup should no longer present quota as ring cards',
)

assert.match(
  popupSource,
  /function PopupQuotaSection[\s\S]*usedPercent[\s\S]*className="popup-progress-fill"/,
  'menu bar popup should present quota usage as horizontal used-percent progress',
)

assert.match(
  popupSource,
  /const shouldShowSnapshot = snapshot !== null[\s\S]*shouldShowSnapshot \? \(/,
  'menu bar popup should keep rendering prior snapshot data when refresh fails',
)

assert.match(
  popupSource,
  /<PopupSevenDayUsageChart[\s\S]*className="popup-trend-band"/,
  'menu bar popup should keep the 7-day chart as a compact trend band',
)

assert.doesNotMatch(
  popupChartSource,
  /currentValueLabel|currentValueBadgePlacement|popup-seven-day-speed-badge/,
  'popup quota chart should not render a floating current-percent badge in either quota measure',
)

assert.doesNotMatch(
  cssSource,
  /\.popup-seven-day-speed-badge/,
  'popup quota chart styles should not keep unused current-percent badge rules',
)

assert.match(
  popupSource,
  /function PopupValueSection[\s\S]*t\.popup\.value\.title[\s\S]*formatUsd/,
  'menu bar popup should label API-equivalent value as Value, not Cost',
)

assert.match(
  popupSource,
  /function PopupActionList[\s\S]*handleMenuBarPopupAction\('quit'\)/,
  'menu bar popup should expose Quit as a direct menu-style action',
)

assert.match(
  cssSource,
  /\.menu-popup-shell\s*\{[\s\S]*--popup-surface:[\s\S]*--popup-accent:/,
  'light glass popup tokens should be scoped to the popup shell',
)

assert.match(
  mainSource,
  /document\.documentElement\.dataset\.surface = 'menu-bar-popup'/,
  'menu bar popup should mark its surface before rendering so root backgrounds can be transparent',
)

assert.match(
  cssSource,
  /html\[data-surface='menu-bar-popup'\][\s\S]*background: transparent;/,
  'menu bar popup should clear global root backgrounds only for the popup surface',
)

assert.match(
  popupShellCss,
  /--popup-panel-width:\s*404px;/,
  'menu bar popup should preserve the previous inner panel width',
)

assert.match(
  popupShellCss,
  /--popup-shadow-margin:\s*6px;/,
  'menu bar popup should keep only a small transparent margin for the panel shadow',
)

assert.match(
  popupShellCss,
  /padding:\s*var\(--popup-shadow-margin\);/,
  'menu bar popup shell padding should only reserve transparent shadow margin',
)

assert.match(
  popupShellCss,
  /background:\s*transparent;/,
  'menu bar popup shell should not paint the old purple outer background',
)

assert.doesNotMatch(
  popupShellCss,
  /rgba\(120,\s*96,\s*210|rgba\(89,\s*98,\s*232|rgba\(52,\s*59,\s*208|linear-gradient\(145deg/,
  'menu bar popup shell should no longer contain the purple outer gradient',
)

assert.match(
  cssSource,
  /\.menu-popup-panel\s*\{[\s\S]*width:\s*min\(100%, var\(--popup-panel-width\)\);/,
  'menu bar popup panel width should be tied to the preserved visual panel width',
)

assert.match(
  popupSource,
  /const POPUP_SHADOW_MARGIN = 6[\s\S]*const POPUP_RESIZE_PADDING = POPUP_SHADOW_MARGIN \* 2/,
  'menu bar popup height measurement should only add transparent shadow margin',
)

assert.match(
  cssSource,
  /\.popup-action-list\s*\{[\s\S]*?\}[\s\S]*\.popup-action-item\s*\{/,
  'popup actions should render as menu rows rather than a button stack',
)

assert.match(
  i18nSource,
  /value:\s*\{[\s\S]*title:\s*'等价价值'[\s\S]*title:\s*'Value'/,
  'popup copy should use localized Value terminology',
)

assert.match(
  apiSource,
  /export type MenuBarPopupAction = [^\n]*'quit'/,
  'frontend popup action type should include quit',
)

assert.match(
  rustSource,
  /"quit"\s*=>\s*\{[\s\S]*app\.exit\(0\);[\s\S]*Ok\(true\)[\s\S]*\}/,
  'backend popup action handler should quit the app directly',
)

assert.match(
  rustSource,
  /const MENU_BAR_POPUP_SHADOW_MARGIN: f64 = 6\.0;[\s\S]*const MENU_BAR_POPUP_PANEL_WIDTH: f64 = 404\.0;[\s\S]*const MENU_BAR_POPUP_WIDTH: f64 =\s*MENU_BAR_POPUP_PANEL_WIDTH \+ \(MENU_BAR_POPUP_SHADOW_MARGIN \* 2\.0\);/,
  'menu bar popup native window width should be the preserved panel width plus transparent shadow margin',
)

assert.match(
  rustSource,
  /\.transparent\(true\)[\s\S]*\.shadow\(false\)/,
  'menu bar popup native window should be transparent and avoid rectangular native shadows',
)

assert.match(
  cargoTomlSource,
  /tauri = \{ version = "2\.10\.3", features = \["tray-icon", "macos-private-api"\] \}/,
  'menu bar popup transparency should compile on macOS by enabling Tauri macos-private-api',
)

assert.match(
  tauriConfigSource,
  /"macOSPrivateApi": true/,
  'Tauri app config should opt into macOS transparent-window support',
)

assert.doesNotMatch(
  rustSource,
  /\.shadow\(true\)/,
  'menu bar popup should not use native rectangular shadows after switching to a transparent window',
)
