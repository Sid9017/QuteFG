//! The only boundary between wall-clock time, Gizlet controls and the 60 Hz duel.
#[cfg(all(feature = "gizlet-os", target_os = "linux"))]
mod headless;

mod aa;
use std::{
    ffi::CString,
    path::{Path, PathBuf},
    time::Instant,
};

use gizlet_device_input::{Button, Frame, Input, BUTTONS};
use raylib_sys as rl;

use crate::{
    game::{Command, Duel},
    render::Renderer,
};

const W: i32 = 640;
const H: i32 = 360; // 16:9 playfield, like the browser arena
const PANEL_H: i32 = 480; // R36S panel and canonical desktop capture
const STEP: f64 = 1.0 / 60.0;

#[derive(Default)]
struct Controls {
    held: [bool; BUTTONS],
    pending: [bool; BUTTONS],
    axis: f32,
}

impl Controls {
    fn poll(&mut self, frame: &Frame) {
        for i in 0..BUTTONS {
            let down = frame.mapped.buttons[i];
            // Keep short evdev taps even when no simulation tick runs this frame.
            self.pending[i] |= frame.presses[i] || down && !self.held[i];
            self.held[i] = down;
        }
        let left = frame.mapped.down(Button::Left);
        let right = frame.mapped.down(Button::Right);
        self.axis = if left || right {
            (i32::from(right) - i32::from(left)) as f32
        } else {
            frame.mapped.sticks[0].0.clamp(-1., 1.)
        };
    }

    fn take(&mut self, b: Button) -> bool {
        std::mem::take(&mut self.pending[b as usize])
    }

    fn tick_command(&mut self) -> Command {
        Command {
            axis: self.axis,
            light: self.take(Button::A),
            heavy: self.take(Button::B),
            kick: self.take(Button::L1),
            jump: self.take(Button::X),
            guard: self.held[Button::Y as usize],
            skill: self.take(Button::R1),
        }
    }
}

// A repeatable input trace for display-free package smoke and desktop frame captures.
fn demo_tick(duel: &mut Duel, controls: &mut Controls, tick: u32) {
    let n = tick % 180;
    let mut frame = Frame::default();
    for (b, down) in [
        (Button::Right, n < 70),
        (Button::Left, (100..118).contains(&n)),
        (Button::X, n == 47),
        (Button::A, n == 58 || n == 128),
        (Button::B, n == 82),
        (Button::R1, n == 145),
        (Button::L1, n == 24),
        (Button::Y, (103..122).contains(&n)),
    ] {
        frame.mapped.buttons[b as usize] = down;
    }
    controls.poll(&frame);
    duel.tick(controls.tick_command());
}

// The local visual preview repeats two representative exchanges using the
// same inputs, contact tests and state transitions as a live duel.
fn showcase_tick(duel: &mut Duel, tick: u32) {
    use crate::game::Action;
    let n = tick % 420;
    let quiet = Command::default();
    if n == 0 || n == 192 {
        *duel = Duel::new();
        duel.fighters[0].x = -0.9;
        duel.fighters[1].x = if n == 0 { 1.0 } else { 0. };
    }
    if n < 192 {
        duel.tick_with(
            quiet,
            Some(Command {
                skill: n == 24,
                ..quiet
            }),
        );
    } else {
        let t = n - 192;
        let [link, pika] = duel.fighters;
        let gap = link.x - pika.x;
        let axis = if link.can_rejump()
            || ((link.is_rejumping() || gap > 0.) && gap < 0.72)
            || gap < -0.07
        {
            1.
        } else {
            0.
        };
        let attack = gap > 0.
            && link.y == 0.
            && link.facing < 0.
            && matches!(link.action, Action::Idle | Action::Walk);
        duel.tick_with(
            Command {
                jump: t == 12 || link.can_rejump(),
                axis: if t < 12 { 0. } else { axis },
                heavy: attack && (t % 18 == 0),
                ..quiet
            },
            Some(Command {
                guard: true,
                ..quiet
            }),
        );
    }
}

