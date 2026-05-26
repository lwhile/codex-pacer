use std::collections::HashSet;
use std::fs::File;
use std::io::{BufRead, BufReader};
use std::path::{Path, PathBuf};

use chrono::{Local, LocalResult, TimeZone, Timelike};
use serde_json::Value;

use crate::database::now_utc_string;
use crate::models::{RateLimitSampleRecord, TokenUsage};
use crate::pricing::normalize_model_id;

#[derive(Debug, Clone)]
pub(crate) struct CodexSessionSource {
    pub path: PathBuf,
    pub source_state: String,
    pub expected_session_id: Option<String>,
}

impl CodexSessionSource {
    pub(crate) fn new(path: PathBuf, source_state: String) -> Self {
        let expected_session_id = fallback_session_id_from_filename(&path);
        Self {
            path,
            source_state,
            expected_session_id,
        }
    }
}

#[derive(Debug, Clone)]
pub(crate) struct CodexSessionReplay {
    pub session_id: String,
    pub source_state: String,
    pub parent_session_id: Option<String>,
    pub started_at: Option<String>,
    pub updated_at: Option<String>,
    pub model_ids: Vec<String>,
    pub agent_nickname: Option<String>,
    pub agent_role: Option<String>,
    pub explicit_fast_mode: Option<bool>,
    pub latest_plan_type: Option<String>,
    pub last_model_id: Option<String>,
    pub usage_deltas: Vec<SessionUsageDelta>,
    pub rate_limit_samples: Vec<RateLimitSampleRecord>,
    pub turns: Vec<SourceTurn>,
}

#[derive(Debug, Clone)]
pub(crate) struct SessionUsageDelta {
    pub timestamp: String,
    pub model_id: String,
    pub usage: TokenUsage,
}

#[derive(Debug, Clone)]
pub(crate) struct SourceTurn {
    pub session_id: String,
    pub turn_id: String,
    pub started_at: Option<String>,
    pub completed_at: Option<String>,
    pub last_activity_at: String,
    pub status: String,
    pub user_message: Option<String>,
    pub assistant_message: Option<String>,
    pub model_ids: Vec<String>,
    pub usage: TokenUsage,
    pub usage_deltas: Vec<SourceTurnUsageDelta>,
    pub fast_mode_effective: bool,
}

#[derive(Debug, Clone)]
pub(crate) struct SourceTurnUsageDelta {
    pub model_id: String,
    pub usage: TokenUsage,
}

