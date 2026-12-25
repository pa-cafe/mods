use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::{
    collections::{BTreeMap, BTreeSet},
    env,
    ffi::{OsStr, OsString},
    path::{Path, PathBuf},
    process::Stdio,
    sync::Mutex,
    time::{Duration, Instant},
};
use tokio::{
    io::{AsyncRead, AsyncReadExt},
    process::Command,
    time::timeout,
};

const USAGE_ARGS: &[&str] = &["--no-spinner", "usage", "--json"];
const DEBUG_ARGS: &[&str] = &["--debug", "--no-spinner", "usage", "--json"];
const PLAIN_ARGS: &[&str] = &["--no-spinner", "usage"];
const LIMIT: Duration = Duration::from_secs(45);
const REASONS_FOR: Duration = Duration::from_secs(6 * 60 * 60);

struct Output {
    stdout: Vec<u8>,
    stderr: Vec<u8>,
}

/// Keeps the first `cap` bytes and reads the rest away, so a chatty tool never blocks on a full pipe.
async fn capped(mut pipe: impl AsyncRead + Unpin, cap: u64) -> Option<(Vec<u8>, bool)> {
    let mut bytes = Vec::new();
    (&mut pipe).take(cap).read_to_end(&mut bytes).await.ok()?;
    let rest = tokio::io::copy(&mut pipe, &mut tokio::io::sink())
        .await
        .ok()?;
    Some((bytes, rest > 0))
}

async fn run(path: &Path, args: &[&str], profile: Option<&Path>) -> Option<Output> {
    let mut cmd = Command::new(path);
    if let Some(home) = profile {
        cmd.env_clear();
        for key in ["PATH", "SYSTEMROOT", "TEMP", "TMP", "TMPDIR", "LANG"] {
            if let Some(value) = env::var_os(key) {
                cmd.env(key, value);
            }
        }
        cmd.env("HOME", home)
            .env("USERPROFILE", home)
            .env("APPDATA", home.join("AppData/Roaming"))
            .env("LOCALAPPDATA", home.join("AppData/Local"))
            .env("XDG_CONFIG_HOME", home.join(".config"))
            .env("TOKSCALE_CONFIG_DIR", home.join(".config/tokscale"));
    } else if let Some(path) = search_path(
        &env::var_os("PATH").unwrap_or_default(),
        dirs::home_dir().as_deref(),
    ) {
        cmd.env("PATH", path);
    }
    #[cfg(windows)]
    cmd.creation_flags(0x08000000);
    let mut child = cmd
        .args(args)
        .kill_on_drop(true)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .spawn()
        .ok()?;
    timeout(LIMIT, async {
        let (out, err) = (child.stdout.take()?, child.stderr.take()?);
        let (out, err) = tokio::join!(capped(out, 524288), capped(err, 1048576));
        let (stdout, over) = out?;
        if over || !child.wait().await.ok()?.success() {
            return None;
        }
        Some(Output {
            stdout,
            stderr: err?.0,
        })
    })
    .await
    .ok()
    .flatten()
}

/// Where people's command-line tools usually live.
fn tool_dirs(home: &Path) -> Vec<PathBuf> {
    let mut dirs = vec![home.join(".local/bin"), home.join(".cargo/bin")];
    if cfg!(unix) {
        dirs.push(PathBuf::from("/opt/homebrew/bin"));
        dirs.push(PathBuf::from("/usr/local/bin"));
    }
    dirs
}

/// An app opened from the Mac's Finder gets only the system's PATH, so the CLI cannot find `agy` or
/// `grok` and leaves their quota out. The usual folders go last: a tool already on PATH still wins.
fn search_path(current: &OsStr, home: Option<&Path>) -> Option<OsString> {
    let mut dirs: Vec<PathBuf> = env::split_paths(current)
        .filter(|dir| !dir.as_os_str().is_empty())
        .collect();
    // With no PATH the system uses its own folders, which are better than ours alone.
    if dirs.is_empty() {
        return None;
    }
    for dir in tool_dirs(home?) {
        if dir.is_absolute() && !dirs.contains(&dir) {
            dirs.push(dir);
        }
    }
    env::join_paths(dirs).ok()
}

fn installed(name: &str) -> Option<PathBuf> {
    let binary = format!("{name}{}", env::consts::EXE_SUFFIX);
    tool_dirs(&dirs::home_dir()?)
        .into_iter()
        .map(|dir| dir.join(&binary))
        .find(|path| path.is_absolute() && path.is_file())
}

struct Reading {
    rows: Vec<Value>,
    /// The tools the CLI found no sign-in for. `None` when it ran without debug lines.
    signed_out: Option<BTreeSet<String>>,
}

/// The debug lines go to stderr and leave stdout alone. A CLI that refuses `--debug` is asked again without it.
async fn usage(path: &Path, profile: Option<&Path>) -> Option<Reading> {
    let started = Instant::now();
    if let Some(output) = run(path, DEBUG_ARGS, profile).await
        && let Ok(rows) = serde_json::from_slice(&output.stdout)
    {
        return Some(Reading {
            rows,
            signed_out: Some(signed_out(&output.stderr)),
        });
    }
    // Refusing an option takes no time. Anything slower was a real try, and a second one would hold up the upload.
    if started.elapsed() > Duration::from_secs(5) {
        return None;
    }
    let output = run(path, USAGE_ARGS, profile).await?;
    Some(Reading {
        rows: serde_json::from_slice(&output.stdout).ok()?,
        signed_out: None,
    })
}

