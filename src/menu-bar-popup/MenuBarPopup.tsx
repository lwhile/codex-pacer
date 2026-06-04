import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { isTauri } from '@tauri-apps/api/core'
import { listen } from '@tauri-apps/api/event'
import { ChartNoAxesCombined, Power, RefreshCw, Settings2 } from 'lucide-react'

import { getMenuBarPopupSnapshot, handleMenuBarPopupAction, resizeMenuBarPopup } from '../app/api'
import {
  formatCompactDateTime,
  formatDateTime,
  formatPercent,
  formatRelative,
  formatRemainingDuration,
  formatTokenCount,
  formatUsd,
} from '../app/format'
import type {
  MenuBarPopupModuleId,
  MenuBarPopupQuotaSnapshot,
  MenuBarPopupSnapshot,
  MenuBarPopupSuggestedSpeed,
  QuotaChartMeasure,
} from '../app/types'
import type { TranslationSet } from '../app/i18n'
import { useI18n } from '../app/useI18n'
import { PopupSevenDayUsageChart } from '../components/PopupSevenDayUsageChart'

const POPUP_SHADOW_MARGIN = 6
const POPUP_RESIZE_PADDING = POPUP_SHADOW_MARGIN * 2
const PACE_TOLERANCE_PERCENT = 10

type PaceStatus = MenuBarPopupSuggestedSpeed['status']

interface PopupDetailRow {
  id: string
  label: string
  value: string
  note?: string | null
  tone?: 'default' | 'warning'
}

function computeRemainingTimePercent(resetsAt: string | null, windowStart: string | null) {
  if (!resetsAt || !windowStart) return null

  const resetTimestamp = new Date(resetsAt).getTime()
  const startTimestamp = new Date(windowStart).getTime()
  const nowTimestamp = Date.now()
  if (!Number.isFinite(resetTimestamp) || !Number.isFinite(startTimestamp) || resetTimestamp <= startTimestamp) {
    return null
  }

  const total = resetTimestamp - startTimestamp
  const remaining = resetTimestamp - nowTimestamp
  return clampPercent(Math.round((remaining / total) * 100))
}

function computeQuotaPaceStatus(quota: MenuBarPopupQuotaSnapshot | null): PaceStatus | null {
  if (!quota) return null

  const remainingTimePercent = computeRemainingTimePercent(quota.resetsAt, quota.windowStart)
  if (remainingTimePercent === null) return null

  const elapsedTimePercent = clampPercent(100 - remainingTimePercent)
  const usedPercent = clampPercent(quota.usedPercent)
  if (usedPercent > elapsedTimePercent + PACE_TOLERANCE_PERCENT) return 'fast'
  if (usedPercent < elapsedTimePercent - PACE_TOLERANCE_PERCENT) return 'slow'
  return 'healthy'
}

function clampPercent(value: number) {
  return Math.max(0, Math.min(100, Math.round(value)))
}

function popupQuotaChartAriaLabel(measure: QuotaChartMeasure, t: TranslationSet) {
  return measure === 'used_percent' ? t.popup.sevenDayQuotaUsageChart : t.popup.sevenDayRemainingQuotaChart
}

function measuredPopupHeight(panel: HTMLElement) {
  const panelHeight = Math.max(panel.scrollHeight, panel.getBoundingClientRect().height)
  return Math.ceil(panelHeight + POPUP_RESIZE_PADDING)
}