pub(crate) fn replay_codex_session_source(
    source: &CodexSessionSource,
) -> Result<CodexSessionReplay, String> {
    let file = File::open(&source.path)
        .map_err(|error| format!("Failed to open {}: {error}", source.path.display()))?;
    let expected_session_id = source
        .expected_session_id
        .clone()
        .or_else(|| fallback_session_id_from_filename(&source.path));

    let mut session_id = String::new();
    let mut parent_session_id: Option<String> = None;
    let mut started_at: Option<String> = None;
    let mut updated_at: Option<String> = None;
    let mut current_model: Option<String> = None;
    let mut agent_nickname: Option<String> = None;
    let mut agent_role: Option<String> = None;
    let mut explicit_fast_mode: Option<bool> = None;
    let mut latest_plan_type: Option<String> = None;
    let mut usage_deltas = Vec::new();
    let mut rate_limit_samples = Vec::new();
    let mut seen_models = HashSet::new();
    let mut first_session_meta: Option<SessionMetaCandidate> = None;
    let mut matching_session_meta: Option<SessionMetaCandidate> = None;
    let mut previous_usage: Option<TokenUsage> = None;
    let mut turns = Vec::new();
    let mut active_turn_index: Option<usize> = None;
    let mut turn_sequence = 0usize;

    for line in BufReader::new(file).lines().map_while(Result::ok) {
        if line.contains("\"fast_mode\":true") || line.contains("\"quick_mode\":true") {
            explicit_fast_mode = Some(true);
        }
        if line.contains("\"fast_mode\":false") || line.contains("\"quick_mode\":false") {
            explicit_fast_mode = Some(false);
        }

        let Ok(value) = serde_json::from_str::<Value>(&line) else {
            continue;
        };

        if session_id.is_empty() {
            if let Some(id) = value.get("id").and_then(Value::as_str) {
                session_id = id.to_string();
            }
        }

        let timestamp = value
            .get("timestamp")
            .and_then(Value::as_str)
            .map(ToString::to_string);

        if started_at.is_none() {
            started_at = timestamp.clone();
        }
        if timestamp.is_some() {
            updated_at = timestamp.clone();
        }

        match value
            .get("type")
            .and_then(Value::as_str)
            .unwrap_or_default()
        {
            "session_meta" => {
                if let Some(candidate) =
                    session_meta_candidate(value.get("payload").unwrap_or(&Value::Null))
                {
                    if first_session_meta.is_none() {
                        first_session_meta = Some(candidate.clone());
                    }

                    if expected_session_id.as_deref() == Some(candidate.session_id.as_str()) {
                        matching_session_meta = Some(candidate);
                    }
                }
            }
            "turn_context" => {
                if let Some(model) = value
                    .get("payload")
                    .and_then(|payload| payload.get("model"))
                    .and_then(Value::as_str)
                {
                    let model = normalize_model_id(model);
                    seen_models.insert(model.clone());
                    current_model = Some(model);
                }
            }
            "event_msg" => {
                let payload = value.get("payload").unwrap_or(&Value::Null);
                match payload
                    .get("type")
                    .and_then(Value::as_str)
                    .unwrap_or_default()
                {
                    "task_started" => {
                        close_active_turn(
                            &mut turns,
                            &mut active_turn_index,
                            timestamp.as_deref(),
                            None,
                        );
                        let turn_id = payload.get("turn_id").and_then(Value::as_str);
                        start_turn(
                            &mut turns,
                            &mut active_turn_index,
                            timestamp.as_deref(),
                            turn_id,
                            &mut turn_sequence,
                        );
                    }
                    "user_message" => {
                        let message = payload
                            .get("message")
                            .and_then(Value::as_str)
                            .and_then(compact_text_preview);
                        attach_user_message(
                            &mut turns,
                            &mut active_turn_index,
                            timestamp.as_deref(),
                            message,
                            &mut turn_sequence,
                        );
                    }
                    "agent_message" => {
                        let message = payload
                            .get("message")
                            .and_then(Value::as_str)
                            .and_then(compact_text_preview);
                        let phase = payload.get("phase").and_then(Value::as_str);
                        attach_assistant_message(
                            &mut turns,
                            &mut active_turn_index,
                            timestamp.as_deref(),
                            message,
                            phase,
                            &mut turn_sequence,
                        );
                    }
                    "task_complete" => {
                        close_active_turn(
                            &mut turns,
                            &mut active_turn_index,
                            timestamp.as_deref(),
                            Some("completed"),
                        );
                    }
                    "turn_aborted" => {
                        close_active_turn(
                            &mut turns,
                            &mut active_turn_index,
                            timestamp.as_deref(),
                            Some("aborted"),
                        );
                    }
                    "token_count" => {
                        let Some(delta) = replay_token_count(
                            payload,
                            timestamp.as_deref(),
                            &current_model,
                            &mut latest_plan_type,
                            &mut rate_limit_samples,
                            &mut seen_models,
                            &mut previous_usage,
                        ) else {
                            continue;
                        };

                        let turn_index = ensure_active_turn(
                            &mut turns,
                            &mut active_turn_index,
                            timestamp.as_deref(),
                            &mut turn_sequence,
                        );
                        turns[turn_index].add_usage_delta(delta.model_id.clone(), &delta.usage);
                        update_turn_activity(&mut turns[turn_index], timestamp.as_deref());
                        usage_deltas.push(delta);
                    }
                    _ => {}
                }
            }
            _ => {}
        }
    }

    if let Some(candidate) = matching_session_meta.or(first_session_meta) {
        session_id = candidate.session_id;
        parent_session_id = candidate.parent_session_id.or(parent_session_id);
        agent_nickname = candidate.agent_nickname.or(agent_nickname);
        agent_role = candidate.agent_role.or(agent_role);
    }

    if session_id.is_empty() {
        if let Some(expected_session_id) = expected_session_id {
            session_id = expected_session_id;
        }
    }

    if session_id.is_empty() {
        return Err(format!(
            "Could not determine session id for {}",
            source.path.display()
        ));
    }

    for sample in &mut rate_limit_samples {
        sample.source_session_id = Some(session_id.clone());
    }

    if let Some(index) = active_turn_index {
        let inferred_status = infer_turn_status(&turns[index]);
        close_active_turn(
            &mut turns,
            &mut active_turn_index,
            None,
            Some(inferred_status),
        );
    }

    Ok(CodexSessionReplay {
        session_id: session_id.clone(),
        source_state: source.source_state.clone(),
        parent_session_id,
        started_at,
        updated_at,
        model_ids: sorted_strings(seen_models),
        agent_nickname,
        agent_role,
        explicit_fast_mode,
        latest_plan_type,
        last_model_id: current_model.or_else(|| Some("unknown".to_string())),
        usage_deltas,
        rate_limit_samples,
        turns: turns
            .into_iter()
            .filter(|turn| turn.usage.total_tokens > 0)
            .map(|turn| turn.into_turn(session_id.clone()))
            .collect(),
    })
}

