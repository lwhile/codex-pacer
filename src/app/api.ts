import { invoke, isTauri } from '@tauri-apps/api/core'

import type {
  ConversationFilters,
  ConversationListItem,
  EditableSyncSettings,
  LiveRateLimitSnapshot,
  MenuBarPopupSnapshot,
  OverviewBucket,
  OverviewResponse,
  QuotaTrendPoint,
  RateLimitWindowSnapshot,
  SubscriptionProfile,
  SyncSettings,
} from './types'

export const USAGE_BUCKETS: OverviewBucket[] = [
  'five_hour',
  'day',
  'seven_day',
  'week',
  'subscription_month',
  'month',
  'year',
  'custom',
  'total',
]

interface UsageWindowSelection {
  bucket: OverviewBucket
  anchor?: string | null
  customStart?: string | null
  customEnd?: string | null
  search?: string | null
  liveWindowOffset?: number | null
}

export interface UsageWindowQuery {
  bucket: OverviewBucket
  anchor: string | null
  customStart: string | null
  customEnd: string | null
  search: string | null
  liveWindowOffset: number
  queryKey: string
  isLiveBucket: boolean
  isCurrentLiveWindow: boolean
}

export function isLiveUsageBucket(bucket: OverviewBucket) {
  return bucket === 'five_hour' || bucket === 'seven_day'
}

export function bucketUsesAnchorInput(bucket: OverviewBucket) {
  return !isLiveUsageBucket(bucket) && bucket !== 'custom' && bucket !== 'total'
}

export function resolveUsageWindowQuery(selection: UsageWindowSelection): UsageWindowQuery {
  const isLiveBucket = isLiveUsageBucket(selection.bucket)
  const liveWindowOffset = isLiveBucket ? Math.max(0, selection.liveWindowOffset ?? 0) : 0
  const anchor = bucketUsesAnchorInput(selection.bucket) ? selection.anchor ?? null : null
  const customStart = selection.bucket === 'custom' ? selection.customStart ?? null : null
  const customEnd = selection.bucket === 'custom' ? selection.customEnd ?? null : null
  const search = selection.search ?? null

  return {
    bucket: selection.bucket,
    anchor,
    customStart,
    customEnd,
    search,
    liveWindowOffset,
    queryKey: [
      selection.bucket,
      anchor ?? '',
      customStart ?? '',
      customEnd ?? '',
      search ?? '',
      String(liveWindowOffset),
    ].join('::'),
    isLiveBucket,
    isCurrentLiveWindow: isLiveBucket && liveWindowOffset === 0,
  }
}

export function selectUsageRateLimitWindow(
  liveRateLimits: LiveRateLimitSnapshot | null,
  bucket: OverviewBucket,
): RateLimitWindowSnapshot | null {
  if (!liveRateLimits) return null
  if (bucket === 'five_hour') return liveRateLimits.primary
  if (bucket === 'seven_day') return liveRateLimits.secondary
  return null
}

function usageWindowCommandArgs(query: UsageWindowQuery) {
  return {
    bucket: query.bucket,
    anchor: query.anchor,
    customStart: query.customStart,
    customEnd: query.customEnd,
    liveWindowOffset: query.liveWindowOffset,
  }
}

function nowIso() {
  return new Date().toISOString()
}

function createMockSyncSettings(): SyncSettings {
  return {
    codexHome: null,
    autoScanEnabled: false,
    autoScanIntervalMinutes: 5,
    liveQuotaRefreshIntervalSeconds: 300,
    hideDockIconWhenMenuBarVisible: false,
    showMenuBarLogo: true,
    showMenuBarDailyApiValue: true,
    showMenuBarLiveQuotaPercent: false,
    menuBarLiveQuotaMetric: 'remaining_percent',
    menuBarLiveQuotaBucket: 'five_hour',
    menuBarBucket: 'day',
    menuBarSpeedShowEmoji: true,
    menuBarSpeedFastThresholdPercent: 85,
    menuBarSpeedSlowThresholdPercent: 115,
    menuBarSpeedHealthyEmoji: '🟢',
    menuBarSpeedFastEmoji: '🔥',
    menuBarSpeedSlowEmoji: '🐢',
    menuBarPopupEnabled: true,
    menuBarPopupQuotaChartMeasure: 'remaining_percent',
    menuBarPopupModules: ['api_value', 'scan_freshness'],
    menuBarPopupShowResetTimeline: true,
    menuBarPopupShowActions: true,
    lastScanStartedAt: null,
    lastScanCompletedAt: null,
    updatedAt: nowIso(),
  }
}