fn profile_name(home: &Path) -> String {
    home.file_name()
        .unwrap_or_default()
        .to_string_lossy()
        .into_owned()
}

/// Every tool the pinned CLI can read, by its id in `usage.disabledProviders`. `tests/tokscale-native.test.mjs`
/// compares this with what the CLI itself lists, so a version bump cannot leave one out.
const TOOLS: &[(&str, &str)] = &[
    ("claude", "Claude"),
    ("codex", "Codex"),
    ("zai", "Z.ai"),
    ("amp", "Amp"),
    ("antigravity", "Antigravity"),
    ("copilot", "Copilot"),
    ("cursor", "Cursor"),
    ("devin", "Devin"),
    ("factory", "Factory"),
    ("grok-bot", "Grok Bot"),
    ("grok", "Grok"),
    ("kimi", "Kimi"),
    ("minimax", "MiniMax"),
    ("minimax-token-plan", "MiniMax Token Plan"),
    ("warp", "Warp/Oz"),
    ("sakana", "Sakana"),
    ("opencode-go", "OpenCode Go"),
];

fn plain(text: &[u8]) -> String {
    let text = String::from_utf8_lossy(text);
    let mut parts = text.split('\u{1b}');
    let mut clean = parts.next().unwrap_or_default().to_string();
    for part in parts {
        clean.push_str(part.split_once('m').map_or("", |(_, rest)| rest));
    }
    clean
}

fn signed_out(stderr: &[u8]) -> BTreeSet<String> {
    plain(stderr)
        .lines()
        .filter(|line| line.contains("usage provider filtered out: no credentials detected"))
        .filter_map(|line| line.split_once("provider=\"")?.1.split_once('"'))
        .map(|(name, _)| name.to_string())
        .filter(|name| !name.is_empty() && name.len() <= 60 && !name.contains('@'))
        .collect()
}

fn tool(name: &str, state: &str) -> Value {
    json!({"name":name,"state":state})
}

/// One line for each tool: `ok`, `disabled`, `signed-out` or `unread`.
fn tools(
    off: impl Fn(&str) -> bool,
    read: &BTreeSet<String>,
    signed_out: &BTreeSet<String>,
) -> Vec<Value> {
    let mut lines = Vec::new();
    for (id, name) in TOOLS {
        let state = if off(id) {
            "disabled"
        } else if read.contains(*name) {
            "ok"
        } else if signed_out.contains(*name) {
            "signed-out"
        } else {
            "unread"
        };
        lines.push(tool(name, state));
    }
    let listed = |name: &str| TOOLS.iter().any(|(_, known)| *known == name);
    for name in read.union(signed_out).filter(|name| !listed(name)) {
        lines.push(tool(
            name,
            if read.contains(name) {
                "ok"
            } else {
                "signed-out"
            },
        ));
    }
    lines
}

/// The tools with numbers in this report.
fn read_names(pools: &[Value]) -> BTreeSet<String> {
    pools
        .iter()
        .filter(|pool| pool["status"] != "unknown")
        .filter_map(|pool| pool["provider"].as_str())
        .map(str::to_string)
        .collect()
}

const SIGN_IN: &[&str] = &[
    "needs_auth",
    "log in",
    "login",
    "sign in",
    "signed in",
    "session expired",
    "'/connect'",
    "no refresh token",
    "no access token",
    "credential was rejected",
    "http 401",
];

/// What the CLI's own messages say about each tool in `unread`: `signed-out` when the error is about the sign-in,
/// `no-quota` when it reported neither a number nor an error. A tool with any other error, or with a card this time,
/// is left out and stays unread. The text itself goes nowhere: it can hold an account name.
fn reasons(output: &Output, unread: &[String]) -> BTreeMap<String, &'static str> {
    let text = plain(&output.stderr);
    let mut found = BTreeMap::new();
    for name in unread {
        let mut said = text
            .lines()
            .filter_map(|line| line.strip_prefix(name.as_str()))
            .filter(|rest| rest.starts_with(": ") || rest.starts_with(" ("))
            .map(str::to_ascii_lowercase)
            .peekable();
        if has_card(&output.stdout, name) {
            continue;
        }
        if said.peek().is_none() {
            found.insert(name.clone(), "no-quota");
        } else if said.any(|rest| SIGN_IN.iter().any(|words| rest.contains(words))) {
            found.insert(name.clone(), "signed-out");
        }
    }
    found
}

/// The CLI titles each card with the tool's name, and the account in brackets when it knows one.
fn has_card(stdout: &[u8], name: &str) -> bool {
    plain(stdout)
        .lines()
        .filter_map(|line| line.strip_prefix('│'))
        .map(|line| line.trim_end_matches('│').trim())
        .any(|title| title == name || title.starts_with(&format!("{name} (")))
}