pub fn smoke() {
    let mut duel = Duel::new();
    let mut controls = Controls::default();
    let mut saw_damage = false;
    for i in 0..3600 {
        demo_tick(&mut duel, &mut controls, i);
        saw_damage |= duel.fighters.iter().any(|f| f.hp < crate::game::MAX_HP);
    }
    assert!(saw_damage, "smoke replay did not connect a hit");
    let rounds = duel.round;
    duel.reset();
    assert!(duel.fighters.iter().all(|f| f.hp == crate::game::MAX_HP));
    println!(
        "qutefg: 3600 offline ticks, combat damage, {rounds} round(s), reset OK (display-free)"
    );
}

struct Window;
impl Drop for Window {
    fn drop(&mut self) {
        unsafe { rl::CloseWindow() }
    }
}
struct Canvas(rl::RenderTexture2D);
impl Drop for Canvas {
    fn drop(&mut self) {
        unsafe { rl::UnloadRenderTexture(self.0) }
    }
}

impl Canvas {
    fn new(w: i32, h: i32) -> Result<Self, String> {
        let raw = unsafe { rl::LoadRenderTexture(w, h) };
        if !unsafe { rl::IsRenderTextureValid(raw) && rl::rlFramebufferComplete(raw.id) } {
            return Err(format!("could not allocate {w}x{h} framebuffer"));
        }
        unsafe {
            rl::SetTextureFilter(
                raw.texture,
                rl::TextureFilter::TEXTURE_FILTER_BILINEAR as i32,
            );
        }
        Ok(Self(raw))
    }

    fn save(&self, path: &Path) -> Result<(), String> {
        let filename = CString::new(path.as_os_str().as_encoded_bytes())
            .map_err(|_| "invalid capture path")?;
        unsafe {
            let mut image = rl::LoadImageFromTexture(self.0.texture);
            if !rl::IsImageValid(image) {
                return Err("could not read rendered pixels".into());
            }
            rl::ImageFlipVertical(&mut image);
            let ok = rl::ExportImage(image, filename.as_ptr());
            rl::UnloadImage(image);
            if !ok {
                return Err(format!("could not save {}", path.display()));
            }
        }
        Ok(())
    }

    // Present one resolved texture, fitting the playfield inside the panel.
    fn present(&self, w: i32, h: i32) {
        let s = (w as f32 / W as f32).min(h as f32 / H as f32);
        let (dw, dh) = (W as f32 * s, H as f32 * s);
        let t = self.0.texture;
        unsafe {
            rl::ClearBackground(rl::Color {
                r: 18,
                g: 18,
                b: 32,
                a: 255,
            });
            rl::DrawTexturePro(
                t,
                rl::Rectangle {
                    x: 0.,
                    y: 0.,
                    width: t.width as f32,
                    height: -(t.height as f32),
                },
                rl::Rectangle {
                    x: (w as f32 - dw) * 0.5,
                    y: (h as f32 - dh) * 0.5,
                    width: dw,
                    height: dh,
                },
                rl::Vector2 { x: 0., y: 0. },
                0.,
                rl::Color {
                    r: 255,
                    g: 255,
                    b: 255,
                    a: 255,
                },
            );
        }
    }
}

struct Playfield {
    image: Canvas,
    coverage: Option<aa::Msaa>,
}
impl Playfield {
    fn new() -> Result<Self, String> {
        let native = std::env::var("QUTEFG_AA").as_deref() == Ok("native");
        let (rw, rh) = if cfg!(feature = "gizlet-os") {
            match std::env::var("QUTEFG_RES").as_deref() {
                Ok("576") => (576, 324),
                Ok("512") => (512, 288),
                Ok("448") => (448, 252),
                _ => (W, H),
            }
        } else {
            (W, H)
        };
        let coverage = if native { None } else { aa::Msaa::new(rw, rh) };
        let (w, h) = if coverage.is_some() || native {
            (rw, rh)
        } else {
            (800, 450)
        };
        let image = Canvas::new(w, h)?;
        eprintln!(
            "qutefg: graphics={} playfield={}x{} AA={}",
            aa::driver(),
            w,
            h,
            coverage.as_ref().map_or_else(
                || if native {
                    "native (diagnostic override)"
                } else {
                    "1.25x supersampling (MSAA unavailable)"
                }
                .to_owned(),
                |ms| format!("{}x coverage MSAA", ms.samples)
            )
        );
        Ok(Self { image, coverage })
    }
    fn render(&self, renderer: &mut Renderer, duel: &Duel) {
        renderer.prepare(duel);
        self.draw_scene(renderer, duel);
        self.resolve();
    }
    fn draw_scene(&self, renderer: &mut Renderer, duel: &Duel) {
        let dest = self.image.0;
        let target = self.coverage.as_ref().map_or(dest, |ms| ms.target(dest));
        unsafe {
            rl::BeginTextureMode(target);
        }
        renderer.draw(duel, dest.texture.width, dest.texture.height);
        unsafe {
            rl::EndTextureMode();
        }
    }
    fn resolve(&self) {
        if let Some(ms) = &self.coverage {
            ms.resolve(self.image.0);
        }
    }
    fn present(&self, w: i32, h: i32) {
        self.image.present(w, h)
    }
}

