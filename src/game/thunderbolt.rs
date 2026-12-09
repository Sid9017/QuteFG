//! Pikachu's native-only jump, hover and discharge. Pose samples still use
//! the baked 56-key skill clip; action ticks and 2D FX have their own clock.
use super::{Fighter, FIGHTER_SCALE};

pub(super) const TAKEOFF: u16 = 8;
pub const BOLT_BEGIN: u16 = 24;
pub const BOLT_END: u16 = BOLT_BEGIN + 90;
const LAND: u16 = BOLT_END + 16;
pub(super) const FINISH: u16 = LAND + 5;
const LIFT: f32 = 0.91 * FIGHTER_SCALE;

pub(super) fn lift(frame: u16) -> f32 {
    if frame < BOLT_BEGIN {
        let t = f32::from(frame.saturating_sub(TAKEOFF)) / f32::from(BOLT_BEGIN - TAKEOFF);
        LIFT * t * (2. - t)
    } else {
        let t = f32::from(frame.saturating_sub(BOLT_END)) / f32::from(LAND - BOLT_END);
        LIFT * (1. - t * t).max(0.)
    }
}

pub(super) fn pose(frame: u16) -> u16 {
    // Compress before takeoff, then rear up, tuck and hold the apex pose.
    // Blend back to the original landing keys over the descent and recovery.
    match frame {
        0..=TAKEOFF => frame * 14 / TAKEOFF,
        ..BOLT_BEGIN => 14 + (frame - TAKEOFF) * 12 / (BOLT_BEGIN - TAKEOFF),
        ..BOLT_END => 26 + (frame - BOLT_BEGIN) * 8 / (BOLT_END - BOLT_BEGIN),
        _ => 34 + ((frame - BOLT_END) * 21 / (FINISH - BOLT_END)).min(21),
    }
}

pub fn segment(f: &Fighter) -> [[f32; 2]; 2] {
    let start = [
        f.x + f.facing * 0.30 * FIGHTER_SCALE,
        f.y + 0.84 * FIGHTER_SCALE,
    ];
    [
        start,
        [
            start[0] + f.facing * 2.45 * FIGHTER_SCALE,
            start[1] - 0.88 * FIGHTER_SCALE,
        ],
    ]
}