fn replay_token_count(
    payload: &Value,
    timestamp: Option<&str>,
    current_model: &Option<String>,
    latest_plan_type: &mut Option<String>,
    rate_limit_samples: &mut Vec<RateLimitSampleRecord>,
    seen_models: &mut HashSet<String>,
    previous_usage: &mut Option<TokenUsage>,
) -> Option<SessionUsageDelta> {
    let info = payload.get("info").unwrap_or(&Value::Null);
    let total_usage = info.get("total_token_usage").unwrap_or(&Value::Null);
    if total_usage.is_null() {
        return None;
    }

    let usage = TokenUsage {
        input_tokens: read_i64(total_usage, "input_tokens"),
        cached_input_tokens: read_i64(total_usage, "cached_input_tokens"),
        output_tokens: read_i64(total_usage, "output_tokens"),
        reasoning_output_tokens: read_i64(total_usage, "reasoning_output_tokens"),
        total_tokens: read_total_tokens(total_usage),
    };

    let plan_type = payload
        .get("rate_limits")
        .and_then(|rate_limits| rate_limits.get("plan_type"))
        .and_then(Value::as_str)
        .map(ToString::to_string);
    if plan_type.is_some() {
        *latest_plan_type = plan_type.clone();
    }

    let sample_timestamp = timestamp
        .map(ToString::to_string)
        .unwrap_or_else(now_utc_string);
    rate_limit_samples.extend(extract_rate_limit_samples(&sample_timestamp, payload));

    let model_id = current_model
        .clone()
        .unwrap_or_else(|| "unknown".to_string());
    seen_models.insert(model_id.clone());

    if previous_usage.as_ref() == Some(&usage) {
        return None;
    }

    let delta = if let Some(previous) = previous_usage.as_ref() {
        if usage.total_tokens <= previous.total_tokens {
            return None;
        }
        diff_usage(previous, &usage)
    } else {
        usage.clone()
    };
    *previous_usage = Some(usage);

    if is_zero_delta(&delta) {
        return None;
    }

    Some(SessionUsageDelta {
        timestamp: sample_timestamp,
        model_id,
        usage: delta,
    })
}

fn session_meta_candidate(payload: &Value) -> Option<SessionMetaCandidate> {
    let session_id = payload.get("id").and_then(Value::as_str)?.to_string();
    let parent_session_id = payload
        .get("forked_from_id")
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .or_else(|| {
            payload
                .get("source")
                .and_then(|source| source.get("subagent"))
                .and_then(|subagent| subagent.get("thread_spawn"))
                .and_then(|thread_spawn| thread_spawn.get("parent_thread_id"))
                .and_then(Value::as_str)
                .map(ToString::to_string)
        });

    let agent_nickname = payload
        .get("agent_nickname")
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .or_else(|| {
            payload
                .get("source")
                .and_then(|source| source.get("subagent"))
                .and_then(|subagent| subagent.get("thread_spawn"))
                .and_then(|thread_spawn| thread_spawn.get("agent_nickname"))
                .and_then(Value::as_str)
                .map(ToString::to_string)
        });

    let agent_role = payload
        .get("agent_role")
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .or_else(|| {
            payload
                .get("source")
                .and_then(|source| source.get("subagent"))
                .and_then(|subagent| subagent.get("thread_spawn"))
                .and_then(|thread_spawn| thread_spawn.get("agent_role"))
                .and_then(Value::as_str)
                .map(ToString::to_string)
        });

    Some(SessionMetaCandidate {
        session_id,
        parent_session_id,
        agent_nickname,
        agent_role,
    })
}

