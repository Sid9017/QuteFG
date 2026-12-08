//! Native 640x480 Cloud Pass Terrace. Platform owns the window and frame boundary.
mod effects;
mod lighting;
mod model;
use crate::game::{Action, Duel, Fighter, Kind, FIGHTER_SCALE};
use model::{Actor, Surface, ID, M, P};
use raylib_sys as rl;

fn color(r: u8, g: u8, b: u8, a: u8) -> rl::Color {
    rl::Color { r, g, b, a }
}
fn v3([x, y, z]: P) -> rl::Vector3 {
    rl::Vector3 { x, y, z }
}
fn projected(p: P, camera: rl::Camera3D) -> rl::Vector2 {
    unsafe { rl::GetWorldToScreenEx(v3(p), camera, 1280, 720) }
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

pub struct Renderer {
    stage: Surface,
    models: [Actor; 2],
    lighting: lighting::Lighting,
    world: [M; 2],
}
impl Renderer {
    pub fn new() -> Result<Self, String> {
        let stage = Surface::stage(include_bytes!("../assets/models/terrace.qfs"))?;
        let models = [
            Actor::load(include_bytes!("../assets/models/link.qfm"))?,
            Actor::load(include_bytes!("../assets/models/pikachu.qfm"))?,
        ];
        Ok(Self {
            stage,
            models,
            lighting: lighting::Lighting::new()?,
            world: [ID; 2],
        })
    }
    /// Called before the platform binds its 2x supersampled playfield target.
    pub fn prepare(&mut self, duel: &Duel) {
        for f in &duel.fighters {
            let i = if f.kind == Kind::Link { 0 } else { 1 };
            self.world[i] = placement(f);
            self.models[i].sample(
                clip(f.action),
                if f.action == Action::Ko {
                    0.
                } else {
                    f.action.phase(f.pose_frame())
                },
            );
        }
        self.lighting.shadows(&self.models, &self.world);
    }
    pub fn draw(&mut self, duel: &Duel) {
        let x = duel.camera_x();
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
        self.lighting.eye(cam.position);
        self.lighting.shocked(false);
        self.stage.draw(self.lighting.material(), &ID);
        for i in 0..2 {
            self.lighting.shocked(i == 0 && duel.shock > 0);
            self.models[i]
                .surface
                .draw(self.lighting.material(), &self.world[i])
        }
        unsafe { rl::EndMode3D() }
        if duel.shock > 0 {
            let f = &duel.fighters[0];
            let low = projected([f.x, f.y, 0.], cam);
            let high = projected([f.x, f.y + FIGHTER_SCALE, 0.], cam);
            effects::skeleton(
                &self.models[0],
                &self.world[0],
                cam,
                f.facing,
                (low.y - high.y).abs(),
            );
        }
    }
}
