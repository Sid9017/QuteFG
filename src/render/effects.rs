use super::*;
fn xy(x: f32, y: f32) -> rl::Vector2 {
    rl::Vector2 { x, y }
}
fn line(a: rl::Vector2, b: rl::Vector2, w: f32, col: rl::Color) {
    unsafe { rl::DrawLineEx(a, b, w, col) }
}
fn dot(p: rl::Vector2, r: f32, col: rl::Color) {
    unsafe { rl::DrawCircleV(p, r, col) }
}
pub(super) fn skeleton(
    actor: &Actor,
    w: &M,
    cam: rl::Camera3D,
    size: [i32; 2],
    dir: f32,
    unit: f32,
) {
    let p = |j, o| projected(actor.socket(j, o, w), cam, size);
    let zero = [0.; 3];
    let bone = color(254, 241, 195, 255);
    let far = color(198, 165, 195, 255);
    let hole = color(49, 34, 58, 255);
    let limb = |a, b, c| {
        line(a, b, (unit * 0.045).max(size[1] as f32 / 480.), c);
        dot(a, unit * 0.032, c);
        dot(b, unit * 0.032, c)
    };
    for (base, c) in [(3, far), (9, bone)] {
        limb(p(base, zero), p(base + 1, zero), c);
        limb(p(base + 1, zero), p(base + 2, zero), c);
        limb(p(base + 3, zero), p(base + 4, zero), c);
        limb(p(base + 4, zero), p(base + 5, zero), c)
    }
    limb(p(0, zero), p(2, [0., 0.07, 0.]), bone);
    for i in 0..3 {
        let h = 0.50 - i as f32 * 0.10;
        let a = p(1, [0., h, -0.05]);
        let b = p(1, [0., h - 0.025, 0.21]);
        let c = p(1, [0., h - 0.07, 0.18]);
        line(a, b, unit * 0.04, bone);
        line(b, c, unit * 0.035, bone)
    }
    let c = p(2, [0., 0.35, 0.07]);
    dot(c, unit * 0.225, bone);
    let jaw = xy(c.x + dir * unit * 0.11, c.y + unit * 0.17);
    line(c, jaw, unit * 0.18, bone);
    dot(
        xy(c.x + dir * unit * 0.107, c.y + unit * 0.01),
        unit * 0.072,
        hole,
    );
}