pub(crate) fn fallback_session_id_from_filename(path: &Path) -> Option<String> {
    let stem = path.file_stem()?.to_str()?;
    let parts = stem.split('-').collect::<Vec<_>>();
    if parts.len() < 5 {
        return None;
    }

    let candidate = parts[parts.len().saturating_sub(5)..].join("-");
    if looks_like_session_id(&candidate) {
        Some(candidate)
    } else {
        None
    }
}

fn looks_like_session_id(value: &str) -> bool {
    let segments = value.split('-').collect::<Vec<_>>();
    if segments.len() != 5 {
        return false;
    }

    let expected_lengths = [8usize, 4, 4, 4, 12];
    segments
        .iter()
        .zip(expected_lengths.iter())
        .all(|(segment, expected_len)| {
            segment.len() == *expected_len
                && segment
                    .chars()
                    .all(|character| character.is_ascii_hexdigit())
        })
}

pub(crate) fn diff_usage(previous: &TokenUsage, current: &TokenUsage) -> TokenUsage {
    if current.total_tokens <= previous.total_tokens {
        return TokenUsage::default();
    }

    TokenUsage {
        input_tokens: non_negative_delta(current.input_tokens, previous.input_tokens),
        cached_input_tokens: non_negative_delta(
            current.cached_input_tokens,
            previous.cached_input_tokens,
        ),
        output_tokens: non_negative_delta(current.output_tokens, previous.output_tokens),
        reasoning_output_tokens: non_negative_delta(
            current.reasoning_output_tokens,
            previous.reasoning_output_tokens,
        ),
        total_tokens: current.total_tokens - previous.total_tokens,
    }
}

fn non_negative_delta(current: i64, previous: i64) -> i64 {
    current.saturating_sub(previous).max(0)
}

pub(crate) fn is_zero_delta(delta: &TokenUsage) -> bool {
    delta.total_tokens == 0
        && delta.input_tokens == 0
        && delta.cached_input_tokens == 0
        && delta.output_tokens == 0
        && delta.reasoning_output_tokens == 0
}

fn extract_rate_limit_samples(timestamp: &str, payload: &Value) -> Vec<RateLimitSampleRecord> {
    let Some(rate_limits) = payload.get("rate_limits") else {
        return Vec::new();
    };
    if rate_limits.is_null() {
        return Vec::new();
    }

    let limit_id = nested_str(rate_limits, &["limit_id"]);
    let limit_name = nested_str(rate_limits, &["limit_name"]);
    let plan_type = rate_limits
        .get("plan_type")
        .and_then(Value::as_str)
        .map(ToString::to_string);

    let mut samples = Vec::new();
    for (bucket, window_key) in [("five_hour", "primary"), ("seven_day", "secondary")] {
        let Some(rate_window) = rate_limits.get(window_key) else {
            continue;
        };
        let Some(used_percent) = read_percent(rate_window, "used_percent") else {
            continue;
        };
        let Some(window_duration_mins) = rate_window
            .get("window_duration_mins")
            .and_then(Value::as_i64)
            .or_else(|| rate_window.get("window_minutes").and_then(Value::as_i64))
        else {
            continue;
        };
        let Some(resets_at_seconds) = rate_window.get("resets_at").and_then(Value::as_i64) else {
            continue;
        };
        let Some(resets_at) = unix_seconds_to_rfc3339_local(resets_at_seconds) else {
            continue;
        };
        let Some(window_start) =
            unix_seconds_to_rfc3339_local(resets_at_seconds - window_duration_mins * 60)
        else {
            continue;
        };

        samples.push(RateLimitSampleRecord {
            source_kind: "session".to_string(),
            source_session_id: None,
            bucket: bucket.to_string(),
            sample_timestamp: timestamp.to_string(),
            limit_id: limit_id
                .clone()
                .or_else(|| nested_str(rate_window, &["limit_id"])),
            limit_name: limit_name
                .clone()
                .or_else(|| nested_str(rate_window, &["limit_name"])),
            plan_type: plan_type.clone(),
            window_start,
            resets_at,
            used_percent: used_percent.clamp(0, 100),
            remaining_percent: (100 - used_percent).clamp(0, 100),
        });
    }

    samples
}

fn unix_seconds_to_rfc3339_local(value: i64) -> Option<String> {
    match Local.timestamp_opt(value, 0) {
        LocalResult::Single(timestamp) => Some(normalize_local_timestamp(timestamp).to_rfc3339()),
        LocalResult::Ambiguous(timestamp, _) => {
            Some(normalize_local_timestamp(timestamp).to_rfc3339())
        }
        LocalResult::None => None,
    }
}