fn capture_frame(path: &Path, ticks: u32, show: bool, showcase: bool) -> Result<(), String> {
    let mut renderer = Renderer::new()?;
    let scene = Playfield::new()?;
    let panel = Canvas::new(W, PANEL_H)?;
    let mut duel = Duel::new();
    let mut controls = Controls::default();
    for i in 0..ticks {
        if showcase {
            showcase_tick(&mut duel, i);
        } else {
            demo_tick(&mut duel, &mut controls, i);
        }
    }
    if show {
        unsafe {
            rl::BeginDrawing();
        }
    }
    scene.render(&mut renderer, &duel);
    unsafe {
        rl::BeginTextureMode(panel.0);
    }
    scene.present(W, PANEL_H); // same GPU downsample and margins as the R36S display
    unsafe {
        rl::EndTextureMode();
    }
    if show {
        unsafe {
            scene.present(rl::GetScreenWidth(), rl::GetScreenHeight());
            rl::EndDrawing();
        }
    }
    panel.save(path)?;
    save_pose(path, ticks, &duel)
}

// Reference captures can drive the web pose sampler from exactly the native frame.
fn save_pose(path: &Path, ticks: u32, duel: &Duel) -> Result<(), String> {
    use crate::game::{Action, Kind};
    let fighters = duel.fighters.map(|f| {
        let id = match f.kind {
            Kind::Link => "link",
            Kind::Pikachu => "pikachu",
        };
        let action = match f.action {
            Action::Idle => "idle",
            Action::Walk => "walk",
            Action::Jump => "jump",
            Action::Light => "light",
            Action::Heavy => "heavy",
            Action::Kick => "kick",
            Action::AirLight => "airLight",
            Action::AirHeavy => "airHeavy",
            Action::Guard => "guard",
            Action::Skill => "skill",
            Action::Hurt => "hurt",
            Action::Ko => "ko",
        };
        format!(
            r#"{{"id":"{id}","x":{},"y":{},"dir":{},"action":"{action}","phase":{}}}"#,
            f.x,
            f.y,
            f.facing,
            f.action.phase(f.pose_frame())
        )
    });
    let [a, b] = fighters;
    std::fs::write(
        path.with_extension("pose.json"),
        format!(
            "{{\"tick\":{ticks},\"fighters\":[{a},{b}],\"shock\":{}}}\n",
            duel.shock
        ),
    )
    .map_err(|e| format!("could not save capture pose: {e}"))
}

