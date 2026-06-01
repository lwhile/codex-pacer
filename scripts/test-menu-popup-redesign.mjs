import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'
import assert from 'node:assert/strict'

const repoRoot = dirname(dirname(fileURLToPath(import.meta.url)))
const popupSource = readFileSync(join(repoRoot, 'src/menu-bar-popup/MenuBarPopup.tsx'), 'utf8')
const cssSource = readFileSync(join(repoRoot, 'src/styles.css'), 'utf8')
const i18nSource = readFileSync(join(repoRoot, 'src/app/i18n.ts'), 'utf8')
const apiSource = readFileSync(join(repoRoot, 'src/app/api.ts'), 'utf8')
const rustSource = readFileSync(join(repoRoot, 'src-tauri/src/lib.rs'), 'utf8')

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