fn normalize_local_timestamp(timestamp: chrono::DateTime<Local>) -> chrono::DateTime<Local> {
    timestamp
        .with_second(0)
        .and_then(|value| value.with_nanosecond(0))
        .unwrap_or(timestamp)
}

fn nested_str(value: &Value, keys: &[&str]) -> Option<String> {
    let mut current = value;
    for key in keys {
        current = current.get(*key)?;
    }
    current.as_str().map(ToString::to_string)
}

fn read_i64(value: &Value, key: &str) -> i64 {
    value.get(key).and_then(Value::as_i64).unwrap_or_default()
}

fn read_total_tokens(value: &Value) -> i64 {
    value
        .get("total_tokens")
        .and_then(Value::as_i64)
        .unwrap_or_else(|| read_i64(value, "input_tokens") + read_i64(value, "output_tokens"))
}

fn read_percent(value: &Value, key: &str) -> Option<i64> {
    value.get(key).and_then(|field| {
        field
            .as_i64()
            .or_else(|| field.as_f64().map(|number| number.round() as i64))
    })
}

fn attach_user_message(
    turns: &mut Vec<SourceTurnAccumulator>,
    active_turn_index: &mut Option<usize>,
    timestamp: Option<&str>,
    message: Option<String>,
    turn_sequence: &mut usize,
) {
    let turn_index = if let Some(index) = *active_turn_index {
        if turns[index].user_message.is_none()
            && turns[index].assistant_message.is_none()
            && turns[index].usage.total_tokens == 0
        {
            if turns[index].started_at.is_none() {
                turns[index].started_at = timestamp.map(ToString::to_string);
            }
            index
        } else {
            close_active_turn(turns, active_turn_index, timestamp, None);
            start_turn(turns, active_turn_index, timestamp, None, turn_sequence)
        }
    } else {
        start_turn(turns, active_turn_index, timestamp, None, turn_sequence)
    };

    if let Some(message) = message {
        turns[turn_index].user_message = Some(message);
    }
    update_turn_activity(&mut turns[turn_index], timestamp);
}

fn attach_assistant_message(
    turns: &mut Vec<SourceTurnAccumulator>,
    active_turn_index: &mut Option<usize>,
    timestamp: Option<&str>,
    message: Option<String>,
    phase: Option<&str>,
    turn_sequence: &mut usize,
) {
    let turn_index = if let Some(index) = *active_turn_index {
        index
    } else {
        start_turn(turns, active_turn_index, timestamp, None, turn_sequence)
    };

    if let Some(message) = message {
        let should_replace = matches!(phase, Some("final_answer"))
            || turns[turn_index].assistant_message.is_none()
            || turns[turn_index].status == "aborted";
        if should_replace {
            turns[turn_index].assistant_message = Some(message);
        }
    }
    if matches!(phase, Some("final_answer")) {
        turns[turn_index].status = "completed".to_string();
    }
    update_turn_activity(&mut turns[turn_index], timestamp);
}

fn ensure_active_turn(
    turns: &mut Vec<SourceTurnAccumulator>,
    active_turn_index: &mut Option<usize>,
    timestamp: Option<&str>,
    turn_sequence: &mut usize,
) -> usize {
    match *active_turn_index {
        Some(index) => index,
        None => start_turn(turns, active_turn_index, timestamp, None, turn_sequence),
    }
}

fn start_turn(
    turns: &mut Vec<SourceTurnAccumulator>,
    active_turn_index: &mut Option<usize>,
    timestamp: Option<&str>,
    requested_turn_id: Option<&str>,
    turn_sequence: &mut usize,
) -> usize {
    let next_sequence = *turn_sequence;
    *turn_sequence += 1;
    turns.push(SourceTurnAccumulator {
        turn_id: requested_turn_id
            .map(ToString::to_string)
            .unwrap_or_else(|| format!("turn-{:04}", next_sequence + 1)),
        started_at: timestamp.map(ToString::to_string),
        completed_at: None,
        last_activity_at: timestamp.map(ToString::to_string).unwrap_or_default(),
        status: "running".to_string(),
        user_message: None,
        assistant_message: None,
        model_ids: HashSet::new(),
        usage: TokenUsage::default(),
        usage_deltas: Vec::new(),
        fast_mode_effective: false,
    });
    let index = turns.len() - 1;
    *active_turn_index = Some(index);
    index
}

