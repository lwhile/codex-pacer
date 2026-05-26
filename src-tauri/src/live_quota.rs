use std::path::PathBuf;
use std::sync::{
    atomic::{AtomicBool, Ordering},
    Arc, Mutex,
};
use std::time::{Duration, Instant};

use chrono::{DateTime, Local};
use rusqlite::params;

use crate::database::{get_sync_settings, insert_live_rate_limit_snapshot, open_connection};
use crate::importer::perform_scan;
use crate::models::{LiveRateLimitSnapshot, RateLimitWindowSnapshot};
use crate::queries::usage_window::UsageWindowRequest;
use crate::rate_limits::query_live_rate_limits;

const DEFAULT_CACHE_TTL_SECONDS: u64 = 300;
const MIN_CACHE_TTL_SECONDS: i64 = 60;
const MAX_CACHE_TTL_SECONDS: i64 = 3600;

#[derive(Clone)]
struct CachedLiveQuotaSnapshot {
    fetched_at: Instant,
    snapshot: LiveRateLimitSnapshot,
}

#[derive(Clone)]
pub(crate) struct LiveQuotaRuntime {
    db_path: PathBuf,
    scan_in_progress: Arc<AtomicBool>,
    cache: Arc<Mutex<Option<CachedLiveQuotaSnapshot>>>,
}

#[derive(Clone)]
pub(crate) struct LiveQuotaContext {
    snapshot: Option<LiveRateLimitSnapshot>,
}

impl LiveQuotaRuntime {
    pub(crate) fn new(db_path: PathBuf, scan_in_progress: Arc<AtomicBool>) -> Self {
        Self {
            db_path,
            scan_in_progress,
            cache: Arc::new(Mutex::new(None)),
        }
    }

    pub(crate) fn context_for_window(
        &self,
        request: &UsageWindowRequest,
    ) -> Result<LiveQuotaContext, String> {
        if !request.should_fetch_live_rate_limits() {
            return Ok(LiveQuotaContext::empty());
        }
        self.current_snapshot().map(LiveQuotaContext::from_snapshot)
    }

    pub(crate) fn current_snapshot(&self) -> Result<LiveRateLimitSnapshot, String> {
        self.current_with(false, query_live_rate_limits, || {
            self.refresh_history_if_idle()
        })
    }

    pub(crate) fn popup_context(&self, force_refresh: bool) -> LiveQuotaContext {
        let snapshot = if force_refresh {
            self.best_effort_snapshot(true)
        } else {
            self.local_snapshot()
        };
        LiveQuotaContext::new(snapshot)
    }

    fn current_with<F, H>(
        &self,
        force_refresh: bool,
        query_live: F,
        refresh_history: H,
    ) -> Result<LiveRateLimitSnapshot, String>
    where
        F: FnOnce() -> Result<LiveRateLimitSnapshot, String>,
        H: FnOnce(),
    {
        if !force_refresh {
            if let Some(snapshot) = self.fresh_cached_snapshot()? {
                return Ok(snapshot);
            }
        }

        match query_live() {
            Ok(snapshot) => {
                let conn = open_connection(&self.db_path).map_err(|error| error.to_string())?;
                insert_live_rate_limit_snapshot(&conn, &snapshot)
                    .map_err(|error| error.to_string())?;
                self.store_cache(&snapshot)?;
                Ok(snapshot)
            }
            Err(error) => {
                log::warn!("Failed to refresh live rate limits from Codex app-server: {error}");
                if let Some(snapshot) = self.history_fallback_with(refresh_history) {
                    if let Err(cache_error) = self.store_cache(&snapshot) {
                        log::warn!("Failed to cache fallback live rate limits: {cache_error}");
                    }
                    return Ok(snapshot);
                }
                Err(error)
            }
        }
    }