// Only benchmark mode synchronizes the GPU. These numbers measure an animated
// scene, combat logic, color resolve and presentation draw, not KMS page flips.
fn benchmark_frames(frames: u32) -> Result<(), String> {
    let canvas = Playfield::new()?;
    let panel = Canvas::new(W, PANEL_H)?;
    let mut renderer = Renderer::new()?;
    let mut duel = Duel::new();
    let mut controls = Controls::default();
    let mut times = Vec::with_capacity(frames as usize);
    let separate = std::env::var_os("QUTEFG_PROFILE").is_some();
    let mut stages = [0.0; 5];
    for i in 0..frames + 30 {
        let start = Instant::now();
        let mut clock = start;
        let mut mark = |pass: usize| {
            if separate {
                aa::finish();
                let now = Instant::now();
                if i >= 30 {
                    stages[pass] += now.duration_since(clock).as_secs_f64() * 1000.;
                }
                clock = now;
            }
        };
        demo_tick(&mut duel, &mut controls, i);
        mark(0);
        renderer.prepare(&duel);
        mark(1);
        canvas.draw_scene(&mut renderer, &duel);
        mark(2);
        canvas.resolve();
        mark(3);
        unsafe {
            rl::BeginTextureMode(panel.0);
        }
        canvas.present(W, PANEL_H);
        unsafe {
            rl::EndTextureMode();
        }
        if separate {
            mark(4)
        } else {
            aa::finish()
        }
        if i >= 30 {
            times.push(start.elapsed().as_secs_f64() * 1000.);
        }
    }
    if separate {
        eprintln!("qutefg: synchronized passes (ms/frame, diagnostic only) sim={:.2} prepare+shadow={:.2} scene={:.2} resolve={:.2} present={:.2}",stages[0]/frames as f64,stages[1]/frames as f64,stages[2]/frames as f64,stages[3]/frames as f64,stages[4]/frames as f64);
    }
    report("benchmark (GPU-synchronized, offscreen)", &mut times);
    Ok(())
}
pub fn benchmark(frames: u32) -> Result<(), String> {
    #[cfg(all(feature = "gizlet-os", target_os = "linux"))]
    let _context = headless::Context::new()?;
    #[cfg(not(all(feature = "gizlet-os", target_os = "linux")))]
    let _window = {
        unsafe {
            rl::SetConfigFlags(rl::ConfigFlags::FLAG_WINDOW_HIDDEN as u32);
            rl::InitWindow(W, PANEL_H, c"QuteFG bench".as_ptr());
        }
        if !unsafe { rl::IsWindowReady() } {
            return Err("could not open benchmark display".into());
        }
        Window
    };
    benchmark_frames(frames)
}
fn report(label: &str, times: &mut [f64]) {
    times.sort_unstable_by(f64::total_cmp);
    let n = times.len();
    let avg = times.iter().sum::<f64>() / n as f64;
    let over = times.iter().filter(|&&ms| ms > 25.).count();
    eprintln!(
        "qutefg: {label}: n={n} avg={avg:.2}ms fps={:.1} p95={:.2}ms >25ms={over}/{n}",
        1000. / avg,
        times[(95 * n).div_ceil(100) - 1]
    );
}