function detailRowsForSnapshot(
  snapshot: MenuBarPopupSnapshot,
  t: TranslationSet,
  language: 'zh-CN' | 'en',
  refreshError: string | null,
) {
  const rows: PopupDetailRow[] = []

  if (refreshError) {
    rows.push({
      id: 'refresh_error',
      label: t.popup.refreshFailedLabel,
      value: t.popup.refreshFailedValue,
      note: refreshError,
      tone: 'warning',
    })
  }

  if (snapshot.showResetTimeline) {
    rows.push(
      {
        id: 'reset_5h',
        label: t.popup.resetTimeline5h,
        value: snapshot.quota5h?.resetsAt ? formatCompactDateTime(snapshot.quota5h.resetsAt, language) : t.common.noData,
      },
      {
        id: 'reset_7d',
        label: t.popup.resetTimeline7d,
        value: snapshot.quota7d?.resetsAt ? formatCompactDateTime(snapshot.quota7d.resetsAt, language) : t.common.noData,
      },
    )
  }

  const descriptors: Record<MenuBarPopupModuleId, PopupDetailRow | null> = {
    api_value: null,
    token_count: null,
    scan_freshness: {
      id: 'scan_freshness',
      label: t.popup.modules.scanFreshness,
      value: formatRelative(snapshot.lastScanCompletedAt, language),
      note: snapshot.lastScanCompletedAt ? formatDateTime(snapshot.lastScanCompletedAt, language) : t.common.noData,
    },
    live_quota_freshness: {
      id: 'live_quota_freshness',
      label: t.popup.modules.liveQuotaFreshness,
      value: formatRelative(snapshot.liveQuotaFetchedAt, language),
      note: snapshot.liveQuotaFetchedAt ? formatDateTime(snapshot.liveQuotaFetchedAt, language) : t.common.noData,
    },
    payoff_ratio: {
      id: 'payoff_ratio',
      label: t.popup.modules.payoffRatio,
      value: formatPercent(snapshot.payoffRatio, language),
      note: t.metrics.payoffRatio,
    },
    conversation_count: {
      id: 'conversation_count',
      label: t.popup.modules.conversationCount,
      value: String(snapshot.conversationCountSelectedBucket),
      note: t.buckets[snapshot.selectedBucket],
    },
  }

  for (const moduleId of snapshot.visibleModules) {
    const row = descriptors[moduleId]
    if (row) rows.push(row)
  }

  return rows
}

