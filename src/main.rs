mod game;
mod platform;
mod render;

use std::path::PathBuf;

fn run() -> Result<(), String> {
    let mut args = std::env::args_os().skip(1);
    let Some(option) = args.next() else {
        return platform::play(None);
    };
    match option.to_str() {
        Some("--smoke") if args.next().is_none() => {
            platform::smoke();
            Ok(())
        }
        Some("--capture") => {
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
            platform::play(Some((path, ticks)))
        }
        _ => Err("usage: qutefg [--smoke | --capture FILE.png [TICK]]".into()),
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