type Reasons = (Vec<String>, BTreeMap<String, &'static str>, Instant);
static REASONS: Mutex<Option<Reasons>> = Mutex::new(None);

/// The CLI leaves its errors out of JSON, so an ended sign-in and a tool with no quota both look unread in `collect`.
/// Asks once more without JSON to tell them apart. That reads every tool again, so the answer is kept for six hours
/// while the same tools are unread.
pub async fn explain(reading: &mut Value) {
    if let Some(path) = bundled() {
        explain_with(reading, &path).await;
    }
}

async fn explain_with(reading: &mut Value, path: &Path) {
    let cursor = weekly_cursor(&reading["report"]);
    let Some(lines) = reading["tools"].as_array_mut() else {
        return;
    };
    let unread: Vec<String> = lines
        .iter()
        .filter(|line| line["state"] == "unread" && line["account"].is_null())
        .filter(|line| line["answered"].is_null())
        .filter_map(|line| line["name"].as_str())
        .filter(|name| TOOLS.iter().any(|(_, known)| known == name))
        .map(str::to_string)
        .collect();
    if unread.is_empty() {
        // Everything reads again, so a later failure gets a fresh answer.
        if let Ok(mut kept) = REASONS.lock() {
            *kept = None;
        }
        return;
    }
    let known = REASONS.lock().ok().and_then(|kept| {
        let (names, found, at) = kept.as_ref()?;
        (*names == unread && at.elapsed() < REASONS_FOR).then(|| found.clone())
    });
    let found = match known {
        Some(found) => found,
        None => {
            let Some(output) = run(path, PLAIN_ARGS, None).await else {
                return;
            };
            let found = reasons(&output, &unread);
            // A tool that works again would otherwise keep this answer while it fails for another reason.
            let settled = !unread.iter().any(|name| has_card(&output.stdout, name));
            if settled && let Ok(mut kept) = REASONS.lock() {
                *kept = Some((unread, found.clone(), Instant::now()));
            }
            found
        }
    };
    mark(lines, &found, cursor);
}

fn mark(lines: &mut [Value], found: &BTreeMap<String, &'static str>, cursor: Option<String>) {
    let shared = cursor.filter(|_| found.get("Grok Bot") == Some(&"no-quota"));
    for line in lines.iter_mut().filter(|line| line["account"].is_null()) {
        let name = line["name"].as_str().unwrap_or_default().to_string();
        if let Some(state) = found.get(&name) {
            line["state"] = json!(state);
        }
        if let Some(account) = &shared {
            if name == "Grok Bot" {
                line["with"] = json!("Cursor");
            } else if name == "Cursor" {
                line["with"] = json!("Grok Bot");
                line["accountId"] = json!(account);
            }
        }
    }
}

/// Grok Bot is metered on the Cursor account. When the two share one pool, the CLI gives Cursor that weekly number
/// and leaves Grok Bot out, but it does the same for an account with a weekly Cursor plan and no Grok Bot quota. So
/// this only says the number may cover both. Returns the Cursor account whose one window is weekly.
fn weekly_cursor(report: &Value) -> Option<String> {
    let mut pools = report["quota"]["pools"]
        .as_array()?
        .iter()
        .filter(|pool| pool["provider"] == "Cursor");
    let (pool, None) = (pools.next()?, pools.next()) else {
        return None;
    };
    let windows = pool["windows"].as_array()?;
    (pool["status"] == "ok" && windows.len() == 1 && windows[0]["label"] == "Weekly")
        .then(|| pool["accountId"].as_str().map(str::to_string))
        .flatten()
}

fn account_id(provider: &str, id: &str) -> String {
    format!("{:x}", Sha256::digest(format!("{provider}|{id}")))[..24].to_string()
}

fn colab(text: &str, device: &str) -> Option<Value> {
    let field = |name: &str, suffix: &str| -> Option<f64> {
        let value = text
            .lines()
            .find_map(|line| line.trim().strip_prefix(name))?
            .strip_suffix(suffix)?
            .trim()
            .parse::<f64>()
            .ok()?;
        (value.is_finite() && value >= 0.).then_some(value)
    };
    let balance = field("Current balance:", "compute units")?;
    Some(
        json!({"provider":"Colab","accountId":account_id("Colab", &format!("device:{device}")),
        "computeUnits":{"balance":balance,"rate":field("Usage rate:", "/hr"),"runtimes":field("Active assignments:", "").filter(|n| n.fract()==0.).map(|n|n as u64)},
        "windows":[],"status":"ok"}),
    )
}

fn token_pools(primary: Vec<Value>, extra: Vec<Value>, device: &str) -> Vec<Value> {
    let mut pools = Vec::new();
    let mut grok_emails = std::collections::HashSet::new();
    let mut rows = extra
        .into_iter()
        .filter(|r| r["provider"] == "Grok Bot")
        .chain(primary)
        .collect::<Vec<_>>();
    rows.sort_by_key(|row| {
        (
            row["freshness"]["stale"] == true,
            std::cmp::Reverse(row["freshness"]["fetched_at"].as_i64()),
        )
    });
    for row in rows {
        let Some(provider) = row["provider"]
            .as_str()
            .filter(|s| !s.is_empty() && s.len() <= 60 && !s.contains('@'))
        else {
            continue;
        };
        if provider == "Colab" {
            continue;
        }
        let email = row["email"].as_str().unwrap_or("").trim().to_lowercase();
        let identity = row["account"]["id"]
            .as_str()
            .filter(|s| !s.is_empty())
            .or_else(|| (!email.is_empty()).then_some(email.as_str()));
        if provider == "Grok Bot" && identity.is_none() {
            continue;
        }
        let id = account_id(provider, identity.unwrap_or(&format!("device:{device}")));
        if pools.iter().any(|p: &Value| p["accountId"] == id) {
            continue;
        }
        let mut windows = Vec::new();
        for metric in row["metrics"].as_array().into_iter().flatten().take(8) {
            let Some(label) = metric["label"]
                .as_str()
                .filter(|s| !s.is_empty() && !s.contains('@') && s.len() <= 60)
            else {
                continue;
            };
            let Some(left) = metric["remaining_percent"]
                .as_f64()
                .filter(|n| (0.0..=100.0).contains(n))
            else {
                continue;
            };
            if windows.iter().any(|w: &Value| w["label"] == label) {
                continue;
            }
            let kind = match label.to_ascii_lowercase().as_str() {
                "weekly" | "week" => "weekly",
                "daily" | "day" => "daily",
                "5h" | "5-hour" => "5h",
                _ => "other",
            };
            let reset = metric["resets_at"]
                .as_str()
                .and_then(|s| DateTime::parse_from_rfc3339(s).ok())
                .map(|d| d.to_rfc3339());
            windows.push(
                json!({"label":label,"window":kind,"remainingPercent":left,"resetsAt":reset}),
            );
        }
        let title = identity.map(|_| format!("{provider} · {}", &id[..6]));
        let stamp = row["freshness"]["fetched_at"]
            .as_i64()
            .and_then(|n| DateTime::from_timestamp(n, 0));
        let stale = row["freshness"]["stale"] == true;
        if (stale && stamp.is_none())
            || (provider == "Grok Bot" && !email.is_empty() && !grok_emails.insert(email))
        {
            continue;
        }
        let plan = row["plan"]
            .as_str()
            .filter(|s| !s.contains('@') && !s.is_empty() && s.len() <= 60);
        let status = if stale {
            "stale"
        } else if windows.is_empty() {
            "unknown"
        } else {
            "ok"
        };
        pools.push(json!({"provider":provider,"accountId":id,"accountLabel":title,"plan":plan,"status":status,"observedAt":stamp.map(|d|d.to_rfc3339()),"windows":windows}));
        if pools.len() == 49 {
            break;
        }
    }
    pools
}

fn read(path: &Path) -> Result<Value, &'static str> {
    let file = match std::fs::File::open(path) {
        Ok(file) => file,
        Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(json!({})),
        Err(_) => return Err("settings"),
    };
    if !file
        .metadata()
        .is_ok_and(|m| m.is_file() && m.len() <= 131072)
    {
        return Err("settings");
    }
    serde_json::from_reader(file.take(131073)).map_err(|_| "settings")
}