function createMockSubscriptionProfile(): SubscriptionProfile {
  return {
    planType: 'plus',
    currency: 'USD',
    monthlyPrice: 20,
    billingAnchorDay: 1,
    updatedAt: nowIso(),
  }
}

function createMockLiveRateLimits(): LiveRateLimitSnapshot {
  return {
    limitId: null,
    limitName: null,
    planType: null,
    primary: null,
    secondary: null,
    fetchedAt: nowIso(),
  }
}

function localDateStartIso(value: string | null | undefined) {
  const fallback = todayInputValue()
  return new Date(`${value ?? fallback}T00:00:00`).toISOString()
}

function localDateExclusiveEndIso(value: string | null | undefined) {
  const fallback = todayInputValue()
  const date = new Date(`${value ?? fallback}T00:00:00`)
  date.setDate(date.getDate() + 1)
  return date.toISOString()
}

function todayInputValue() {
  return new Date().toISOString().slice(0, 10)
}

function createMockOverview(
  bucket: OverviewBucket,
  anchor?: string | null,
  customStart?: string | null,
  customEnd?: string | null,
): OverviewResponse {
  const timestamp = nowIso()
  const resolvedAnchor =
    bucket === 'custom'
      ? customStart ?? timestamp.slice(0, 10)
      : bucketUsesAnchorInput(bucket)
        ? anchor ?? timestamp.slice(0, 10)
        : timestamp.slice(0, 10)
  return {
    bucket,
    anchor: resolvedAnchor,
    windowStart: bucket === 'custom' ? localDateStartIso(customStart) : timestamp,
    windowEnd: bucket === 'custom' ? localDateExclusiveEndIso(customEnd ?? customStart) : timestamp,
    liveWindowOffset: 0,
    liveWindowCount: 0,
    stats: {
      apiValueUsd: 0,
      subscriptionCostUsd: 0,
      payoffRatio: 0,
      totalTokens: 0,
      conversationCount: 0,
    },
    trend: [],
    quotaTrend: [],
    modelShares: [],
    compositionShares: [],
    liveRateLimits: createMockLiveRateLimits(),
  }
}

function createMockQuotaTrend7d(windowStart: string, fetchedAt: string): QuotaTrendPoint[] {
  const startTime = new Date(windowStart).getTime()
  const fetchedTime = new Date(fetchedAt).getTime()
  const step = 24 * 60 * 60 * 1000
  const remaining = [100, 93, 86, 79, 72, 68]

  return remaining.map((remainingPercent, index) => {
    const timestamp = new Date(Math.min(startTime + index * step, fetchedTime)).toISOString()
    const usedPercent = 100 - remainingPercent

    return {
      label: timestamp,
      timestamp,
      apiValueUsd: 0,
      cumulativeApiValueUsd: 0,
      totalTokens: 0,
      cumulativeTokens: 0,
      remainingPercent,
      usedPercent,
    }
  })
}

function createMockMenuBarPopupSnapshot(): MenuBarPopupSnapshot {
  const fetchedAt = nowIso()
  const quota7dWindowStart = new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString()
  return {
    fetchedAt,
    refreshIntervalSeconds: 300,
    selectedBucket: 'day',
    quota5h: {
      usedPercent: 58,
      remainingPercent: 42,
      windowDurationMins: 300,
      resetsAt: new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString(),
      windowStart: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString(),
    },
    quota7d: {
      usedPercent: 32,
      remainingPercent: 68,
      windowDurationMins: 7 * 24 * 60,
      resetsAt: new Date(Date.now() + 4 * 24 * 60 * 60 * 1000).toISOString(),
      windowStart: quota7dWindowStart,
    },
    quotaTrend7d: createMockQuotaTrend7d(quota7dWindowStart, fetchedAt),
    suggestedSpeed7d: {
      percent: 82,
      displayValue: '82%',
      emoji: '🔥',
      status: 'fast',
      remainingTimePercent: 83,
      remainingPercent: 68,
    },
    speedFastThresholdPercent: 85,
    speedSlowThresholdPercent: 115,
    apiValueSelectedBucket: 14.3,
    totalTokensSelectedBucket: 182_400,
    conversationCountSelectedBucket: 9,
    payoffRatio: 0.71,
    lastScanCompletedAt: fetchedAt,
    liveQuotaFetchedAt: fetchedAt,
    menuBarPopupQuotaChartMeasure: 'remaining_percent',
    visibleModules: ['api_value', 'scan_freshness'],
    showResetTimeline: true,
    showActions: true,
  }
}

