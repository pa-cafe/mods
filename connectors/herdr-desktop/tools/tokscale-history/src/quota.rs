use chrono::{DateTime, Utc};
use serde_json::{Value, json};
use sha2::{Digest, Sha256};
use std::io::Read;
use std::{
    env,
    ffi::{OsStr, OsString},
    path::{Path, PathBuf},
    process::Stdio,
    time::Duration,
};
use tokio::{io::AsyncReadExt, process::Command, time::timeout};

const USAGE_ARGS: &[&str] = &["--no-spinner", "usage", "--json"];

async fn run(path: &Path, args: &[&str], profile: Option<&Path>) -> Option<Vec<u8>> {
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
        .stderr(Stdio::null())
        .spawn()
        .ok()?;
    timeout(Duration::from_secs(45), async {
        let mut bytes = Vec::new();
        child
            .stdout
            .take()?
            .take(524289)
            .read_to_end(&mut bytes)
            .await
            .ok()?;
        if bytes.len() > 524288 || !child.wait().await.ok()?.success() {
            return None;
        }
        Some(bytes)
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

async fn usage(path: &Path, profile: Option<&Path>) -> Option<Vec<Value>> {
    serde_json::from_slice(&run(path, USAGE_ARGS, profile).await?).ok()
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

pub async fn collect(config: &Path, device: &str, multi_grok: bool) -> Result<Value, &'static str> {
    let path = env::current_exe()
        .map_err(|_| "quota")?
        .with_file_name(format!("tokscale{}", env::consts::EXE_SUFFIX));
    collect_with(config, device, multi_grok, path).await
}

async fn collect_with(
    config: &Path,
    device: &str,
    multi_grok: bool,
    path: PathBuf,
) -> Result<Value, &'static str> {
    let settings = read(&config.join("settings.json"))?;
    let enabled = |name: &str| {
        !settings["usage"]["disabledProviders"]
            .as_array()
            .into_iter()
            .flatten()
            .any(|item| {
                item.as_str()
                    .is_some_and(|v| v.trim().eq_ignore_ascii_case(name))
            })
    };
    let now = Utc::now();
    let stamp = now.to_rfc3339();
    let mut partial = false;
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
                        continue;
                    }
                    let binary = path.clone();
                    jobs.spawn(async move { usage(&binary, Some(&home)).await });
                }
            }
            Err(_) => partial = true,
        }
    }
    let primary = usage(&path, None).await;
    partial |= primary.is_none();
    let mut extra = Vec::new();
    while let Some(result) = jobs.join_next().await {
        let rows = result.ok().flatten().unwrap_or_default();
        partial |= !rows.iter().any(|row| row["provider"] == "Grok Bot");
        extra.extend(rows);
    }
    extra.sort_by_key(|row| row["email"].as_str().unwrap_or_default().to_lowercase());
    let mut pools = token_pools(primary.unwrap_or_default(), extra, device);
    if enabled("colab") {
        if let Some(bin) = installed("colab") {
            let reading = run(&bin, &["usage"], None)
                .await
                .and_then(|bytes| colab(std::str::from_utf8(&bytes).ok()?, device));
            if let Some(pool) = reading {
                pools.push(pool)
            } else {
                partial = true;
            }
        }
    }
    if pools.is_empty() {
        return Err("quota");
    }
    Ok(
        json!({"partial":partial,"report":{"meta":{"generatedAt":stamp},"device":{"id":device},
        "contributions":[{"date":now.date_naive().to_string(),"totals":{"tokens":0,"cost":0,"messages":0},"clients":[]}],
        "quota":{"version":1,"observedAt":stamp,"pools":pools}}}),
    )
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
        }
        fs::write(
            config.join("pacafe-grok.json"),
            r#"{"profiles":["../escape"]}"#,
        )
        .unwrap();
        assert!(profiles(&config).is_err());
        fs::remove_dir_all(config).unwrap();
    }
}