pub fn play(
    capture: Option<(PathBuf, u32)>,
    screen_benchmark: Option<u32>,
    mut autoplay: bool,
) -> Result<(), String> {
    #[cfg(all(feature = "gizlet-os", target_os = "linux"))]
    if let Some((path, ticks)) = &capture {
        let _context = headless::Context::new()?;
        return capture_frame(path, *ticks, false, autoplay);
    }
    unsafe {
        #[cfg(not(feature = "gizlet-os"))]
        rl::SetConfigFlags(rl::ConfigFlags::FLAG_WINDOW_RESIZABLE as u32);
        let (w, h) = if cfg!(feature = "gizlet-os") {
            (0, 0)
        } else {
            (W, PANEL_H)
        };
        rl::InitWindow(w, h, c"QuteFG".as_ptr());
        if !rl::IsWindowReady() {
            return Err("raylib could not open a display".into());
        }
        rl::SetTargetFPS(60);
    }
    let _window = Window;
    if let Some((path, ticks)) = capture {
        return capture_frame(&path, ticks, true, autoplay);
    }
    let canvas = Playfield::new()?;
    let mut renderer = Renderer::new()?;
    let mut duel = Duel::new();
    let mut controls = Controls::default();
    let mut input = Input::default(); // mapping + GIZLET_SWAP_AB supplied by the launcher
    let start = Instant::now();
    let mut last = 0.;
    let mut debt = 0.;
    let mut screen_times = Vec::new();
    let mut previous_swap = Instant::now();
    let mut swaps = 0u32;
    let mut demo_frame = 0u32;
    let mut replay = Controls::default();
    let mut frame_times = Vec::with_capacity(240);
    let verbose = std::env::var_os("QUTEFG_PERF").is_some();
    while !unsafe { rl::WindowShouldClose() } {
        let now = start.elapsed().as_secs_f64();
        // Do not simulate minutes of old input after suspension or a debugger stop.
        let interval = now - last;
        if last > 0. && interval > 0. {
            frame_times.push(interval * 1000.);
            if frame_times.len() == 240 {
                if verbose || frame_times.iter().filter(|&&t| t > 25.).count() > 12 {
                    report("interactive (includes display wait)", &mut frame_times);
                }
                frame_times.clear();
            }
        }
        debt += interval.min(STEP * 8.);
        last = now;
        controls.poll(&input.read(now, false));
        if controls.take(Button::Select) {
            break;
        }
        if controls.take(Button::Start) {
            duel.reset();
            controls.pending.fill(false);
            debt = 0.;
        }
        if autoplay
            && (controls.axis.abs() > 0.02
                || controls.held.iter().chain(&controls.pending).any(|&v| v))
        {
            autoplay = false;
        }
        while debt >= STEP {
            if autoplay {
                showcase_tick(&mut duel, demo_frame);
                demo_frame += 1;
            } else if screen_benchmark.is_some() {
                demo_tick(&mut duel, &mut replay, demo_frame);
                demo_frame += 1;
            } else {
                duel.tick(controls.tick_command());
            }
            debt -= STEP;
        }
        unsafe {
            rl::BeginDrawing();
        }
        canvas.render(&mut renderer, &duel);
        unsafe {
            canvas.present(rl::GetScreenWidth(), rl::GetScreenHeight());
            rl::EndDrawing();
        }
        if let Some(n) = screen_benchmark {
            let after = Instant::now();
            if swaps >= 45 {
                screen_times.push(after.duration_since(previous_swap).as_secs_f64() * 1000.);
            }
            swaps += 1;
            previous_swap = after;
            if screen_times.len() >= n as usize {
                report(
                    "screen benchmark (includes DRM swap and pacing)",
                    &mut screen_times,
                );
                break;
            }
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use gizlet_device_input::{position_index, InputConfig, Pad, Raw};

    fn pad_frame(names: &[&str]) -> Frame {
        let mut pad = Pad::default();
        for name in names {
            pad.buttons[position_index(name).unwrap()] = true;
        }
        let mut raw = Raw::default();
        raw.pads.push(pad);
        Frame {
            mapped: InputConfig::default().resolve(&raw),
            ..Frame::default()
        }
    }

    #[test]
    fn native_showcase_exercises_lightning_rejump_and_a_rear_hit() {
        let mut duel = Duel::new();
        let mut events = [None; 4];
        for n in 0..420 {
            showcase_tick(&mut duel, n);
            for (slot, seen) in events.iter_mut().zip([
                duel.fighters[1].discharging(),
                duel.fighters[0].is_rejumping(),
                duel.fighters[0].x > duel.fighters[1].x,
                duel.contacts[0].is_some_and(|c| c.rear && !c.blocked),
            ]) {
                if seen {
                    slot.get_or_insert(n + 1);
                }
            }
        }
        assert!(
            events.iter().all(Option::is_some),
            "bolt / bounce / side swap / rear hit: {events:?}"
        );
        println!("showcase capture ticks (bolt / bounce / side swap / rear hit): {events:?}");
    }

    #[test]
    fn handheld_actions_follow_logical_positions_and_only_guard_repeats() {
        let mut c = Controls::default();
        for (k, position) in [
            "east",
            "south",
            "north",
            "west",
            "left_shoulder",
            "right_shoulder",
        ]
        .iter()
        .enumerate()
        {
            let frame = pad_frame(&[position, "dpad_left"]);
            c.poll(&frame);
            let cmd = c.tick_command();
            let actions = [
                cmd.light, cmd.heavy, cmd.jump, cmd.guard, cmd.kick, cmd.skill,
            ];
            for (i, on) in actions.iter().enumerate() {
                assert_eq!(*on, i == k);
            }
            assert_eq!(cmd.axis, -1.);
            c.poll(&frame);
            let cmd = c.tick_command();
            assert!(!(cmd.light || cmd.heavy || cmd.jump || cmd.kick || cmd.skill));
            assert_eq!(cmd.guard, k == 3);
            c.poll(&Frame::default());
        }
        c.poll(&pad_frame(&["start", "back", "dpad_right"]));
        assert!(c.take(Button::Start) && c.take(Button::Select));
        assert_eq!(c.tick_command().axis, 1.);
    }

    #[test]
    fn taps_latch_across_render_frames_and_are_consumed_by_one_tick() {
        let mut c = Controls::default();
        let mut frame = Frame::default();
        frame.presses[Button::A as usize] = true;
        c.poll(&frame);
        frame.presses.fill(false);
        frame.mapped.sticks[0].0 = -0.65;
        c.poll(&frame);
        let first = c.tick_command();
        assert!(first.light);
        assert_eq!(first.axis, -0.65);
        assert!(!c.tick_command().light);
    }
}
