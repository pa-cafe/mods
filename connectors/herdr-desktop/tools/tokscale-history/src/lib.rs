use serde_json::{Value, json};
use tokscale_core::{
    DailyFoldV2, LocalParseOptions, aggregate_by_session_v2, generate_graph_result_v2,
    parse_local_unified_messages,
};
pub use tokscale_core::{bucket_tz::BucketTimezone, scanner::ScannerSettings};
pub mod quota;

pub async fn history(
    scanner_settings: ScannerSettings,
    include_sessions: bool,
) -> Result<Value, &'static str> {
    let messages = parse_local_unified_messages(LocalParseOptions {
        clients: Some(vec!["codex".into(), "claude".into()]),
        scanner_settings,
        use_env_roots: true,
        ..Default::default()
    })
    .await
    .map_err(|_| "scan")?;
    let mut daily = DailyFoldV2::default();
    for message in &messages {
        daily.add(message);
    }
    let graph = generate_graph_result_v2(daily.finish(), 0);
    let mut sessions = if include_sessions {
        aggregate_by_session_v2(messages)
    } else {
        Vec::new()
    };
    sessions.retain(|s| s.first_seen > 0 && s.last_seen > 0 && s.totals.tokens > 0);
    sessions.sort_by_key(|s| std::cmp::Reverse(s.last_seen));
    Ok(json!({
        "sessions": sessions.into_iter().take(10000).map(|s| json!({
            "sessionId": s.session_id,
            "client": s.client,
            "firstSeen": s.first_seen.saturating_mul(1000),
            "lastSeen": s.last_seen.saturating_mul(1000),
            "messages": s.totals.messages,
            "models": s.clients.iter().map(|c| json!({"modelId": c.model_id, "providerId": c.provider_id})).collect::<Vec<_>>(),
            "tokens": {
                "input": s.token_breakdown.input, "output": s.token_breakdown.output,
                "cacheRead": s.token_breakdown.cache_read, "cacheWrite": s.token_breakdown.cache_write,
                "reasoning": s.token_breakdown.reasoning
            }
        })).collect::<Vec<_>>(),
        "meta": {
            "generatedAt": graph.meta.generated_at,
            "version": graph.meta.version,
        },
        "contributions": graph.contributions.iter()
            .filter(|day| day.totals.tokens > 0 && !day.clients.is_empty())
            .map(|day| json!({
                "date": day.date,
                "totals": {"tokens": day.totals.tokens, "cost": day.totals.cost,
                    "messages": day.totals.messages, "costIsComplete": false},
                "clients": day.clients.iter().map(|row| json!({
                    "client": row.client, "modelId": row.model_id, "providerId": row.provider_id,
                    "tokens": {
                        "input": row.tokens.input, "output": row.tokens.output,
                        "cacheRead": row.tokens.cache_read,
                        "cacheWrite": row.tokens.cache_write,
                        "reasoning": row.tokens.reasoning
                    },
                    "cost": row.cost, "messages": row.messages,
                    "costMetadata": {"currency": "USD", "provenance": "estimated",
                        "pricingVersion": null, "source": "Tokscale core cache"}
                })).collect::<Vec<_>>()
            })).collect::<Vec<_>>()
    }))
}