fn profiles(config: &Path) -> Result<Vec<PathBuf>, &'static str> {
    let profile = read(&config.join("pacafe-grok.json"))?;
    if profile == json!({}) {
        return Ok(Vec::new());
    }
    let names = profile["profiles"]
        .as_array()
        .filter(|a| a.len() <= 8)
        .ok_or("profiles")?;
    let root = config.join("pacafe-grok");
    let mut result = Vec::new();
    for name in names {
        let name = name
            .as_str()
            .filter(|s| {
                !s.is_empty()
                    && s.len() <= 60
                    && s.bytes()
                        .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
            })
            .ok_or("profiles")?;
        let path = root.join(name);
        if !result.contains(&path) {
            result.push(path);
        }
    }
    Ok(result)
}

fn bundled() -> Option<PathBuf> {
    Some(
        env::current_exe()
            .ok()?
            .with_file_name(format!("tokscale{}", env::consts::EXE_SUFFIX)),
    )
}

/// `report` is what gets uploaded, or null when no tool gave a number. `tools` stays on this computer: one line
/// for each tool, or null when the CLI's debug lines cannot be read.
pub async fn collect(config: &Path, device: &str, multi_grok: bool) -> Result<Value, &'static str> {
    collect_with(config, device, multi_grok, bundled().ok_or("quota")?).await
}