    fn cache_ttl(&self) -> Duration {
        open_connection(&self.db_path)
            .ok()
            .and_then(|conn| get_sync_settings(&conn).ok())
            .map(|settings| {
                Duration::from_secs(
                    settings
                        .live_quota_refresh_interval_seconds
                        .clamp(MIN_CACHE_TTL_SECONDS, MAX_CACHE_TTL_SECONDS)
                        as u64,
                )
            })
            .unwrap_or(Duration::from_secs(DEFAULT_CACHE_TTL_SECONDS))
    }

    fn fresh_cached_snapshot(&self) -> Result<Option<LiveRateLimitSnapshot>, String> {
        let ttl = self.cache_ttl();
        let cache = self
            .cache
            .lock()
            .map_err(|_| "Live rate-limit cache is unavailable.".to_string())?;
        Ok(cache
            .as_ref()
            .filter(|snapshot| snapshot.fetched_at.elapsed() <= ttl)
            .map(|snapshot| snapshot.snapshot.clone()))
    }

    fn cached_snapshot(&self) -> Option<LiveRateLimitSnapshot> {
        self.cache
            .lock()
            .ok()
            .and_then(|cache| cache.as_ref().map(|snapshot| snapshot.snapshot.clone()))
    }

    fn store_cache(&self, snapshot: &LiveRateLimitSnapshot) -> Result<(), String> {
        let mut cache = self
            .cache
            .lock()
            .map_err(|_| "Live rate-limit cache is unavailable.".to_string())?;
        *cache = Some(CachedLiveQuotaSnapshot {
            fetched_at: Instant::now(),
            snapshot: snapshot.clone(),
        });
        Ok(())
    }

    fn best_effort_snapshot(&self, force_refresh: bool) -> Option<LiveRateLimitSnapshot> {
        match self.current_snapshot_with_force(force_refresh) {
            Ok(snapshot) => Some(snapshot),
            Err(error) => {
                log::warn!("Failed to refresh live rate limits for popup: {error}");
                self.local_snapshot()
            }
        }
    }

    fn current_snapshot_with_force(
        &self,
        force_refresh: bool,
    ) -> Result<LiveRateLimitSnapshot, String> {
        self.current_with(force_refresh, query_live_rate_limits, || {
            self.refresh_history_if_idle()
        })
    }

    fn local_snapshot(&self) -> Option<LiveRateLimitSnapshot> {
        self.cached_snapshot()
            .or_else(|| self.load_persisted_live_rate_limits())
    }

    fn history_fallback_with<H>(&self, refresh_history: H) -> Option<LiveRateLimitSnapshot>
    where
        H: FnOnce(),
    {
        refresh_history();
        self.load_history_live_rate_limits()
            .or_else(|| self.load_persisted_live_rate_limits())
            .or_else(|| self.cached_snapshot())
    }

    fn refresh_history_if_idle(&self) {
        if self
            .scan_in_progress
            .compare_exchange(false, true, Ordering::SeqCst, Ordering::SeqCst)
            .is_err()
        {
            return;
        }

        let result = perform_scan(&self.db_path, None);
        self.scan_in_progress.store(false, Ordering::SeqCst);
        if let Err(error) = result {
            log::warn!("Failed to refresh Codex history rate-limit samples: {error}");
        }
    }

    fn load_persisted_live_rate_limits(&self) -> Option<LiveRateLimitSnapshot> {
        self.load_persisted_live_rate_limits_for_source(None)
    }

    fn load_history_live_rate_limits(&self) -> Option<LiveRateLimitSnapshot> {
        self.load_persisted_live_rate_limits_for_source(Some("session"))
    }

