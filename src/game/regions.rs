//! Read-only fixed-point contact poses baked from the existing character rigs.
//! No per-frame allocation, model parser or graphics context is needed for gameplay.
use super::{Action, Fighter, Kind};
const BANK: &[u8] = include_bytes!("../../assets/duel-regions.bin");
const SCALE: f32 = super::FIGHTER_SCALE / 512.0;
#[derive(Clone, Copy)]
pub(super) struct Pose {
    pub push: &'static [u8],
    pub shield: &'static [u8],
    hit: &'static [u8],
    hurt: &'static [u8],
    guard: &'static [u8],
}
fn field(bytes: &mut &'static [u8], stride: usize) -> &'static [u8] {
    let n = bytes[0] as usize * stride;
    let (out, rest) = bytes[1..].split_at(n);
    *bytes = rest;
    out
}
pub(super) fn pose(f: &Fighter) -> Pose {
    const START: [usize; 12] = [0, 48, 96, 138, 162, 202, 234, 250, 275, 276, 332, 350];
    let frame = match f.action {
        Action::Guard | Action::Ko => 0,
        _ => f.pose_frame() as usize % f.action.len() as usize,
    };
    let index = if f.kind == Kind::Link { 0 } else { 351 } + START[f.action as usize] + frame;
    let offset =
        u32::from_le_bytes(BANK[8 + index * 4..12 + index * 4].try_into().unwrap()) as usize;
    let mut bytes = &BANK[offset..];
    Pose {
        push: field(&mut bytes, 8),
        shield: field(&mut bytes, 8),
        hit: field(&mut bytes, 10),
        hurt: field(&mut bytes, 10),
        guard: field(&mut bytes, 10),
    }
}
fn q(b: &[u8], i: usize) -> f32 {
    i16::from_le_bytes([b[2 * i], b[2 * i + 1]]) as f32 * SCALE
}
fn gap(a: &[u8], b: &[u8], ay: f32, by: f32, clear: f32) -> f32 {
    let mut distance = 0.0f32;
    for l in a.chunks_exact(8) {
        for r in b.chunks_exact(8) {
            if q(l, 2) + ay < q(r, 3) + by && q(r, 2) + by < q(l, 3) + ay {
                distance = distance.max(q(l, 1) + q(r, 1) + clear);
            }
        }
    }
    distance
}
pub(super) fn spacing(a: Pose, b: Pose, ay: f32, by: f32) -> f32 {
    gap(a.push, b.push, ay, by, 0.06)
        .max(gap(a.shield, b.push, ay, by, 0.01))
        .max(0.12)
}
#[derive(Clone, Copy)]
struct V(f32, f32);
impl V {
    fn sub(self, b: V) -> V {
        V(self.0 - b.0, self.1 - b.1)
    }
    fn dot(self, b: V) -> f32 {
        self.0 * b.0 + self.1 * b.1
    }
    fn add(self, b: V, k: f32) -> V {
        V(self.0 + b.0 * k, self.1 + b.1 * k)
    }
}
fn segment(c: &[u8], f: &Fighter) -> (V, V, f32) {
    (
        V(f.x + f.facing * q(c, 0), f.y + q(c, 1)),
        V(f.x + f.facing * q(c, 2), f.y + q(c, 3)),
        q(c, 4),
    )
}
fn overlap(a: &[u8], fa: &Fighter, b: &[u8], fb: &Fighter) -> bool {
    let (a1, a2, ar) = segment(a, fa);
    let (b1, b2, br) = segment(b, fb);
    let u = a2.sub(a1);
    let v = b2.sub(b1);
    let w = a1.sub(b1);
    let (uu, vv, uv, uw, vw) = (u.dot(u), v.dot(v), u.dot(v), u.dot(w), v.dot(w));
    let det = uu * vv - uv * uv;
    let mut s = if det > 1e-8 {
        ((uv * vw - vv * uw) / det).clamp(0., 1.)
    } else {
        0.
    };
    let mut t = if vv > 1e-8 {
        ((uv * s + vw) / vv).clamp(0., 1.)
    } else {
        0.
    };
    if uu > 1e-8 {
        s = ((uv * t - uw) / uu).clamp(0., 1.);
    }
    if vv > 1e-8 {
        t = ((uv * s + vw) / vv).clamp(0., 1.);
    }
    let diff = a1.add(u, s).sub(b1.add(v, t));
    diff.dot(diff) <= (ar + br) * (ar + br)
}
/// Some(true) is a block; Some(false) is an unguarded hit.
pub(super) fn strike(a: &Fighter, b: &Fighter, pa: Pose, pb: Pose) -> Option<bool> {
    if a.spent || !a.active() {
        return None;
    }
    let check = |targets: &[u8]| {
        pa.hit
            .chunks_exact(10)
            .any(|x| targets.chunks_exact(10).any(|y| overlap(x, a, y, b)))
    };
    if (b.action == Action::Guard
        || (b.kind == Kind::Link && b.action == Action::Skill && (12..=35).contains(&b.frame)))
        && check(pb.guard)
    {
        Some(true)
    } else if check(pb.hurt) {
        Some(false)
    } else {
        None
    }
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn embedded_bank_covers_all_poses() {
        assert_eq!(&BANK[0..4], b"QDC1");
        assert_eq!(u32::from_le_bytes(BANK[4..8].try_into().unwrap()), 702);
        for k in [Kind::Link, Kind::Pikachu] {
            let mut f = Fighter::new(k);
            for a in super::super::ALL_ACTIONS {
                f.action = a;
                for i in 0..a.len() {
                    f.frame = i;
                    assert!(!pose(&f).hurt.is_empty());
                }
            }
        }
    }
}