async fn collect_with(
    config: &Path,
    device: &str,
    multi_grok: bool,
    path: PathBuf,
) -> Result<Value, &'static str> {
    let settings = read(&config.join("settings.json"))?;
    let disabled: BTreeSet<String> = settings["usage"]["disabledProviders"]
        .as_array()
        .into_iter()
        .flatten()
        .filter_map(|item| item.as_str())
        .map(|id| match id.trim().to_ascii_lowercase().as_str() {
            "grok build" | "grok-build" | "grok_build" => "grok".to_string(),
            id => id.to_string(),
        })
        .collect();
    let enabled = |name: &str| !disabled.contains(name);
    let now = Utc::now();
    let stamp = now.to_rfc3339();
    let mut partial = false;
    let mut accounts = BTreeMap::new();
    let mut jobs = tokio::task::JoinSet::new();
    if multi_grok && enabled("grok-bot") {
        match profiles(config) {
            Ok(homes) => {
                for home in homes {
                    if home.is_symlink()
                        || !home.is_dir()
                        || config.join("pacafe-grok").is_symlink()
                    {
                        partial = true;
                        let state = if home.exists() {
                            "unread"
                        } else {
                            "signed-out"
                        };
                        accounts.insert(profile_name(&home), state);
                        continue;
                    }
                    let binary = path.clone();
                    let name = profile_name(&home);
                    jobs.spawn(async move { (name, usage(&binary, Some(&home)).await) });
                }
            }
            Err(_) => {
                partial = true;
                accounts.insert("pacafe-grok.json".to_string(), "unread");
            }
        }
    }
    let primary = usage(&path, None).await;
    partial |= primary.is_none();
    let mut extra = Vec::new();
    while let Some(result) = jobs.join_next().await {
        let Ok((name, reading)) = result else {
            partial = true;
            continue;
        };
        let signed_out = reading
            .as_ref()
            .and_then(|r| r.signed_out.as_ref())
            .is_some_and(|names| names.contains("Grok Bot"));
        let rows = reading.map(|r| r.rows).unwrap_or_default();
        let found = rows.iter().any(|row| row["provider"] == "Grok Bot");
        partial |= !found;
        accounts.insert(
            name,
            if found {
                "ok"
            } else if signed_out {
                "signed-out"
            } else {
                "unread"
            },
        );
        extra.extend(rows);
    }
    let (primary, signed_out) = match primary {
        Some(reading) => (reading.rows, reading.signed_out),
        None => (Vec::new(), None),
    };
    // It gave a row, but nothing in it could be used as a number.
    let answered: BTreeSet<String> = primary
        .iter()
        .filter_map(|row| row["provider"].as_str())
        .map(str::to_string)
        .collect();
    // The current account alone, before the separately signed-in ones join it.
    let current = read_names(&token_pools(primary.clone(), Vec::new(), device));
    extra.sort_by_key(|row| row["email"].as_str().unwrap_or_default().to_lowercase());
    let mut pools = token_pools(primary, extra, device);
    let mut balance = "disabled";
    if enabled("colab") {
        balance = "signed-out";
        if let Some(bin) = installed("colab") {
            let reading = run(&bin, &["usage"], None)
                .await
                .and_then(|out| colab(std::str::from_utf8(&out.stdout).ok()?, device));
            if let Some(pool) = reading {
                pools.push(pool);
                balance = "ok";
            } else {
                partial = true;
                balance = "unread";
            }
        }
    }
    // No line about any sign-in is normal for someone who turned off the tools they don't use. When most tools are left
    // without a reason, the debug format changed, and a list built from it would call them all unread.
    let told = |names: &BTreeSet<String>| {
        let open = |(id, name): &&(&str, &str)| enabled(id) && !answered.contains(*name);
        !names.is_empty() || TOOLS.iter().filter(open).count() <= TOOLS.len() / 2
    };
    let lines = signed_out.filter(told).map(|names| {
        let mut lines = tools(|id| !enabled(id), &current, &names);
        for line in lines.iter_mut().filter(|line| line["state"] == "unread") {
            if answered.contains(line["name"].as_str().unwrap_or_default()) {
                line["answered"] = json!(true);
            }
        }
        if !accounts.is_empty() {
            // The separate sign-ins stand in for a current account that is not signed in.
            lines.retain(|line| line["name"] != "Grok Bot" || line["state"] != "signed-out");
        }
        lines.extend(
            accounts
                .iter()
                .map(|(name, state)| json!({"name":"Grok Bot","account":name,"state":state})),
        );
        lines.push(tool("Colab", balance));
        lines
    });
    if pools.is_empty() && lines.is_none() {
        return Err("quota");
    }
    let report = (!pools.is_empty()).then(|| json!({"meta":{"generatedAt":stamp},"device":{"id":device},
        "contributions":[{"date":now.date_naive().to_string(),"totals":{"tokens":0,"cost":0,"messages":0},"clients":[]}],
        "quota":{"version":1,"observedAt":stamp,"pools":pools}}));
    Ok(json!({"partial":partial,"tools":lines,"report":report}))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn grok_accounts_keep_identity_without_uploading_private_fields() {
        let row = |id: &str, mail: &str, percent: f64| json!({"provider":"Grok Bot","email":mail,"account":{"id":id,"label":"PRIVATE"},"metrics":[{"label":"Weekly","remaining_percent":percent}]});
        let mut cached = row("b", "b@private.test", 97.);
        cached["freshness"] = json!({"stale":true,"fetched_at":1700000000});
        let pools = token_pools(
            vec![
                row("", "A@private.test", 98.),
                json!({"provider":"Codex","metrics":[]}),
            ],
            vec![
                row("a", "a@private.test", 98.),
                cached,
                json!({"provider":"Cursor"}),
            ],
            "dev",
        );
        assert_eq!(pools.len(), 3);
        assert_eq!(pools[0]["accountId"], account_id("Grok Bot", "a"));
        assert_eq!(pools[2]["accountId"], account_id("Grok Bot", "b"));
        assert_eq!(pools[2]["status"], "stale");
        assert_eq!(pools[2]["observedAt"], "2023-11-14T22:13:20+00:00");
        assert_eq!(pools[1]["provider"], "Codex");
        assert!(!json!(pools).to_string().to_lowercase().contains("private"));
    }

    #[test]
    fn colab_is_a_balance_even_when_zero_or_above_the_monthly_grant() {
        for amount in [0., 309.30, 1800.50] {
            let pool=colab(&format!("Current balance: {amount} compute units\nUsage rate: 1.25/hr\nActive assignments: 2"),"device").unwrap();
            assert_eq!(pool["computeUnits"]["balance"], amount);
            assert_eq!(pool["computeUnits"]["rate"], 1.25);
            assert_eq!(pool["windows"], json!([]));
        }
        assert!(colab("Current balance: NaN compute units", "device").is_none());
    }

    #[cfg(unix)]
    #[test]
    fn a_finder_launch_still_finds_tools_and_keeps_the_order_people_set() {
        let home = Path::new("/Users/fixture");
        let path = |current: &str, home| {
            search_path(OsStr::new(current), home).map(|p| p.into_string().unwrap())
        };
        assert_eq!(
            path("/usr/bin:/bin", Some(home)).unwrap(),
            "/usr/bin:/bin:/Users/fixture/.local/bin:/Users/fixture/.cargo/bin:/opt/homebrew/bin:/usr/local/bin"
        );
        assert_eq!(
            path("/usr/local/bin:/usr/bin", Some(home)).unwrap(),
            "/usr/local/bin:/usr/bin:/Users/fixture/.local/bin:/Users/fixture/.cargo/bin:/opt/homebrew/bin"
        );
        // An empty entry means the current folder, which must not be searched.
        assert!(
            path(":/usr/bin", Some(home))
                .unwrap()
                .starts_with("/usr/bin:/Users/")
        );
        assert_eq!(path("", Some(home)), None);
        assert_eq!(path("/usr/bin", None), None);
    }

    #[cfg(unix)]
    #[test]
    fn profiles_run_only_bundled_cli_and_keep_partial_success() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        let config = env::temp_dir().join(format!(
            "pacafe-usage-{}-{}",
            std::process::id(),
            Utc::now().timestamp_micros()
        ));
        fs::create_dir_all(config.join("pacafe-grok/job")).unwrap();
        fs::write(
            config.join("settings.json"),
            r#"{"usage":{"disabledProviders":["colab"]}}"#,
        )
        .unwrap();
        fs::write(
            config.join("pacafe-grok.json"),
            r#"{"profiles":["job","missing","job"]}"#,
        )
        .unwrap();
        let bin = config.join("tokscale");
        fs::write(&bin,r#"#!/bin/sh
test "$*" = "--no-spinner usage --json" || exit 1
case "$HOME:$PATH" in
  */pacafe-grok/job:*) ;;
  *:*/usr/local/bin*) ;;
  *) exit 1 ;;
