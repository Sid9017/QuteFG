//! Native port of the stepped lightning cels in preview/src/arena-electric.js.
//! Draw only the local corona forks, with no bolt between the fighters.
use super::{color, projected, Actor, M};
use crate::game::{thunderbolt, Fighter, FIGHTER_SCALE};
use raylib_sys as rl;

type V = rl::Vector2;
fn xy(x: f32, y: f32) -> V {
    V { x, y }
}

const YELLOW: [u8; 3] = [0xff, 0xe4, 0x2e];
// The original victim-side contour forks, alternating on two-frame holds.
const CORONA: [[[f32; 2]; 6]; 2] = [
    [
        [0., 0.],
        [2., -7.],
        [4., -5.],
        [8., -12.],
        [5., -3.],
        [3., -4.],
    ],
    [
        [1., -1.],
        [5., -8.],
        [5., -4.],
        [11., -10.],
        [5., -2.],
        [5., -5.],
    ],
];

// Pixel-aligned polygon fills match the original animation-sheet artwork.
// A fixed stack buffer is enough for every cel: no textures or GL readback.
fn cut<const N: usize>(points: [V; N], [r, g, b]: [u8; 3], height: i32) {
    let (lo, hi) = points
        .iter()
        .fold((f32::INFINITY, f32::NEG_INFINITY), |(lo, hi), p| {
            (lo.min(p.y), hi.max(p.y))
        });
    for y in (lo.floor() as i32).max(0)..(hi.ceil() as i32).min(height) {
        let mut xs = [0.; N];
        let mut used = 0;
        let scan = y as f32 + 0.5;
        for i in 0..N {
            let a = points[i];
            let b = points[(i + 1) % N];
            if (a.y > scan) != (b.y > scan) {
                xs[used] = a.x + (scan - a.y) * (b.x - a.x) / (b.y - a.y);
                used += 1;
            }
        }
        xs[..used].sort_unstable_by(f32::total_cmp);
        for pair in xs[..used].chunks_exact(2) {
            let left = (pair[0] - 0.5).ceil() as i32;
            let right = (pair[1] - 0.5).ceil() as i32;
            if right > left {
                unsafe {
                    rl::DrawRectangle(left, y, right - left, 1, color(r, g, b, 255));
                }
            }
        }
    }
}

fn corona(at: V, corner: V, cel: usize, scale: f32, height: i32) {
    // Rotate or mirror the same two legacy cels around the body, rather than
    // tinting its surface or drawing an opaque shell over it.
    let x = xy(corner.x * scale, -corner.y * scale);
    let y = xy(corner.y * scale, corner.x * scale);
    cut(
        CORONA[cel % 2].map(|[u, v]| xy(at.x + x.x * u + y.x * v, at.y + x.y * u + y.y * v)),
        YELLOW,
        height,
    );
}

pub(super) fn draw(
    fighters: &[Fighter; 2],
    actors: &[Actor; 2],
    world: &[M; 2],
    camera: rl::Camera3D,
    size: [i32; 2],
) {
    let [link, pika] = fighters;
    if !pika.electric_skill() || !(5..thunderbolt::BOLT_END).contains(&pika.frame) {
        return;
    }
    let scale = size[1] as f32 / 360.;
    let at = |who: usize, joint, local| {
        projected(actors[who].socket(joint, local, &world[who]), camera, size)
    };
    let side = -pika.facing;
    let cheek = at(1, 0, [side * 0.402, -0.12, 0.273]);
    let age = usize::from(pika.frame / 2);
    if !pika.discharging() {
        corona(cheek, xy(pika.facing, 0.), age, scale * 0.74, size[1]);
        return;
    }
    let body = |f: &Fighter, x: f32, y: f32| {
        projected(
            [f.x + x * FIGHTER_SCALE, f.y + y * FIGHTER_SCALE, 0.28],
            camera,
            size,
        )
    };
    let pegs = [
        (cheek, xy(pika.facing, 0.)),
        (at(1, 0, [-side * 0.37, 0.25, 0.08]), xy(-pika.facing, 0.)),
        (body(pika, -pika.facing * 0.57, 0.61), xy(-pika.facing, 0.)),
        (body(pika, pika.facing * 0.25, 0.18), xy(0., -1.)),
        (at(0, 1, [0., 0.30, 0.24]), xy(-link.facing, 0.)),
        (at(0, 2, [0., 0.32, 0.05]), xy(-link.facing, 0.)),
        (body(link, -link.facing * 0.48, 0.99), xy(-link.facing, 0.)),
        (body(link, link.facing * 0.34, 0.31), xy(link.facing, 0.)),
        (body(link, -link.facing * 0.39, 0.31), xy(0., -1.)),
    ];
    for (i, (p, d)) in pegs.into_iter().enumerate() {
        corona(p, d, age + i, scale * [1.03, 0.82, 0.94][i % 3], size[1]);
    }
}
