//! Native counterpart to preview/src/arena-contact-particles.js. The shard
//! geometry, palette and lifetime match the preview, scaled to the native rigs.
use super::{lighting::Program, model::P};
use crate::game::{Action, Contact, FIGHTER_SCALE};
use raylib_sys as rl;

const VS: &str = r#"
ATTR vec3 vertexPosition; ATTR vec2 vertexTexCoord; ATTR vec4 vertexColor;
uniform mat4 mvp; VARY MED vec2 localXZ; VARY LOW vec4 tint;
void main(){localXZ=vertexTexCoord;tint=vertexColor;gl_Position=mvp*vec4(vertexPosition,1.);}
"#;
const FS: &str = r#"
VARY MED vec2 localXZ; VARY LOW vec4 tint;
void main(){
    float spine=1.-smoothstep(0.,.5,length(localXZ));
    // On the surface of a unit octahedron, |x|+|y|+|z|=1.
    float tip=1.-smoothstep(.35,1.,1.-abs(localXZ.x)-abs(localXZ.y));
    float white=pow(spine,2.5)*tip*.76;
    vec3 linear=pow((tint.rgb+.055)/1.055,vec3(2.4));
    vec3 rgb=1.055*pow(mix(linear,vec3(1.),white),vec3(1./2.4))-.055;
    OUT=vec4(rgb,tint.a*tip*(.90+spine*.10));
}
"#;

fn add(a: P, b: P, k: f32) -> P {
    [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k]
}
fn cross(a: P, b: P) -> P {
    [
        a[1] * b[2] - a[2] * b[1],
        a[2] * b[0] - a[0] * b[2],
        a[0] * b[1] - a[1] * b[0],
    ]
}
fn unit(v: P) -> P {
    let k = v.iter().map(|x| x * x).sum::<f32>().sqrt().recip();
    v.map(|x| x * k)
}
struct Random(u32);
impl Random {
    fn next(&mut self) -> f32 {
        self.0 = self.0.wrapping_mul(1664525).wrapping_add(1013904223);
        (f64::from(self.0) / 4294967296.) as f32
    }
}

struct Shard {
    travel: P,
    axes: [P; 3],
    start: f32,
    end: f32,
    length: f32,
    width: f32,
    tint: [u8; 3],
    alpha: f32,
    life: u8,
    delay: u8,
}
struct Pose {
    vertices: [P; 6],
    alpha: u8,
}
impl Shard {
    fn pose(&self, origin: P, age: u8) -> Option<Pose> {
        let age = age.checked_sub(self.delay)?;
        if age >= self.life {
            return None;
        }
        let t = f32::from(age) / f32::from(self.life);
        let ease = 1. - (1. - t).powi(3);
        let center = add(
            origin,
            self.travel,
            self.start + (self.end - self.start) * ease,
        );
        let length = self.length * (0.67 + 0.33 * f32::from(age.min(2)) / 2.) * (1. - 0.62 * t);
        let width = self.width * (1. - 0.5 * t);
        let [x, y, z] = self.axes;
        Some(Pose {
            // Equator (+X, +Z, -X, -Z), then the two points along local Y.
            vertices: [
                add(center, x, width),
                add(center, z, width),
                add(center, x, -width),
                add(center, z, -width),
                add(center, y, length),
                add(center, y, -length),
            ],
            alpha: (255. * self.alpha * (1. - t).powf(0.9)).round() as u8,
        })
    }
}

fn fill(shards: &mut Vec<Shard>, e: Contact) {
    use std::f32::consts::{PI, TAU};
    let force = match e.action {
        Action::Light => 0.62,
        Action::AirLight => 0.66,
        Action::Kick => 0.82,
        Action::Heavy | Action::AirHeavy => 1.,
        Action::Skill => 1.2,
        _ => 0.8,
    };
    let scale = FIGHTER_SCALE * (0.7 + force * 0.28);
    let mut rng = Random(e.serial.wrapping_mul(2654435761));
    let forward = e.direction[1].atan2(e.direction[0]);
    let mut push = |travel, axis, start, end, life, length, width, tint, alpha, delay| {
        let y = unit(axis);
        let auxiliary = if y[2].abs() < 0.99 {
            [0., 0., 1.]
        } else {
            [1., 0., 0.]
        };
        let x = unit(cross(y, auxiliary));
        shards.push(Shard {
            travel,
            axes: [x, y, cross(x, y)],
            start: start * scale,
            end: end * scale,
            length: length * scale,
            width: width * scale,
            tint,
            alpha,
            life,
            delay,
        });
    };
    if e.blocked {
        for i in 0..13 {
            let a = -1.17 + 2.34 * i as f32 / 12. + (rng.next() - 0.5) * 0.14;
            let (v, h) = a.sin_cos();
            let travel = [-e.facing * (0.15 + 0.5 * h), v, 0.36 * h];
            let axis = add(
                [e.facing * 0.5 * v, h, -0.36 * v],
                travel,
                if i % 3 == 0 { 0.7 } else { 0. },
            );
            push(
                travel,
                axis,
                0.10,
                0.33,
                8 + (rng.next() * 3.) as u8,
                0.054 + rng.next() * 0.025,
                0.019 + rng.next() * 0.009,
                if i % 3 == 0 {
                    [0x42, 0xc8, 0xff]
                } else {
                    [0x10, 0x5e, 0xd9]
                },
                0.95,
                u8::from(i % 4 == 0),
            );
        }
        for _ in 0..6 {
            let (s, c) = (forward + PI + (rng.next() - 0.5) * 2.2).sin_cos();
            let travel = [c, s, (rng.next() - 0.5) * 0.56];
            push(
                travel,
                travel,
                0.015,
                0.24 + rng.next() * 0.1,
                5 + (rng.next() * 3.) as u8,
                0.047,
                0.018,
                [0x24, 0x9a, 0xed],
                0.92,
                0,
            );
        }
    } else {
        for i in 0..16 {
            let a = if i < 7 {
                forward + (rng.next() - 0.5) * 1.8
            } else {
                i as f32 * 2.39996 + rng.next() * 0.4
            };
            let (s, c) = a.sin_cos();
            let travel = unit([c, s, (rng.next() - 0.5) * 0.7]);
            push(
                travel,
                travel,
                0.04 + rng.next() * 0.03,
                0.21 + rng.next() * 0.21,
                5 + (rng.next() * 5.) as u8,
                0.061 + rng.next() * 0.072,
                0.016 + rng.next() * 0.016,
                if i % 3 == 0 {
                    [0xff, 0xb5, 0x44]
                } else {
                    [0xe2, 0x60, 0x1d]
                },
                0.96,
                u8::from(i % 5 == 0),
            );
        }
    }
    for i in 0..3 {
        let (s, c) = (forward + i as f32 * TAU / 6.).sin_cos();
        push(
            [0.; 3],
            [c, s, if i == 0 { 0.45 } else { 0. }],
            0.,
            0.,
            4,
            0.10,
            0.042,
            if e.blocked {
                [0x59, 0xd1, 0xff]
            } else {
                [0xff, 0xbd, 0x55]
            },
            0.98,
            0,
        );
    }
}