esac
case "$HOME" in
  */pacafe-grok/job) email=job@example.test ;;
  *) email=primary@example.test ;;
esac
printf '[{"provider":"Grok Bot","email":"%s","metrics":[{"label":"Weekly","remaining_percent":87}]}]' "$email"
"#).unwrap();
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o700)).unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        for multi in [false, true] {
            let v = runtime
                .block_on(collect_with(&config, "fixture", multi, bin.clone()))
                .unwrap();
            assert_eq!(v["partial"], multi);
            assert_eq!(
                v["report"]["quota"]["pools"].as_array().unwrap().len(),
                if multi { 2 } else { 1 }
            );
            assert!(!v.to_string().contains("example.test"));
            // This CLI refuses `--debug`: the numbers still arrive and only the list is missing.
            assert!(v["tools"].is_null());
        }
        fs::write(
            config.join("pacafe-grok.json"),
            r#"{"profiles":["../escape"]}"#,
        )
        .unwrap();
        assert!(profiles(&config).is_err());
        fs::remove_dir_all(config).unwrap();
    }

    #[test]
    fn debug_lines_that_changed_give_no_list() {
        let line = "\u{1b}[34mDEBUG\u{1b}[0m usage provider filtered out: no credentials detected \u{1b}[3mprovider\u{1b}[0m\u{1b}[2m=\u{1b}[0m\"Warp/Oz\" probes=[]";
        assert_eq!(
            signed_out(line.as_bytes()),
            BTreeSet::from(["Warp/Oz".to_string()])
        );
        for other in [
            "",
            "DEBUG provider skipped provider=\"Warp/Oz\"",
            "usage provider filtered out: no credentials detected name=Warp",
        ] {
            assert!(signed_out(other.as_bytes()).is_empty());
        }
    }

    #[cfg(unix)]
    #[test]
    fn turning_off_every_unused_tool_keeps_the_list() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        let config = env::temp_dir().join(format!(
            "pacafe-off-{}-{}",
            std::process::id(),
            Utc::now().timestamp_micros()
        ));
        fs::create_dir_all(&config).unwrap();
        let bin = config.join("tokscale");
        // Silent on stderr: either nothing is signed out, or the debug format changed.
        fs::write(&bin, "#!/bin/sh\necho '[]'\n").unwrap();
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o700)).unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let collect = |off: Vec<&str>| {
            fs::write(
                config.join("settings.json"),
                json!({"usage":{"disabledProviders":off}}).to_string(),
            )
            .unwrap();
            runtime.block_on(collect_with(&config, "fixture", false, bin.clone()))
        };
        let mut unused: Vec<_> = TOOLS
            .iter()
            .map(|(id, _)| *id)
            .filter(|id| *id != "grok")
            .collect();
        unused.push("colab");
        let reading = collect(unused).unwrap();
        let lines = reading["tools"].as_array().unwrap();
        assert!(lines.contains(&tool("Grok", "unread")));
        assert_eq!(
            lines
                .iter()
                .filter(|line| line["state"] == "disabled")
                .count(),
            TOOLS.len()
        );
        assert!(collect(vec!["colab"]).is_err());
        fs::remove_dir_all(config).unwrap();
    }

    #[test]
    fn a_tool_the_list_does_not_know_still_gets_a_line() {
        let names = |list: &[&str]| list.iter().map(|n| n.to_string()).collect();
        let lines = tools(|_| false, &names(&["New A"]), &names(&["New B"]));
        assert_eq!(lines.len(), TOOLS.len() + 2);
        assert!(lines.contains(&tool("New A", "ok")));
        assert!(lines.contains(&tool("New B", "signed-out")));
    }

    #[cfg(unix)]
    #[test]
    fn every_tool_gets_one_line_that_says_why_it_has_no_number() {
        use std::fs;
        use std::os::unix::fs::PermissionsExt;
        let config = env::temp_dir().join(format!(
            "pacafe-tools-{}-{}",
            std::process::id(),
            Utc::now().timestamp_micros()
        ));
        fs::create_dir_all(config.join("pacafe-grok/job")).unwrap();
        fs::create_dir_all(config.join("pacafe-grok/out")).unwrap();
        fs::write(
            config.join("settings.json"),
            r#"{"usage":{"disabledProviders":[" Antigravity ","colab"]}}"#,
        )
        .unwrap();
        fs::write(
            config.join("pacafe-grok.json"),
            r#"{"profiles":["job","out"]}"#,
        )
        .unwrap();
        let bin = config.join("tokscale");
        fs::write(&bin, r#"#!/bin/sh
off() { printf '\033[2mnow\033[0m DEBUG usage provider filtered out: no credentials detected \033[3mprovider\033[0m\033[2m=\033[0m"%s" probes=[]\n' "$1" >&2; }
case "$HOME" in
  */pacafe-grok/job) echo '[{"provider":"Grok Bot","email":"job@example.test","metrics":[{"label":"Weekly","remaining_percent":87}]}]'; exit ;;
  */pacafe-grok/out) off "Grok Bot"; echo '[]'; exit ;;
