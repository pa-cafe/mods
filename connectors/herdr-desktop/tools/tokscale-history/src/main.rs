use fs2::FileExt;

use pacafe_tokscale_history::{ScannerSettings, history, quota};
use std::fs::OpenOptions;
use std::io::{self, Read, Write};

fn main() -> Result<(), &'static str> {
    let mut args = std::env::args_os().skip(1);
    if let Some(action) = args.next() {
        if action == "--quota" {
            let device = args
                .next()
                .and_then(|s| s.into_string().ok())
                .filter(|s| !s.is_empty() && s.len() <= 96)
                .ok_or("device")?;
            if args.next().is_some() {
                return Err("Unexpected arguments");
            }
            let config = std::env::var_os("TOKSCALE_CONFIG_DIR")
                .map(std::path::PathBuf::from)
                .filter(|p| p.is_absolute())
                .ok_or("config")?;
            let runtime = tokio::runtime::Runtime::new().map_err(|_| "runtime")?;
            let result = runtime.block_on(quota::collect(&config, &device, true))?;
            if result["report"].is_null() {
                return Err("quota");
            }
            println!("{result}");
            return Ok(());
        }
        if action != "--hold-lock" {
            return Err("Invalid scanner operation");
        }
        let file = args.next().ok_or("Missing lock path")?;
        if args.next().is_some() {
            return Err("Invalid lock path");
        }
        let lock = OpenOptions::new()
            .read(true)
            .write(true)
            .create(true)
            .truncate(false)
            .open(file)
            .map_err(|_| "Failed to open local lock")?;
        if FileExt::try_lock_exclusive(&lock).is_err() {
            println!("busy");
            return Ok(());
        }
        println!("locked");
        io::stdout()
            .flush()
            .map_err(|_| "Could not report local lock")?;
        // The OS releases the advisory lock when the process exits. The Node
        // parent's stdin pipe closes even when it quits or is forcibly killed.
        let _ = io::stdin().read(&mut [0_u8]);
        return Ok(());
    }
    if std::env::var("TOKSCALE_PRICING_CACHE_ONLY").as_deref() != Ok("1")
        || std::env::var_os("TOKSCALE_CONFIG_DIR").is_none()
    {
        return Err("Offline cache sandbox is required");
    }
    // Read scanner options only; produce no transcript/context, network call, or credentials.
    let mut scanner = String::new();
    io::stdin()
        .take(64 * 1024)
        .read_to_string(&mut scanner)
        .map_err(|_| "Unable to read scanner settings")?;
    let scanner_settings: ScannerSettings =
        serde_json::from_str(&scanner).map_err(|_| "Invalid scanner settings")?;
    let runtime = tokio::runtime::Runtime::new().map_err(|_| "Unable to start parser")?;
    let graph = runtime.block_on(history(scanner_settings, true))?;
    println!("{graph}");
    Ok(())
}