    fn load_persisted_live_rate_limits_for_source(
        &self,
        source_kind: Option<&str>,
    ) -> Option<LiveRateLimitSnapshot> {
        let conn = open_connection(&self.db_path).ok()?;
        let primary = load_latest_persisted_rate_limit_window(&conn, "five_hour", source_kind)
            .ok()
            .flatten();
        let secondary = load_latest_persisted_rate_limit_window(&conn, "seven_day", source_kind)
            .ok()
            .flatten();
        if primary.is_none() && secondary.is_none() {
            return None;
        }

        let fetched_at = primary
            .as_ref()
            .map(|window| window.fetched_at.clone())
            .or_else(|| secondary.as_ref().map(|window| window.fetched_at.clone()))
            .unwrap_or_else(|| Local::now().to_rfc3339());

        Some(LiveRateLimitSnapshot {
            limit_id: primary
                .as_ref()
                .and_then(|window| window.limit_id.clone())
                .or_else(|| {
                    secondary
                        .as_ref()
                        .and_then(|window| window.limit_id.clone())
                }),
            limit_name: primary
                .as_ref()
                .and_then(|window| window.limit_name.clone())
                .or_else(|| {
                    secondary
                        .as_ref()
                        .and_then(|window| window.limit_name.clone())
                }),
            plan_type: primary
                .as_ref()
                .and_then(|window| window.plan_type.clone())
                .or_else(|| {
                    secondary
                        .as_ref()
                        .and_then(|window| window.plan_type.clone())
                }),
            primary: primary.map(|window| window.snapshot),
            secondary: secondary.map(|window| window.snapshot),
            fetched_at,
        })
    }
}

impl LiveQuotaContext {
    pub(crate) fn empty() -> Self {
        Self { snapshot: None }
    }

    pub(crate) fn new(snapshot: Option<LiveRateLimitSnapshot>) -> Self {
        Self { snapshot }
    }

    pub(crate) fn from_snapshot(snapshot: LiveRateLimitSnapshot) -> Self {
        Self::new(Some(snapshot))
    }

    pub(crate) fn into_snapshot(self) -> Option<LiveRateLimitSnapshot> {
        self.snapshot
    }
}

pub(crate) struct SelectedLiveQuotaWindow<'a> {
    pub(crate) label: &'static str,
    pub(crate) window: &'a RateLimitWindowSnapshot,
}

#[derive(Clone)]
struct PersistedRateLimitWindow {
    snapshot: RateLimitWindowSnapshot,
    fetched_at: String,
    limit_id: Option<String>,
    limit_name: Option<String>,
    plan_type: Option<String>,
}

pub(crate) fn normalize_bucket(bucket: &str) -> &'static str {
    match bucket {
        "seven_day" => "seven_day",
        _ => "five_hour",
    }
}

pub(crate) fn selected_window<'a>(
    snapshot: &'a LiveRateLimitSnapshot,
    bucket: &str,
) -> Option<SelectedLiveQuotaWindow<'a>> {
    match bucket {
        "five_hour" => snapshot
            .primary
            .as_ref()
            .map(|window| SelectedLiveQuotaWindow {
                label: "5小时",
                window,
            }),
        "seven_day" => snapshot
            .secondary
            .as_ref()
            .map(|window| SelectedLiveQuotaWindow {
                label: "7天",
                window,
            }),
        _ => None,
    }
}

pub(crate) fn selected_window_or_default<'a>(
    snapshot: &'a LiveRateLimitSnapshot,
    bucket: &str,
) -> Option<SelectedLiveQuotaWindow<'a>> {
    selected_window(snapshot, normalize_bucket(bucket))
}

