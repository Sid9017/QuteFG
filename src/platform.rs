//! The only boundary between wall-clock time, Gizlet controls and the 60 Hz duel.
#[cfg(all(feature = "gizlet-os", target_os = "linux"))]
mod headless;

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

    fn render(&self, renderer: &mut Renderer, duel: &Duel) {
        renderer.prepare(duel); // shadow prepass, before changing the active framebuffer
        unsafe {
            rl::BeginTextureMode(self.0);
        }
        renderer.draw(duel);
        unsafe {
            rl::EndTextureMode();
        }
    }

    // At 640x480 this sole GL_LINEAR lookup samples four distinct scene pixels
    // at equal weights. Unlike window MSAA this also works with an offscreen FBO.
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

fn capture_frame(path: &Path, ticks: u32, show: bool) -> Result<(), String> {
    let mut renderer = Renderer::new()?;
    let scene = Canvas::new(W * 2, H * 2)?;
    let panel = Canvas::new(W, PANEL_H)?;
    let mut duel = Duel::new();
    let mut controls = Controls::default();
    for i in 0..ticks {
        demo_tick(&mut duel, &mut controls, i);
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

pub fn play(capture: Option<(PathBuf, u32)>) -> Result<(), String> {
    #[cfg(all(feature = "gizlet-os", target_os = "linux"))]
    if let Some((path, ticks)) = &capture {
        let _context = headless::Context::new()?;
        return capture_frame(path, *ticks, false);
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
        return capture_frame(&path, ticks, true);
    }
    let canvas = Canvas::new(W * 2, H * 2)?;
    let mut renderer = Renderer::new()?;
    let mut duel = Duel::new();
    let mut controls = Controls::default();
    let mut input = Input::default(); // mapping + GIZLET_SWAP_AB supplied by the launcher
    let start = Instant::now();
    let mut last = 0.;
    let mut debt = 0.;
    while !unsafe { rl::WindowShouldClose() } {
        let now = start.elapsed().as_secs_f64();
        // Do not simulate minutes of old input after suspension or a debugger stop.
        debt += (now - last).min(STEP * 8.);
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
        while debt >= STEP {
            duel.tick(controls.tick_command());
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