fn close_active_turn(
    turns: &mut [SourceTurnAccumulator],
    active_turn_index: &mut Option<usize>,
    timestamp: Option<&str>,
    status: Option<&str>,
) {
    let Some(index) = *active_turn_index else {
        return;
    };
    let turn = &mut turns[index];
    if turn.completed_at.is_none() {
        turn.completed_at = timestamp.map(ToString::to_string);
    }
    if !turn.completed_at.as_deref().unwrap_or_default().is_empty() {
        turn.last_activity_at = turn.completed_at.clone().unwrap_or_default();
    }
    turn.status = status
        .map(ToString::to_string)
        .unwrap_or_else(|| infer_turn_status(turn).to_string());
    *active_turn_index = None;
}

fn update_turn_activity(turn: &mut SourceTurnAccumulator, timestamp: Option<&str>) {
    if turn.started_at.is_none() {
        turn.started_at = timestamp.map(ToString::to_string);
    }
    if let Some(timestamp) = timestamp {
        turn.last_activity_at = timestamp.to_string();
    } else if turn.last_activity_at.is_empty() {
        turn.last_activity_at = turn.started_at.clone().unwrap_or_default();
    }
}

fn infer_turn_status(turn: &SourceTurnAccumulator) -> &'static str {
    if turn.status == "aborted" {
        "aborted"
    } else if turn.assistant_message.is_some() {
        "completed"
    } else {
        "running"
    }
}

fn compact_text_preview(value: &str) -> Option<String> {
    let compact = value.split_whitespace().collect::<Vec<_>>().join(" ");
    if compact.is_empty() {
        return None;
    }

    let preview = compact.chars().take(220).collect::<String>();
    if compact.chars().count() > 220 {
        Some(format!("{preview}..."))
    } else {
        Some(preview)
    }
}

fn add_usage(left: &mut TokenUsage, right: &TokenUsage) {
    left.input_tokens += right.input_tokens;
    left.cached_input_tokens += right.cached_input_tokens;
    left.output_tokens += right.output_tokens;
    left.reasoning_output_tokens += right.reasoning_output_tokens;
    left.total_tokens += right.total_tokens;
}

fn sorted_strings(values: HashSet<String>) -> Vec<String> {
    let mut values = values.into_iter().collect::<Vec<_>>();
    values.sort();
    values
}

#[derive(Debug, Clone)]
struct SessionMetaCandidate {
    session_id: String,
    parent_session_id: Option<String>,
    agent_nickname: Option<String>,
    agent_role: Option<String>,
}

#[derive(Debug)]
struct SourceTurnAccumulator {
    turn_id: String,
    started_at: Option<String>,
    completed_at: Option<String>,
    last_activity_at: String,
    status: String,
    user_message: Option<String>,
    assistant_message: Option<String>,
    model_ids: HashSet<String>,
    usage: TokenUsage,
    usage_deltas: Vec<SourceTurnUsageDelta>,
    fast_mode_effective: bool,
}

impl SourceTurnAccumulator {
    fn add_usage_delta(&mut self, model_id: String, usage: &TokenUsage) {
        self.model_ids.insert(model_id.clone());
        add_usage(&mut self.usage, usage);
        self.usage_deltas.push(SourceTurnUsageDelta {
            model_id,
            usage: usage.clone(),
        });
        self.fast_mode_effective = false;
    }