fn load_latest_persisted_rate_limit_window(
    conn: &rusqlite::Connection,
    bucket: &str,
    source_kind: Option<&str>,
) -> Result<Option<PersistedRateLimitWindow>, String> {
    let mut stmt = conn
    .prepare(
      "
      SELECT sample_timestamp, limit_id, limit_name, plan_type, window_start, resets_at, used_percent, remaining_percent
      FROM rate_limit_samples
      WHERE bucket = ?1 AND (?2 IS NULL OR source_kind = ?2)
      ORDER BY sample_timestamp DESC
      LIMIT 1
      ",
    )
    .map_err(|error| error.to_string())?;

    let mut rows = stmt
        .query(params![bucket, source_kind])
        .map_err(|error| error.to_string())?;
    let Some(row) = rows.next().map_err(|error| error.to_string())? else {
        return Ok(None);
    };

    let sample_timestamp = row.get::<_, String>(0).map_err(|error| error.to_string())?;
    let limit_id = row
        .get::<_, String>(1)
        .ok()
        .and_then(|value| (!value.is_empty()).then_some(value));
    let limit_name = row
        .get::<_, String>(2)
        .ok()
        .and_then(|value| (!value.is_empty()).then_some(value));
    let plan_type = row
        .get::<_, String>(3)
        .ok()
        .and_then(|value| (!value.is_empty()).then_some(value));
    let window_start = row.get::<_, String>(4).map_err(|error| error.to_string())?;
    let resets_at = row.get::<_, String>(5).map_err(|error| error.to_string())?;
    let used_percent = row.get::<_, i64>(6).map_err(|error| error.to_string())?;
    let remaining_percent = row.get::<_, i64>(7).map_err(|error| error.to_string())?;

    let window_duration_mins = match (
        parse_rfc3339_local(&window_start),
        parse_rfc3339_local(&resets_at),
    ) {
        (Some(start), Some(end)) => Some(end.signed_duration_since(start).num_minutes().max(0)),
        _ => None,
    };

    Ok(Some(PersistedRateLimitWindow {
        snapshot: RateLimitWindowSnapshot {
            used_percent,
            remaining_percent,
            window_duration_mins,
            resets_at: Some(resets_at),
            window_start: Some(window_start),
        },
        fetched_at: sample_timestamp,
        limit_id,
        limit_name,
        plan_type,
    }))
}