export function MenuBarPopup() {
  const { language, setLanguage, t } = useI18n()
  const panelRef = useRef<HTMLDivElement | null>(null)
  const lastMeasuredHeightRef = useRef<number | null>(null)
  const resizeFrameRef = useRef(0)
  const [snapshot, setSnapshot] = useState<MenuBarPopupSnapshot | null>(null)
  const [loading, setLoading] = useState(true)
  const [refreshing, setRefreshing] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const loadSnapshot = useCallback(async (forceRefresh = false) => {
    if (forceRefresh) {
      setRefreshing(true)
    } else {
      setLoading(true)
    }

    try {
      const nextSnapshot = await getMenuBarPopupSnapshot(forceRefresh)
      setSnapshot(nextSnapshot)
      setError(null)
    } catch (loadError) {
      setError(String(loadError))
    } finally {
      setLoading(false)
      setRefreshing(false)
    }
  }, [])

  useEffect(() => {
    void loadSnapshot(false)
  }, [loadSnapshot])

  useEffect(() => {
    const intervalSeconds = snapshot?.refreshIntervalSeconds ?? 300
    const interval = window.setInterval(() => {
      void loadSnapshot(false)
    }, Math.max(60000, intervalSeconds * 1000))

    return () => window.clearInterval(interval)
  }, [loadSnapshot, snapshot?.refreshIntervalSeconds])

  const schedulePopupResize = useCallback(() => {
    if (!isTauri()) return

    window.cancelAnimationFrame(resizeFrameRef.current)
    resizeFrameRef.current = window.requestAnimationFrame(() => {
      const panel = panelRef.current
      if (!panel) return

      const nextHeight = measuredPopupHeight(panel)
      if (Math.abs((lastMeasuredHeightRef.current ?? 0) - nextHeight) < 2) return

      lastMeasuredHeightRef.current = nextHeight
      void resizeMenuBarPopup(nextHeight).catch(() => {})
    })
  }, [])

  useEffect(() => {
    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        void handleMenuBarPopupAction('hide')
      }
    }

    window.addEventListener('keydown', handleEscape)
    return () => window.removeEventListener('keydown', handleEscape)
  }, [])

  useEffect(() => {
    if (!isTauri()) return

    let refreshDispose: (() => void) | undefined
    let languageDispose: (() => void) | undefined
    const resizeObserver = new ResizeObserver(() => {
      schedulePopupResize()
    })

    if (panelRef.current) {
      resizeObserver.observe(panelRef.current)
    }
    window.addEventListener('resize', schedulePopupResize)
    schedulePopupResize()

    void listen('codex-counter://menu-bar-popup-refresh', () => {
      void loadSnapshot(false)
    }).then((unlisten) => {
      refreshDispose = unlisten
    })

    void listen<{ language?: 'zh-CN' | 'en' }>('codex-counter://language-changed', (event) => {
      if (event.payload?.language) {
        setLanguage(event.payload.language)
      }
    }).then((unlisten) => {
      languageDispose = unlisten
    })

    return () => {
      window.cancelAnimationFrame(resizeFrameRef.current)
      window.removeEventListener('resize', schedulePopupResize)
      resizeObserver.disconnect()
      refreshDispose?.()
      languageDispose?.()
    }
  }, [loadSnapshot, schedulePopupResize, setLanguage])

  const shouldShowSnapshot = snapshot !== null
  const detailRows = useMemo(
    () => (snapshot ? detailRowsForSnapshot(snapshot, t, language, error) : []),
    [error, language, snapshot, t],
  )
  const visibleModuleSignature = snapshot?.visibleModules.join('|') ?? ''

  useEffect(() => {
    schedulePopupResize()
  }, [
    error,
    language,
    loading,
    schedulePopupResize,
    snapshot?.showActions,
    snapshot?.showResetTimeline,
    visibleModuleSignature,
  ])

  return (
    <div className="menu-popup-shell">
      <div className="menu-popup-panel" ref={panelRef}>
        <header className="menu-popup-header">
          <div className="popup-brand">
            <span className="popup-brand-mark" aria-hidden="true">
              C
            </span>
            <div>
              <strong>{t.appSubtitle}</strong>
              <span>{shouldShowSnapshot ? t.popup.updated(formatRelative(snapshot.fetchedAt, language)) : t.popup.title}</span>
            </div>
          </div>
          <div className="popup-header-actions">
            <button
              aria-label={t.popup.actions.openDashboard}
              className="popup-icon-button"
              onClick={() => void handleMenuBarPopupAction('open_dashboard')}
              type="button"
            >
              <ChartNoAxesCombined size={16} />
            </button>
            <button
              aria-label={t.popup.actions.refresh}
              className="popup-icon-button"
              onClick={() => void loadSnapshot(true)}
              type="button"
            >
              <RefreshCw className={refreshing ? 'spinning' : ''} size={16} />
            </button>
          </div>
        </header>

        {shouldShowSnapshot ? (
          <>
            <div className="popup-divider" />
            <PopupQuotaSection
              label={t.popup.quota.fiveHour}
              language={language}
              paceStatus={computeQuotaPaceStatus(snapshot.quota5h)}
              quota={snapshot.quota5h}
              t={t}
            />
            <PopupQuotaSection
              label={t.popup.quota.sevenDay}
              language={language}
              paceStatus={snapshot.suggestedSpeed7d?.status ?? computeQuotaPaceStatus(snapshot.quota7d)}
              quota={snapshot.quota7d}
              t={t}
            />
            <div className="popup-divider" />
            <PopupSevenDayUsageChart
              ariaLabel={popupQuotaChartAriaLabel(snapshot.menuBarPopupQuotaChartMeasure, t)}
              className="popup-trend-band"
              compact
              data={snapshot.quotaTrend7d}
              fetchedAt={snapshot.liveQuotaFetchedAt ?? snapshot.fetchedAt}
              measure={snapshot.menuBarPopupQuotaChartMeasure}
              quota={snapshot.quota7d}
            />
            <div className="popup-divider" />
            <PopupValueSection snapshot={snapshot} language={language} t={t} />
            <PopupDetailRows rows={detailRows} />
            {snapshot.showActions ? <PopupActionList onRefresh={() => void loadSnapshot(true)} t={t} /> : null}
          </>
        ) : loading ? (
          <div className="popup-empty-state">{t.popup.loading}</div>
        ) : error ? (
          <div className="popup-empty-state">
            <strong>{t.popup.failedTitle}</strong>
            <p>{error}</p>
          </div>
        ) : null}
      </div>
    </div>
  )
}

