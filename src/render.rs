//! Native 640x480 Cloud Pass Terrace. Platform owns the window and frame boundary.
mod effects;
mod fast;
mod lighting;
mod model;
mod particles;
mod thunderbolt;
use crate::game::{Action, Duel, Fighter, Kind, FIGHTER_SCALE};
use model::{Actor, Surface, ID, M, P};
use raylib_sys as rl;

fn color(r: u8, g: u8, b: u8, a: u8) -> rl::Color {
    rl::Color { r, g, b, a }
}
fn v3([x, y, z]: P) -> rl::Vector3 {
    rl::Vector3 { x, y, z }
}
fn projected(p: P, camera: rl::Camera3D, size: [i32; 2]) -> rl::Vector2 {
    unsafe { rl::GetWorldToScreenEx(v3(p), camera, size[0], size[1]) }
}
fn placement(f: &Fighter) -> M {
    let (s, c) = (f.facing * 1.30).sin_cos();
    let k = FIGHTER_SCALE;
    [k * c, 0., k * s, f.x, 0., k, 0., f.y, -k * s, 0., k * c, 0.]
}
fn clip(a: Action) -> usize {
    match a {
        Action::Idle => 0,
        Action::Walk => 1,
        Action::Jump => 2,
        Action::Light => 3,
        Action::Heavy => 4,
        Action::Kick => 5,
        Action::AirLight => 6,
        Action::AirHeavy => 7,
        Action::Guard => 8,
        Action::Skill => 9,
        Action::Hurt => 10,
        Action::Ko => 0,
    }
}

enum Path {
    Lit(lighting::Lighting),
    Fast(fast::Fast),
}
pub struct Renderer {
    stage: Surface,
    models: [Actor; 2],
    path: Path,
    world: [M; 2],
    particles: particles::Particles,
}
impl Renderer {
    pub fn new() -> Result<Self, String> {
        let stage = Surface::stage(include_bytes!("../assets/models/terrace.qfs"))?;
        let fast = match std::env::var("QUTEFG_RENDER").as_deref() {
            Ok("fast") => true,
            Ok("quality") => false,
            Err(std::env::VarError::NotPresent) => cfg!(feature = "gizlet-os"),
            _ => return Err("QUTEFG_RENDER must be fast or quality".into()),
        };
        let models = [
            Actor::load(
                include_bytes!("../assets/models/link.qfm"),
                fast.then_some(1.),
            )?,
            Actor::load(
                include_bytes!("../assets/models/pikachu.qfm"),
                fast.then_some(-1.),
            )?,
        ];
        Ok(Self {
            stage,
            models,
            path: if fast {
                eprintln!("qutefg: renderer=fast (resident 3D poses, baked projected silhouettes)");
                Path::Fast(fast::Fast::new()?)
            } else {
                eprintln!("qutefg: renderer=quality (vertex lighting, directional shadow map)");
                Path::Lit(lighting::Lighting::new()?)
            },
            world: [ID; 2],
            particles: particles::Particles::new()?,
        })
    }
    /// Called before the platform binds its playfield target.
    pub fn prepare(&mut self, duel: &Duel) {
        let mut changed = false;
        for f in &duel.fighters {
            let i = if f.kind == Kind::Link { 0 } else { 1 };
            let world = placement(f);
            changed |= self.world[i] != world;
            self.world[i] = world;
            changed |= self.models[i].sample(
                clip(f.action),
                if f.action == Action::Ko {
                    0.
                } else {
                    f.action.phase(f.pose_frame())
                },
            );
        }
        if changed {
            if let Path::Lit(lighting) = &self.path {
                lighting.shadows(&self.models, &self.world);
            }
        }
    }
    pub fn draw(&mut self, duel: &Duel, width: i32, height: i32) {
        let x = duel.camera_x();
        // During the sustained two-body electric cel, keep the original
        // opponent X-ray visible. This is presentation only, not hitstun.
        let opponent_xray = duel.fighters[1].discharging() || duel.shock > 0;
        let cam = rl::Camera3D {
            position: v3([x, 3.12, 11.65]),
            target: v3([x, 1.46, 0.]),
            up: v3([0., 1., 0.]),
            fovy: 29.5,
            projection: 0,
        };
        unsafe {
            rl::ClearBackground(color(204, 214, 213, 255));
            rl::BeginMode3D(cam)
        }
        match &self.path {
            Path::Fast(fast) => fast.draw(
                &self.stage,
                &self.models,
                &self.world,
                duel.fighters.each_ref().map(Fighter::reversed),
                opponent_xray,
            ),
            Path::Lit(lighting) => {
                lighting.eye(cam.position);
                self.stage.draw(lighting.stage(), &ID);
                for i in 0..2 {
                    lighting.shocked(i == 0 && opponent_xray);
                    self.models[i]
                        .surface
                        .draw(lighting.material(), &self.world[i]);
                }
            }
        }
        let mut contacts = duel.contacts;
        // Electric hits belong to the entirely 2D discharge, not the 3D shard pass.
        contacts[1] = contacts[1].filter(|c| c.action != Action::Skill);
        self.particles.draw(&contacts);
        unsafe { rl::EndMode3D() }
        thunderbolt::draw(
            &duel.fighters,
            &self.models,
            &self.world,
            cam,
            [width, height],
        );
        for hit in duel.contacts.iter().flatten().filter(|hit| hit.rear) {
            let [x, y] = hit.point;
            let p = projected(
                [x, y + 0.39 + 0.016 * f32::from(hit.age), 0.25],
                cam,
                [width, height],
            );
            let x = p.x.round() as i32 - 22;
            let y = p.y.round() as i32;
            let a = 245_u8.saturating_sub(hit.age * 12);
            unsafe {
                rl::DrawText(c"BACK HIT".as_ptr(), x + 1, y + 1, 10, color(39, 28, 46, a));
                rl::DrawText(c"BACK HIT".as_ptr(), x, y, 10, color(255, 232, 171, a));
            }
        }
        if opponent_xray {
            let f = &duel.fighters[0];
            let size = [width, height];
            let low = projected([f.x, f.y, 0.], cam, size);
            let high = projected([f.x, f.y + FIGHTER_SCALE, 0.], cam, size);
            effects::skeleton(
                &self.models[0],
                &self.world[0],
                cam,
                size,
                f.facing,
                (low.y - high.y).abs(),
            );
        }
    }
}