fn parse_rfc3339_local(value: &str) -> Option<DateTime<Local>> {
    DateTime::parse_from_rfc3339(value)
        .ok()
        .map(|timestamp| timestamp.with_timezone(&Local))
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    use crate::database::{init_db, replace_session_rate_limit_samples};
    use crate::models::RateLimitSampleRecord;

    fn runtime_with_db() -> (tempfile::TempDir, LiveQuotaRuntime) {
        let directory = tempdir().expect("tempdir");
        let db_path = directory.path().join("quota.sqlite");
        let conn = open_connection(&db_path).expect("open test database");
        init_db(&conn).expect("init test database");
        let runtime = LiveQuotaRuntime::new(db_path, Arc::new(AtomicBool::new(false)));
        (directory, runtime)
    }

    fn window(remaining_percent: i64) -> RateLimitWindowSnapshot {
        RateLimitWindowSnapshot {
            used_percent: 100 - remaining_percent,
            remaining_percent,
            window_duration_mins: Some(300),
            resets_at: Some("2026-03-26T16:27:00+08:00".to_string()),
            window_start: Some("2026-03-26T11:27:00+08:00".to_string()),
        }
    }

    #[test]
    fn selected_window_maps_five_hour_and_seven_day() {
        let primary = window(78);
        let secondary = window(44);
        let snapshot = LiveRateLimitSnapshot {
            limit_id: Some("codex".to_string()),
            limit_name: None,
            plan_type: Some("pro".to_string()),
            primary: Some(primary),
            secondary: Some(secondary),
            fetched_at: "2026-03-26T14:33:00+08:00".to_string(),
        };

        let five_hour = selected_window(&snapshot, "five_hour").expect("select 5h quota");
        let seven_day = selected_window(&snapshot, "seven_day").expect("select 7d quota");

        assert_eq!(five_hour.label, "5小时");
        assert_eq!(five_hour.window.remaining_percent, 78);
        assert_eq!(seven_day.label, "7天");
        assert_eq!(seven_day.window.remaining_percent, 44);
        assert!(selected_window(&snapshot, "day").is_none());
    }

    #[test]
    fn cached_snapshot_is_returned_without_fetch_inside_ttl() {
        let (_directory, runtime) = runtime_with_db();
        let cached = LiveRateLimitSnapshot {
            limit_id: Some("cached".to_string()),
            limit_name: None,
            plan_type: Some("pro".to_string()),
            primary: Some(window(83)),
            secondary: None,
            fetched_at: "2026-03-26T14:33:00+08:00".to_string(),
        };
        runtime.store_cache(&cached).expect("store cached snapshot");
        let mut fetch_count = 0;

        let snapshot = runtime
            .current_with(
                false,
                || {
                    fetch_count += 1;
                    Ok(LiveRateLimitSnapshot {
                        limit_id: Some("fresh".to_string()),
                        primary: Some(window(12)),
                        ..cached.clone()
                    })
                },
                || {},
            )
            .expect("load cached snapshot");

        assert_eq!(fetch_count, 0);
        assert_eq!(snapshot.limit_id.as_deref(), Some("cached"));
        assert_eq!(
            snapshot.primary.expect("cached primary").remaining_percent,
            83
        );
    }

    #[test]
    fn force_refresh_bypasses_cache_and_updates_it() {
        let (_directory, runtime) = runtime_with_db();
        let cached = LiveRateLimitSnapshot {
            limit_id: Some("cached".to_string()),
            limit_name: None,
            plan_type: Some("pro".to_string()),
            primary: Some(window(83)),
            secondary: None,
            fetched_at: "2026-03-26T14:33:00+08:00".to_string(),
        };
        let fresh = LiveRateLimitSnapshot {
            limit_id: Some("fresh".to_string()),
            primary: Some(window(37)),
            fetched_at: "2026-03-26T14:40:00+08:00".to_string(),
            ..cached.clone()
        };
        runtime.store_cache(&cached).expect("store cached snapshot");
        let mut fetch_count = 0;

        let snapshot = runtime
            .current_with(
                true,
                || {
                    fetch_count += 1;
                    Ok(fresh.clone())
                },
                || {},
            )
            .expect("force refresh snapshot");

        assert_eq!(fetch_count, 1);
        assert_eq!(snapshot.limit_id.as_deref(), Some("fresh"));
        assert_eq!(
            runtime
                .cached_snapshot()
                .expect("cache updated")
                .primary
                .expect("fresh primary")
                .remaining_percent,
            37
        );
    }

    #[test]
    fn app_server_failure_falls_back_to_refreshed_session_history() {
        let (_directory, runtime) = runtime_with_db();
        let db_path = runtime.db_path.clone();

        let snapshot = runtime
            .current_with(
                false,
                || Err("app-server unavailable".to_string()),
                || {
                    let conn = open_connection(&db_path).expect("open test database");
                    replace_session_rate_limit_samples(
                        &conn,
                        "session-1",
                        &[RateLimitSampleRecord {
                            source_kind: "session".to_string(),
                            source_session_id: Some("session-1".to_string()),
                            bucket: "seven_day".to_string(),
                            sample_timestamp: "2026-03-26T14:00:00+08:00".to_string(),
                            limit_id: Some("history".to_string()),
                            limit_name: Some("Codex".to_string()),
                            plan_type: Some("pro".to_string()),
                            window_start: "2026-03-20T00:00:00+08:00".to_string(),
                            resets_at: "2026-03-27T00:00:00+08:00".to_string(),
                            used_percent: 42,
                            remaining_percent: 58,
                        }],
                    )
                    .expect("insert history samples");
                },
            )
            .expect("load history fallback");

        assert_eq!(snapshot.limit_id.as_deref(), Some("history"));
        assert!(snapshot.primary.is_none());
        assert_eq!(
            snapshot
                .secondary
                .expect("history secondary")
                .remaining_percent,
            58
        );
        assert_eq!(snapshot.fetched_at, "2026-03-26T14:00:00+08:00");
    }
}
