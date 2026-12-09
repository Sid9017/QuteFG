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
    let kind = if f.kind == Kind::Link { 0 } else { 351 };
    let facing = if f.reversed() { 702 } else { 0 };
    let index = facing + kind + START[f.action as usize] + frame;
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
fn edge(band: &[u8], facing: f32, world_side: f32) -> f32 {
    if facing == world_side {
        q(band, 1)
    } else {
        -q(band, 0)
    }
}
fn gap(a: &[u8], b: &[u8], left: &Fighter, right: &Fighter, clear: f32) -> f32 {
    let (ay, by) = (left.y, right.y);
    let mut distance = 0.0f32;
    for l in a.chunks_exact(8) {
        for r in b.chunks_exact(8) {
            if q(l, 2) + ay < q(r, 3) + by && q(r, 2) + by < q(l, 3) + ay {
                distance =
                    distance.max(edge(l, left.facing, 1.) + edge(r, right.facing, -1.) + clear);
            }
        }
    }
    distance
}
pub(super) fn spacing(a: Pose, b: Pose, left: &Fighter, right: &Fighter) -> f32 {
    gap(a.push, b.push, left, right, 0.06)
        .max(gap(a.shield, b.push, left, right, 0.01))
        .max(gap(a.push, b.shield, left, right, 0.01))
}

/// Ear tips and soft hats do not supply a platform: test the upper solid
/// body strips directly beneath the jumper's feet.
pub(super) fn support(target: &Fighter, feet_x: f32) -> Option<f32> {
    let local = (feet_x - target.x) * target.facing;
    pose(target)
        .push
        .chunks_exact(8)
        .filter(|b| local >= q(b, 0) - 0.09 && local <= q(b, 1) + 0.09)
        .map(|b| target.y + q(b, 3))
        .reduce(f32::max)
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
fn contact((a1, a2, ar): (V, V, f32), (b1, b2, br): (V, V, f32)) -> Option<V> {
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
    let a = a1.add(u, s);
    let towards_b = b1.add(v, t).sub(a);
    let radius = ar + br;
    (towards_b.dot(towards_b) <= radius * radius)
        .then(|| a.add(towards_b, if radius > 0. { ar / radius } else { 0.5 }))
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub(super) struct Strike {
    pub point: [f32; 2],
    pub direction: [f32; 2],
    pub blocked: bool,
    pub rear: bool,
}

fn direction(f: &Fighter, index: usize, now: &[u8], point: V) -> [f32; 2] {
    // The baked hit capsules keep their order within a move. Compare the tip
    // nearest the contact with the corresponding tip two pose ticks earlier.
    let mut before = *f;
    before.frame = f.frame.saturating_sub(2);
    if let Some(j) = f.flight {
        before.y = f.jump_height(j.saturating_sub(2));
    }
    if let Some(old) = pose(&before).hit.chunks_exact(10).nth(index) {
        let (p, q, _) = segment(now, f);
        let (prev_p, prev_q, _) = segment(old, &before);
        let (dp, dq) = (point.sub(p), point.sub(q));
        let V(dx, dy) = if dp.dot(dp) < dq.dot(dq) {
            p.sub(prev_p)
        } else {
            q.sub(prev_q)
        };
        let len = dx.hypot(dy);
        if len > 0.02 * super::FIGHTER_SCALE {
            return [dx / len, dy / len];
        }
    }
    [f.facing, 0.]
}

pub(super) fn strike(a: &Fighter, b: &Fighter, pa: Pose, pb: Pose) -> Option<Strike> {
    if a.spent || !a.active() {
        return None;
    }
    let rear = (a.x - b.x) * b.facing < -0.035;
    let check = |targets: &[u8], blocked| {
        if a.electric_skill() {
            let [[x0, y0], [x1, y1]] = super::thunderbolt::segment(a);
            let ray = (V(x0, y0), V(x1, y1), 0.10 * super::FIGHTER_SCALE);
            let len = (x1 - x0).hypot(y1 - y0);
            return targets.chunks_exact(10).find_map(|c| {
                contact(ray, segment(c, b)).map(|p| Strike {
                    point: [p.0, p.1],
                    direction: [(x1 - x0) / len, (y1 - y0) / len],
                    blocked,
                    rear,
                })
            });
        }
        for (index, x) in pa.hit.chunks_exact(10).enumerate() {
            let source = segment(x, a);
            for y in targets.chunks_exact(10) {
                if let Some(point) = contact(source, segment(y, b)) {
                    return Some(Strike {
                        point: [point.0, point.1],
                        direction: direction(a, index, x, point),
                        blocked,
                        rear,
                    });
                }
            }
        }
        None
    };
    if !rear
        && (b.action == Action::Guard
            || (b.kind == Kind::Link && b.action == Action::Skill && (12..=35).contains(&b.frame)))
    {
        if let Some(block) = check(pb.guard, true) {
            return Some(block);
        }
    }
    check(pb.hurt, false)
}
#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn embedded_bank_covers_all_poses() {
        assert_eq!(&BANK[0..4], b"QDC1");
        assert_eq!(u32::from_le_bytes(BANK[4..8].try_into().unwrap()), 1404);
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