esac
if [ "$*" = "--no-spinner usage" ]; then
  echo x >> "$(dirname "$0")/plain"
  echo "Grok (me@example.test): No Grok token found. Run 'grok login'. — skipped" >&2
  echo "Copilot: request timed out — skipped" >&2
  exit
fi
for name in Z.ai Amp Devin Factory "Grok Bot" Kimi MiniMax "MiniMax Token Plan" Warp/Oz Sakana "OpenCode Go"; do off "$name"; done
echo '[{"provider":"Claude","metrics":[{"label":"Weekly","remaining_percent":16}]},{"provider":"Codex","metrics":[]},{"provider":"Cursor","email":"c@example.test","metrics":[{"label":"Weekly","remaining_percent":86}]}]'
"#).unwrap();
        fs::set_permissions(&bin, fs::Permissions::from_mode(0o700)).unwrap();
        let runtime = tokio::runtime::Runtime::new().unwrap();
        let mut v = runtime
            .block_on(collect_with(&config, "fixture", true, bin.clone()))
            .unwrap();
        let state = |v: &Value, name: &str, account: Value| {
            let found: Vec<_> = v["tools"]
                .as_array()
                .unwrap()
                .iter()
                .filter(|line| line["name"] == name && line["account"] == account)
                .map(|line| line["state"].as_str().unwrap().to_string())
                .collect();
            assert!(found.len() < 2, "{name} is listed twice");
            found.first().cloned()
        };
        let one = |v: &Value, name: &str| state(v, name, Value::Null).unwrap();
        assert_eq!(one(&v, "Claude"), "ok");
        // It answered, but with no window to read.
        assert_eq!(one(&v, "Codex"), "unread");
        assert_eq!(one(&v, "Antigravity"), "disabled");
        assert_eq!(one(&v, "Colab"), "disabled");
        assert_eq!(one(&v, "Warp/Oz"), "signed-out");
        assert_eq!(one(&v, "Grok"), "unread");
        assert_eq!(state(&v, "Grok Bot", Value::Null), None);
        assert_eq!(state(&v, "Grok Bot", json!("job")).unwrap(), "ok");
        assert_eq!(state(&v, "Grok Bot", json!("out")).unwrap(), "signed-out");
        assert!(!v["report"].to_string().contains("tools"));
        for _ in 0..2 {
            let mut again = v.clone();
            runtime.block_on(explain_with(&mut again, &bin));
            assert_eq!(one(&again, "Grok"), "signed-out");
            assert_eq!(one(&again, "Copilot"), "unread");
            assert_eq!(one(&again, "Codex"), "unread");
            assert!(!again["tools"].to_string().contains("example.test"));
            assert_eq!(fs::read_to_string(config.join("plain")).unwrap(), "x\n");
        }
        // Once every tool reads, the kept answer is dropped and the next failure is asked about again.
        let mut fine = json!({"tools":[tool("Grok", "ok")]});
        runtime.block_on(explain_with(&mut fine, &bin));
        runtime.block_on(explain_with(&mut v.clone(), &bin));
        assert_eq!(fs::read_to_string(config.join("plain")).unwrap(), "x\nx\n");
        v["tools"] = Value::Null;
        runtime.block_on(explain_with(&mut v, &bin));
        assert!(v["tools"].is_null());
        fs::remove_dir_all(config).unwrap();
    }

    #[test]
    fn two_groups_of_one_provider_stay_two_cards_and_one_line() {
        let group = |id: &str, left: f64| json!({"provider":"Antigravity","account":{"id":id,"label":id},"metrics":[{"label":"Weekly","remaining_percent":left},{"label":"5h","remaining_percent":100}]});
        let pools = token_pools(
            vec![
                group("gemini-models", 97.4),
                group("claude-and-gpt-models", 100.),
            ],
            Vec::new(),
            "dev",
        );
        assert_eq!(pools.len(), 2);
        assert_ne!(pools[0]["accountId"], pools[1]["accountId"]);
        let lines = tools(|_| false, &read_names(&pools), &BTreeSet::new());
        let named: Vec<_> = lines
            .iter()
            .filter(|l| l["name"] == "Antigravity")
            .collect();
        assert_eq!(named, [&tool("Antigravity", "ok")]);
    }

    #[test]
    fn silence_is_not_a_failure() {
        let unread = ["Grok Bot", "Grok", "MiniMax"].map(str::to_string);
        let output = |stdout: &str, stderr: &str| Output {
            stdout: stdout.into(),
            stderr: stderr.into(),
        };
        let found = reasons(
            &output(
                "",
                "MiniMax Token Plan: timed out — skipped\nGrok: No Grok token found. Run 'grok login'. — skipped\nMiniMax: request timed out — skipped",
            ),
            &unread,
        );
        assert_eq!(
            found,
            BTreeMap::from([
                ("Grok Bot".to_string(), "no-quota"),
                ("Grok".to_string(), "signed-out"),
            ])
        );
        // A card this time means the first try failed, whatever the tool said then.
        for title in [
            "│ Grok Bot                 │",
            "│ Grok Bot (me@example.test) │",
        ] {
            assert_eq!(
                reasons(
                    &output(title, "Grok Bot (b@example.test): login — skipped"),
                    &unread
                ),
                BTreeMap::from([
                    ("Grok".to_string(), "no-quota"),
                    ("MiniMax".to_string(), "no-quota"),
                ])
            );
        }
    }

    #[test]
    fn only_a_single_weekly_cursor_number_may_cover_grok_bot() {
        let report = |pools: Value| json!({"quota":{"pools":pools}});
        let cursor = |labels: &[&str]| json!({"provider":"Cursor","accountId":"abc","status":"ok","windows":labels.iter().map(|l| json!({"label":l})).collect::<Vec<_>>()});
        assert_eq!(
            weekly_cursor(&report(json!([cursor(&["Weekly"])]))).as_deref(),
            Some("abc")
        );
        for other in [
            report(json!([cursor(&["Auto", "API"])])),
            report(json!([cursor(&["Monthly"])])),
            report(json!([cursor(&["Weekly"]), cursor(&["Weekly"])])),
            report(json!([])),
            Value::Null,
        ] {
            assert_eq!(weekly_cursor(&other), None);
        }
    }

    #[test]
    fn grok_bot_is_tied_to_cursor_only_when_the_cli_was_silent_about_it() {
        let lines = || {
            vec![
                tool("Cursor", "ok"),
                tool("Grok Bot", "unread"),
                json!({"name":"Grok Bot","account":"job","state":"ok"}),
            ]
        };
        let silent = BTreeMap::from([("Grok Bot".to_string(), "no-quota")]);
        let mut shared = lines();
        mark(&mut shared, &silent, Some("abc".into()));
        assert_eq!(
            json!(shared),
            json!([
                {"name":"Cursor","state":"ok","with":"Grok Bot","accountId":"abc"},
                {"name":"Grok Bot","state":"no-quota","with":"Cursor"},
                {"name":"Grok Bot","account":"job","state":"ok"},
            ])
        );
        let mut own = lines();
        mark(&mut own, &silent, None);
        assert_eq!(own[1], tool("Grok Bot", "no-quota"));
        assert_eq!(own[0], tool("Cursor", "ok"));
        let mut failed = lines();
        mark(&mut failed, &BTreeMap::new(), Some("abc".into()));
        assert_eq!(failed, lines());
    }
}