struct Burst {
    key: Option<u32>,
    shards: Vec<Shard>,
}
pub(super) struct Particles {
    program: Program,
    bursts: [Burst; 2],
}
impl Particles {
    pub(super) fn new() -> Result<Self, String> {
        Ok(Self {
            program: Program::load(VS, FS)?,
            bursts: std::array::from_fn(|_| Burst {
                key: None,
                shards: Vec::with_capacity(22),
            }),
        })
    }
    pub(super) fn draw(&mut self, contacts: &[Option<Contact>; 2]) {
        for (cached, contact) in self.bursts.iter_mut().zip(contacts) {
            let key = contact.map(|e| e.serial);
            if cached.key != key {
                cached.key = key;
                cached.shards.clear();
                if let Some(e) = contact {
                    fill(&mut cached.shards, *e);
                }
            }
        }
        if contacts.iter().all(Option::is_none) {
            return;
        }
        // One tiny batch after opaque scene geometry. The deck and fighters
        // still occlude it, but the translucent shards do not write depth.
        const UV: [[f32; 2]; 6] = [[1., 0.], [0., 1.], [-1., 0.], [0., -1.], [0., 0.], [0., 0.]];
        unsafe {
            rl::BeginShaderMode(self.program.0.shader);
            rl::rlDisableDepthMask();
            rl::rlSetTexture(rl::rlGetTextureIdDefault());
            rl::rlBegin(rl::RL_TRIANGLES as i32);
            for (burst, contact) in self.bursts.iter().zip(contacts) {
                let Some(e) = contact else { continue };
                let origin = [e.point[0], e.point[1], 0.32 * FIGHTER_SCALE];
                for shard in &burst.shards {
                    let Some(pose) = shard.pose(origin, e.age) else {
                        continue;
                    };
                    let [r, g, b] = shard.tint;
                    rl::rlColor4ub(r, g, b, pose.alpha);
                    for i in 0..4 {
                        let j = (i + 1) % 4;
                        for k in [4, j, i, 5, i, j] {
                            rl::rlTexCoord2f(UV[k][0], UV[k][1]);
                            let [x, y, z] = pose.vertices[k];
                            rl::rlVertex3f(x, y, z);
                        }
                    }
                }
            }
            rl::rlEnd();
            rl::rlDrawRenderBatchActive();
            rl::rlEnableDepthMask();
            rl::EndShaderMode();
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::CONTACT_TICKS;

    #[test]
    fn both_palettes_are_translucent_and_stay_within_the_approved_radius() {
        for blocked in [false, true] {
            let contact = Contact {
                point: [0., 1.],
                direction: [1., 0.],
                facing: 1.,
                action: Action::Skill,
                blocked,
                rear: false,
                age: 0,
                serial: 2,
            };
            let mut shards = Vec::new();
            fill(&mut shards, contact);
            assert_eq!(shards.len(), if blocked { 22 } else { 19 });
            for shard in &shards {
                let mut visible = false;
                for age in 0..CONTACT_TICKS {
                    let Some(pose) = shard.pose([0.; 3], age) else {
                        continue;
                    };
                    visible = true;
                    assert!(pose.alpha > 0 && pose.alpha < 255);
                    for p in pose.vertices {
                        assert!(p.iter().map(|x| x * x).sum::<f32>().sqrt() < 0.5 * FIGHTER_SCALE);
                    }
                }
                assert!(visible && shard.pose([0.; 3], CONTACT_TICKS).is_none());
            }
        }
    }
}