function PopupQuotaSection({
  label,
  language,
  paceStatus,
  quota,
  t,
}: {
  label: string
  language: 'zh-CN' | 'en'
  paceStatus: PaceStatus | null
  quota: MenuBarPopupQuotaSnapshot | null
  t: TranslationSet
}) {
  const usedPercent = quota ? clampPercent(quota.usedPercent) : 0
  const usedLabel = t.popup.quota.used(`${usedPercent}%`)
  const resetLabel = quota?.resetsAt ? t.popup.resetIn(formatRemainingDuration(quota.resetsAt, language)) : t.popup.quota.noReset
  const paceLabel = paceStatus ? t.popup.speedStatus[paceStatus] : t.popup.quota.noPace

  return (
    <section className="popup-quota-section">
      <div className="popup-section-heading">
        <h2>{label}</h2>
        <span>{quota ? resetLabel : t.popup.quota.noData}</span>
      </div>
      <div
        aria-label={`${label}: ${quota ? usedLabel : t.popup.quota.noData}`}
        aria-valuemax={100}
        aria-valuemin={0}
        aria-valuenow={usedPercent}
        className={`popup-progress-track${quota ? '' : ' popup-progress-track--empty'}`}
        role="meter"
      >
        <span className="popup-progress-fill" style={{ width: `${quota ? usedPercent : 0}%` }} />
      </div>
      <div className="popup-quota-meta">
        <strong>{quota ? usedLabel : t.popup.quota.noData}</strong>
        <span>{quota ? t.popup.quota.pace(paceLabel) : t.popup.quota.emptyHint}</span>
      </div>
    </section>
  )
}

function PopupValueSection({
  snapshot,
  language,
  t,
}: {
  snapshot: MenuBarPopupSnapshot
  language: 'zh-CN' | 'en'
  t: TranslationSet
}) {
  return (
    <section className="popup-value-section">
      <div className="popup-section-heading">
        <h2>{t.popup.value.title}</h2>
        <span>{t.popup.value.rangeLabel(t.buckets[snapshot.selectedBucket])}</span>
      </div>
      <div className="popup-value-main">
        <strong>{formatUsd(snapshot.apiValueSelectedBucket, language)}</strong>
        <span>
          {formatTokenCount(snapshot.totalTokensSelectedBucket, language)} {t.common.tokens}
        </span>
      </div>
      <p className="popup-value-note">{t.popup.value.payoff(formatPercent(snapshot.payoffRatio, language))}</p>
    </section>
  )
}

function PopupDetailRows({ rows }: { rows: PopupDetailRow[] }) {
  if (rows.length === 0) return null

  return (
    <>
      <div className="popup-divider" />
      <section className="popup-detail-list">
        {rows.map((row) => (
          <div className={`popup-detail-row popup-detail-row--${row.tone ?? 'default'}`} key={row.id}>
            <span>{row.label}</span>
            <strong title={row.note ?? row.value}>{row.value}</strong>
          </div>
        ))}
      </section>
    </>
  )
}

function PopupActionList({ onRefresh, t }: { onRefresh: () => void; t: TranslationSet }) {
  return (
    <>
      <div className="popup-divider" />
      <nav aria-label={t.popup.actions.label} className="popup-action-list">
        <button className="popup-action-item" onClick={() => void handleMenuBarPopupAction('open_dashboard')} type="button">
          <ChartNoAxesCombined size={17} />
          <span>{t.popup.actions.openDashboard}</span>
        </button>
        <button className="popup-action-item" onClick={onRefresh} type="button">
          <RefreshCw size={17} />
          <span>{t.popup.actions.refresh}</span>
        </button>
        <button className="popup-action-item" onClick={() => void handleMenuBarPopupAction('open_settings')} type="button">
          <Settings2 size={17} />
          <span>{t.popup.actions.settings}</span>
        </button>
        <button className="popup-action-item" onClick={() => void handleMenuBarPopupAction('quit')} type="button">
          <Power size={17} />
          <span>{t.popup.actions.quit}</span>
        </button>
      </nav>
    </>
  )
}
