mod game;
mod platform;
mod render;

use std::path::PathBuf;

fn run() -> Result<(), String> {
    let mut args = std::env::args_os().skip(1);
    let Some(option) = args.next() else {
        return platform::play(None, None, false);
    };
    match option.to_str() {
        Some("--demo") if args.next().is_none() => platform::play(None, None, true),
        Some("--smoke") if args.next().is_none() => {
            platform::smoke();
            Ok(())
        }
        Some("--benchmark" | "--screen-benchmark") => {
            let n = match args.next() {
                Some(v) => v
                    .to_str()
                    .and_then(|x| x.parse::<u32>().ok())
                    .filter(|x| (1..=3600).contains(x))
                    .ok_or("benchmark length must be 1..3600")?,
                None => 240,
            };
            if args.next().is_some() {
                return Err("too many arguments".into());
            }
            if option == "--screen-benchmark" {
                platform::play(None, Some(n), false)
            } else {
                platform::benchmark(n)
            }
        }
        Some("--capture" | "--capture-demo") => {
            let path = PathBuf::from(args.next().ok_or("--capture needs a PNG output path")?);
            let ticks = match args.next() {
                None => 100,
                Some(t) => t
                    .to_str()
                    .and_then(|s| s.parse::<u32>().ok())
                    .filter(|t| *t <= 3600)
                    .ok_or("capture tick must be 0..3600")?,
            };
            if args.next().is_some() {
                return Err("too many arguments".into());
            }
            platform::play(Some((path, ticks)), None, option == "--capture-demo")
        }
        _ => {
            Err("usage: qutefg [--demo | --smoke | --benchmark [FRAMES] | --screen-benchmark [FRAMES] | --capture FILE.png [TICK] | --capture-demo FILE.png [TICK]]".into())
        }
    }
}

fn main() -> std::process::ExitCode {
    match run() {
        Ok(()) => std::process::ExitCode::SUCCESS,
        Err(message) => {
            eprintln!("qutefg: {message}");
            std::process::ExitCode::FAILURE
        }
    }
}