    fn into_turn(self, session_id: String) -> SourceTurn {
        SourceTurn {
            session_id,
            turn_id: self.turn_id,
            started_at: self.started_at,
            completed_at: self.completed_at,
            last_activity_at: self.last_activity_at,
            status: self.status,
            user_message: self.user_message,
            assistant_message: self.assistant_message,
            model_ids: sorted_strings(self.model_ids),
            usage: self.usage,
            usage_deltas: self.usage_deltas,
            fast_mode_effective: self.fast_mode_effective,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn replays_metadata_usage_deltas_turns_and_rate_limit_samples() {
        let directory = tempdir().expect("tempdir");
        let session_path = directory
            .path()
            .join("rollout-2026-05-26T08-00-00-aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa.jsonl");
        std::fs::write(
      &session_path,
      concat!(
        "{\"timestamp\":\"2026-05-26T08:00:00Z\",\"type\":\"session_meta\",\"payload\":{\"id\":\"aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa\",\"forked_from_id\":\"parent-session\",\"source\":{\"subagent\":{\"thread_spawn\":{\"parent_thread_id\":\"parent-session\",\"agent_nickname\":\"Scout\",\"agent_role\":\"explore\"}}}}}\n",
        "{\"timestamp\":\"2026-05-26T08:00:01Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"task_started\",\"turn_id\":\"turn-real\"}}\n",
        "{\"timestamp\":\"2026-05-26T08:00:02Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"user_message\",\"message\":\"  summarize   usage  \"}}\n",
        "{\"timestamp\":\"2026-05-26T08:00:03Z\",\"type\":\"turn_context\",\"payload\":{\"model\":\"gpt-5.4\",\"fast_mode\":true}}\n",
        "{\"timestamp\":\"2026-05-26T08:00:04Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"token_count\",\"info\":{\"total_token_usage\":{\"input_tokens\":100,\"cached_input_tokens\":20,\"output_tokens\":40,\"reasoning_output_tokens\":0,\"total_tokens\":140}},\"rate_limits\":{\"plan_type\":\"pro\",\"limit_id\":\"codex\",\"primary\":{\"used_percent\":12.0,\"window_minutes\":300,\"resets_at\":1779793200}}}}\n",
        "{\"timestamp\":\"2026-05-26T08:00:05Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"token_count\",\"info\":{\"total_token_usage\":{\"input_tokens\":160,\"cached_input_tokens\":40,\"output_tokens\":50,\"reasoning_output_tokens\":0,\"total_tokens\":210}},\"rate_limits\":{\"plan_type\":\"pro\",\"limit_id\":\"codex\",\"primary\":{\"used_percent\":18.0,\"window_minutes\":300,\"resets_at\":1779793200}}}}\n",
        "{\"timestamp\":\"2026-05-26T08:00:06Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"agent_message\",\"message\":\"done\",\"phase\":\"final_answer\"}}\n",
        "{\"timestamp\":\"2026-05-26T08:00:07Z\",\"type\":\"event_msg\",\"payload\":{\"type\":\"task_complete\"}}\n"
      ),
    )
    .expect("write session");

        let replay = replay_codex_session_source(&CodexSessionSource {
            path: session_path,
            source_state: "active".to_string(),
            expected_session_id: Some("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa".to_string()),
        })
        .expect("replay session");

        assert_eq!(replay.session_id, "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa");
        assert_eq!(replay.parent_session_id.as_deref(), Some("parent-session"));
        assert_eq!(replay.agent_nickname.as_deref(), Some("Scout"));
        assert_eq!(replay.agent_role.as_deref(), Some("explore"));
        assert_eq!(replay.started_at.as_deref(), Some("2026-05-26T08:00:00Z"));
        assert_eq!(replay.updated_at.as_deref(), Some("2026-05-26T08:00:07Z"));
        assert_eq!(replay.explicit_fast_mode, Some(true));
        assert_eq!(replay.latest_plan_type.as_deref(), Some("pro"));
        assert_eq!(replay.last_model_id.as_deref(), Some("gpt-5.4"));
        assert_eq!(replay.model_ids, vec!["gpt-5.4".to_string()]);

        assert_eq!(replay.usage_deltas.len(), 2);
        assert_eq!(replay.usage_deltas[0].usage.total_tokens, 140);
        assert_eq!(replay.usage_deltas[1].usage.input_tokens, 60);
        assert_eq!(replay.usage_deltas[1].usage.cached_input_tokens, 20);
        assert_eq!(replay.usage_deltas[1].usage.output_tokens, 10);
        assert_eq!(replay.usage_deltas[1].usage.total_tokens, 70);

        assert_eq!(replay.rate_limit_samples.len(), 2);
        assert_eq!(replay.rate_limit_samples[0].bucket, "five_hour");
        assert_eq!(replay.rate_limit_samples[0].used_percent, 12);
        assert_eq!(
            replay.rate_limit_samples[0].source_session_id.as_deref(),
            Some("aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa")
        );

        assert_eq!(replay.turns.len(), 1);
        assert_eq!(replay.turns[0].turn_id, "turn-real");
        assert_eq!(
            replay.turns[0].user_message.as_deref(),
            Some("summarize usage")
        );
        assert_eq!(replay.turns[0].assistant_message.as_deref(), Some("done"));
        assert_eq!(replay.turns[0].status, "completed");
        assert_eq!(replay.turns[0].usage.total_tokens, 210);
        assert_eq!(replay.turns[0].usage_deltas.len(), 2);
    }
}