async function invokeOrMock<T>(
  command: string,
  args: Record<string, unknown>,
  mockFactory: () => T | Promise<T>,
): Promise<T> {
  if (isTauri()) {
    return invoke<T>(command, args)
  }
  return mockFactory()
}

export async function scanCodexUsage(codexHome?: string | null): Promise<import('./types').ScanResult> {
  return invokeOrMock('scanCodexUsage', { codexHome: codexHome ?? null }, () => ({
    codexHome: codexHome ?? '~/.codex',
    scannedFiles: 0,
    importedSessions: 0,
    updatedSessions: 0,
    missingSessions: 0,
    lastCompletedAt: nowIso(),
  }))
}

export async function getScanInProgress() {
  return invokeOrMock('getScanInProgress', {}, () => false)
}

export async function refreshPricing() {
  return invokeOrMock('refreshPricing', {}, () => [])
}

export async function getOverview(
  bucket: OverviewBucket,
  anchor?: string | null,
  customStart?: string | null,
  customEnd?: string | null,
): Promise<OverviewResponse> {
  const query = resolveUsageWindowQuery({ bucket, anchor, customStart, customEnd })
  return invokeOrMock(
    'getOverview',
    usageWindowCommandArgs(query),
    () => createMockOverview(query.bucket, query.anchor, query.customStart, query.customEnd),
  )
}

export async function loadDashboard(query: UsageWindowQuery): Promise<import('./types').DashboardSnapshot> {
  return invokeOrMock(
    'loadDashboard',
    {
      ...usageWindowCommandArgs(query),
      search: query.search,
    },
    () => ({
      overview: createMockOverview(query.bucket, query.anchor, query.customStart, query.customEnd),
      conversations: [] as ConversationListItem[],
      syncSettings: createMockSyncSettings(),
      subscriptionProfile: createMockSubscriptionProfile(),
      liveRateLimits: createMockLiveRateLimits(),
    }),
  )
}

export async function listConversations(filters: ConversationFilters) {
  return invokeOrMock('listConversations', { filters }, () => [] satisfies ConversationListItem[])
}

export async function getLiveRateLimits(): Promise<LiveRateLimitSnapshot> {
  return invokeOrMock('getLiveRateLimits', {}, createMockLiveRateLimits)
}

export async function getConversationDetail(
  rootSessionId: string,
): Promise<import('./types').ConversationDetail> {
  return invokeOrMock('getConversationDetail', { rootSessionId }, () => {
    throw new Error(`Conversation ${rootSessionId} is unavailable in browser preview mode.`)
  })
}

export async function getMenuBarPopupSnapshot(forceRefresh = false): Promise<MenuBarPopupSnapshot> {
  return invokeOrMock('getMenuBarPopupSnapshot', { forceRefresh }, createMockMenuBarPopupSnapshot)
}

export async function resizeMenuBarPopup(height: number) {
  return invokeOrMock('resizeMenuBarPopup', { height }, () => true)
}

export type MenuBarPopupAction = 'open_dashboard' | 'open_settings' | 'hide' | 'refresh' | 'quit'

export async function handleMenuBarPopupAction(action: MenuBarPopupAction) {
  return invokeOrMock('handleMenuBarPopupAction', { action }, () => true)
}

export async function getSyncSettings() {
  return invokeOrMock('getSyncSettings', {}, createMockSyncSettings)
}

export async function updateSyncSettings(payload: EditableSyncSettings): Promise<SyncSettings> {
  return invokeOrMock('updateSyncSettings', { payload }, () => ({
    ...createMockSyncSettings(),
    ...payload,
  }))
}

export async function getSubscriptionProfile() {
  return invokeOrMock('getSubscriptionProfile', {}, createMockSubscriptionProfile)
}

export async function updateSubscriptionProfile(payload: SubscriptionProfile) {
  return invokeOrMock('updateSubscriptionProfile', { payload }, () => ({
    ...payload,
    currency: 'USD',
  }))
}
