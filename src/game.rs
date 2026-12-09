//! The fixed-step (60 Hz) duel. Player and local CPU submit the same command type.
#[path = "game/ai.rs"]
mod ai;
#[path = "game/regions.rs"]
mod regions;
#[path = "game/thunderbolt.rs"]
pub(crate) mod thunderbolt;
use ai::Cpu;

pub const FIGHTER_SCALE: f32 = 0.85;
pub const MAX_HP: i16 = 100;
pub const CONTACT_TICKS: u8 = 11;
const WALL: f32 = 5.70;
const MAX_GAP: f32 = 8.1;
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Kind {
    Link,
    Pikachu,
}
#[repr(u8)]
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Action {
    Idle,
    Walk,
    Jump,
    Light,
    Heavy,
    Kick,
    AirLight,
    AirHeavy,
    Guard,
    Skill,
    Hurt,
    Ko,
}
#[cfg(test)]
const ALL_ACTIONS: [Action; 12] = [
    Action::Idle,
    Action::Walk,
    Action::Jump,
    Action::Light,
    Action::Heavy,
    Action::Kick,
    Action::AirLight,
    Action::AirHeavy,
    Action::Guard,
    Action::Skill,
    Action::Hurt,
    Action::Ko,
];
impl Action {
    pub fn len(self) -> u16 {
        [48, 48, 42, 24, 40, 32, 16, 25, 1, 56, 18, 1][self as usize]
    }
    pub fn phase(self, frame: u16) -> f32 {
        match self {
            Self::Idle | Self::Walk => (frame % 48) as f32 / 48.,
            Self::Guard | Self::Ko => 0.5,
            _ => (frame as f32 / self.len() as f32).min(1.),
        }
    }
    fn ready(self) -> bool {
        matches!(self, Self::Idle | Self::Walk | Self::Guard)
    }
    fn air_kick(self) -> bool {
        matches!(self, Self::AirLight | Self::AirHeavy)
    }
    fn damage(self) -> i16 {
        match self {
            Self::Light => 6,
            Self::Heavy => 14,
            Self::Kick => 9,
            Self::AirLight => 7,
            Self::AirHeavy => 13,
            Self::Skill => 19,
            _ => 0,
        }
    }
}
#[derive(Debug, Clone, Copy, Default)]
pub struct Command {
    pub axis: f32,
    pub light: bool,
    pub heavy: bool,
    pub kick: bool,
    pub jump: bool,
    pub guard: bool,
    pub skill: bool,
}
#[derive(Debug, Clone, Copy)]
pub struct Fighter {
    pub kind: Kind,
    pub x: f32,
    pub y: f32,
    pub facing: f32,
    pub action: Action,
    pub frame: u16,
    pub hp: i16,
    flight: Option<u16>,
    leap_base: f32,
    perch: u8,
    perch_spent: bool,
    turn_wait: u8,
    spent: bool,
    air_used: bool,
    recoil: f32,
    reuse: u16,
    bounce: Option<u16>,
    buffer: Option<(Action, u8)>,
}
impl Fighter {
    fn new(kind: Kind) -> Self {
        let facing = if kind == Kind::Link { 1. } else { -1. };
        Self {
            kind,
            x: -2. * facing,
            y: 0.,
            facing,
            action: Action::Idle,
            frame: 0,
            hp: MAX_HP,
            flight: None,
            leap_base: 0.,
            perch: 0,
            perch_spent: false,
            turn_wait: 0,
            spent: false,
            air_used: false,
            recoil: 0.,
            reuse: 0,
            bounce: None,
            buffer: None,
        }
    }
    pub(crate) fn can_rejump(&self) -> bool {
        self.perch > 0
    }
    pub(crate) fn is_rejumping(&self) -> bool {
        self.leap_base > 0.
    }
    pub fn reversed(&self) -> bool {
        self.facing != if self.kind == Kind::Link { 1. } else { -1. }
    }
    fn face_opponent(&mut self, other_x: f32, fresh_guard: bool) {
        let dx = other_x - self.x;
        if dx.abs() < 0.06 || dx.signum() == self.facing {
            self.turn_wait = 0;
            return;
        }
        if self.action == Action::Jump || fresh_guard {
            self.facing = dx.signum();
            self.turn_wait = 0;
        } else if matches!(self.action, Action::Idle | Action::Walk) {
            self.turn_wait += 1;
            if self.turn_wait >= 8 {
                self.facing = dx.signum();
                self.turn_wait = 0;
            }
        } else {
            // A committed attack or an already-raised guard stays on its side.
            self.turn_wait = 0;
        }
    }
    pub fn electric_skill(&self) -> bool {
        self.kind == Kind::Pikachu && self.action == Action::Skill
    }
    pub fn discharging(&self) -> bool {
        self.electric_skill()
            && (thunderbolt::BOLT_BEGIN..thunderbolt::BOLT_END).contains(&self.frame)
    }
    fn action_ticks(&self) -> u16 {
        if self.electric_skill() {
            thunderbolt::FINISH
        } else {
            self.action.len()
        }
    }
    fn act(&mut self, action: Action) {
        if action == Action::Hurt || action == Action::Ko {
            self.perch = 0;
        }
        if self.electric_skill() && action != Action::Skill && self.y > 0. {
            // Interrupting the hover puts Pikachu on the descending half of
            // its normal jump curve at the current height, not on the floor.
            let t = (1. + (1. - self.y / (1.86 * FIGHTER_SCALE)).max(0.).sqrt()) * 0.5;
            self.flight = Some(3 + (37. * t).round() as u16);
            self.air_used = true;
        }
        self.action = action;
        self.frame = 0;
        self.spent = false;
        self.bounce = None;
    }
    /// A blocking shield arrests the outgoing limb. Renderer and collision use the same recovery.
    pub fn pose_frame(&self) -> u16 {
        if self.electric_skill() {
            thunderbolt::pose(self.frame)
        } else if let Some(hit) = self.bounce {
            hit.saturating_sub((self.frame - hit) * 3 / 2)
        } else {
            self.frame
        }
    }
    fn active(&self) -> bool {
        let (lo, hi) = match self.action {
            Action::Light => (9, 13),
            Action::Heavy => (15, 23),
            Action::Kick => (13, 18),
            Action::AirLight => (4, 8),
            Action::AirHeavy => (10, 16),
            Action::Skill => return self.discharging(),
            _ => return false,
        };
        (lo..=hi).contains(&self.frame)
    }
    fn queue(&mut self, c: Command) {
        let action = if c.jump
            && (self.flight.is_none() || (self.action == Action::Jump && !self.perch_spent))
        {
            Some(Action::Jump)
        } else if c.skill {
            Some(Action::Skill)
        } else if c.heavy {
            Some(Action::Heavy)
        } else if c.light {
            Some(Action::Light)
        } else if c.kick {
            Some(Action::Kick)
        } else {
            None
        };
        if let Some(a) = action {
            self.buffer = Some((a, 9));
        }
    }
    fn jump_height(&self, frame: u16) -> f32 {
        let u = ((f32::from(frame) - 3.) / 37.).clamp(0., 1.);
        let peak = if self.kind == Kind::Link { 1.66 } else { 1.86 };
        let boost = if self.leap_base > 0. { 0.44 } else { 1. };
        self.leap_base * (1. - u) + FIGHTER_SCALE * 4. * u * (1. - u) * peak * boost
    }
    fn step(&mut self, c: Command) {
        self.reuse = self.reuse.saturating_sub(1);
        self.x += self.recoil;
        self.recoil *= 0.75;
        if self.perch > 0 {
            if self.buffer.is_some_and(|(a, _)| a == Action::Jump) {
                self.buffer = None;
                self.leap_base = self.y;
                self.flight = Some(0);
                self.perch = 0;
                self.perch_spent = true;
                self.air_used = false;
                self.act(Action::Jump);
            } else {
                self.perch -= 1;
                if self.perch == 0 {
                    self.perch_spent = true;
                }
            }
            return;
        }
        self.frame = self.frame.wrapping_add(1);
        if let Some(mut j) = self.flight {
            j += 1;
            self.y = self.jump_height(j);
            if j >= 42 {
                self.flight = None;
                self.leap_base = 0.;
                self.perch_spent = false;
                self.air_used = false;
                self.y = 0.;
                self.buffer = None;
                if self.action == Action::Jump || self.action.air_kick() {
                    self.act(Action::Idle);
                }
            } else {
                self.flight = Some(j);
                if self.action == Action::Jump {
                    self.frame = j;
                }
            }
        }
        if self.electric_skill() {
            self.y = thunderbolt::lift(self.frame);
        }
        if !self.action.ready() && self.action != Action::Jump && self.frame >= self.action_ticks()
        {
            if let Some(j) = self.flight {
                self.act(Action::Jump);
                self.frame = j;
            } else {
                self.act(Action::Idle);
            }
        }
        let axis = if c.axis.is_finite() {
            c.axis.clamp(-1., 1.)
        } else {
            0.
        };
        let next = self.buffer.take();
        if let Some(j) = self.flight {
            if self.action != Action::Hurt {
                self.x += axis * if self.leap_base > 0. { 0.071 } else { 0.039 };
                if let Some((k, _)) = next {
                    if !self.air_used
                        && (4..40).contains(&j)
                        && matches!(k, Action::Light | Action::Heavy)
                    {
                        self.act(if k == Action::Light {
                            Action::AirLight
                        } else {
                            Action::AirHeavy
                        });
                        self.air_used = true;
                        return;
                    }
                }
            }
        } else if self.action.ready() {
            if let Some((k, _)) = next {
                if k != Action::Skill || self.reuse == 0 {
                    self.act(k);
                    if k == Action::Jump {
                        self.flight = Some(0);
                        if c.light || c.heavy {
                            self.buffer = Some((
                                if c.heavy {
                                    Action::Heavy
                                } else {
                                    Action::Light
                                },
                                8,
                            ));
                        }
                    }
                    if k == Action::Skill {
                        self.reuse = if self.kind == Kind::Pikachu { 145 } else { 72 };
                    }
                    return;
                }
            }
            let k = if c.guard {
                Action::Guard
            } else if axis.abs() > 0.02 {
                Action::Walk
            } else {
                Action::Idle
            };
            if self.action != k {
                self.act(k);
            }
            if k == Action::Walk {
                self.x += axis
                    * if self.kind == Kind::Pikachu {
                        0.054
                    } else {
                        0.047
                    };
            }
        } else if self.kind == Kind::Link
            && self.action == Action::Kick
            && (4..=16).contains(&self.frame)
        {
            self.x += self.facing * 0.042;
        }
        self.buffer = next.and_then(|(k, n)| if n > 1 { Some((k, n - 1)) } else { None });
    }
}

#[derive(Debug, Clone, Copy, PartialEq)]
pub struct Contact {
    pub point: [f32; 2],
    pub direction: [f32; 2],
    pub facing: f32,
    pub action: Action,
    pub blocked: bool,
    pub rear: bool,
    pub age: u8,
    pub serial: u32,
}

pub struct Duel {
    pub fighters: [Fighter; 2],
    pub round: u32,
    pub round_over: bool,
    pub blocked: bool,
    pub contacts: [Option<Contact>; 2],
    contact_serial: u32,
    pub shock: u8,
    cpu: Cpu,
    stop: u8,
    over_ticks: u16,
}
impl Duel {
    pub fn new() -> Self {
        Self::start(1)
    }
    fn start(round: u32) -> Self {
        Self {
            fighters: [Fighter::new(Kind::Link), Fighter::new(Kind::Pikachu)],
            round,
            round_over: false,
            blocked: false,
            contacts: [None; 2],
            contact_serial: 0,
            shock: 0,
            cpu: Cpu::new(round),
            stop: 0,
            over_ticks: 0,
        }
    }
    pub fn reset(&mut self) {
        *self = Self::start(self.round.wrapping_add(1));
    }
    pub fn camera_x(&self) -> f32 {
        ((self.fighters[0].x + self.fighters[1].x) * 0.5).clamp(-1.35, 1.35)
    }
    fn perch(&mut self, before: [Fighter; 2]) {
        let snapshot = self.fighters;
        for i in 0..2 {
            let f = &mut self.fighters[i];
            let other = &snapshot[1 - i];
            if f.action != Action::Jump || f.perch_spent || other.y > 0.025 {
                f.perch_spent |= f.perch > 0;
                f.perch = 0;
                continue;
            }
            let Some(y) = regions::support(other, f.x) else {
                f.perch_spent |= f.perch > 0;
                f.perch = 0;
                continue;
            };
            let y = y + 0.025;
            if f.perch > 0 {
                f.y = y;
            } else if before[i].perch == 0 && f.y < before[i].y && f.y <= y && before[i].y >= y {
                f.y = y;
                f.perch = 8;
            }
        }
    }
    fn separate(&mut self, previous: [Fighter; 2], poses: [regions::Pose; 2]) {
        for f in &mut self.fighters {
            f.x = f.x.clamp(-WALL, WALL);
        }
        let [a, b] = &mut self.fighters;
        let current = usize::from(a.x > b.x);
        let prior = usize::from(previous[0].x > previous[1].x);
        let gap_for = |left| {
            if left == 0 {
                regions::spacing(poses[0], poses[1], a, b)
            } else {
                regions::spacing(poses[1], poses[0], b, a)
            }
        };
        let mut gap = gap_for(current);
        // Only accept a side swap when the actual 3D poses clear each other
        // in height. Sliding or being pushed cannot tunnel through an opponent.
        let order = if current != prior && (gap > 0. || gap_for(prior) > 0.) {
            gap = gap_for(prior).max(0.03);
            prior
        } else {
            current
        };
        let (left, right) = if order == 0 { (a, b) } else { (b, a) };
        let too_far = right.x - left.x - MAX_GAP;
        if too_far > 0. {
            let l = (previous[order].x - left.x).max(0.);
            let r = (right.x - previous[1 - order].x).max(0.);
            let share = if l + r > 0. { l / (l + r) } else { 0.5 };
            left.x += too_far * share;
            right.x -= too_far * (1. - share);
        }
        let excess = gap - (right.x - left.x);
        if excess > 0. {
            let l = (excess * 0.5).min(left.x + WALL);
            let r = (excess - l).min(WALL - right.x);
            right.x += r;
            left.x -= (excess - r).min(left.x + WALL);
        }
    }
    pub fn tick(&mut self, player: Command) {
        self.tick_with(player, None);
    }
    pub(crate) fn tick_with(&mut self, player: Command, opponent: Option<Command>) {
        // Effects advance at 60 Hz, including during hitstop and KO.
        for slot in &mut self.contacts {
            if let Some(contact) = slot {
                contact.age += 1;
                if contact.age >= CONTACT_TICKS {
                    *slot = None;
                }
            }
        }
        self.shock = self.shock.saturating_sub(1);
        if self.round_over {
            self.over_ticks += 1;
            if self.over_ticks >= 150 {
                self.reset();
            }
            return;
        }
        self.fighters[0].queue(player);
        if self.stop > 0 {
            self.stop -= 1;
            // Hold the combat poses but keep the hovering discharge on its
            // 90-tick clock. Its height is constant until the bolt ends.
            if self.fighters[1].discharging() {
                self.fighters[1].frame += 1;
            }
            return;
        }
        let bot = opponent.unwrap_or_else(|| self.cpu.decide(&self.fighters[1], &self.fighters[0]));
        self.fighters[1].queue(bot);
        let previous = self.fighters;
        self.fighters[0].step(player);
        self.fighters[1].step(bot);
        self.perch(previous);
        let poses = self.fighters.each_ref().map(regions::pose);
        self.separate(previous, poses);
        let [a, b] = &mut self.fighters;
        a.face_opponent(
            b.x,
            previous[0].action != Action::Guard && a.action == Action::Guard,
        );
        b.face_opponent(
            a.x,
            previous[1].action != Action::Guard && b.action == Action::Guard,
        );
        let turned = [a.facing, b.facing] != [previous[0].facing, previous[1].facing];
        let poses = self.fighters.each_ref().map(regions::pose);
        if turned {
            self.separate(self.fighters, poses);
        }
        let [a, b] = self.fighters;
        let hits = [
            regions::strike(&a, &b, poses[0], poses[1]),
            regions::strike(&b, &a, poses[1], poses[0]),
        ];
        for (i, hit) in hits.into_iter().enumerate() {
            if let Some(hit) = hit {
                let attack = [a, b][i];
                let blocked = hit.blocked;
                self.contact_serial = self.contact_serial.wrapping_add(1);
                self.contacts[i] = Some(Contact {
                    point: hit.point,
                    direction: hit.direction,
                    facing: attack.facing,
                    action: attack.action,
                    blocked,
                    rear: hit.rear,
                    age: 0,
                    serial: self.contact_serial,
                });
                let attacker = &mut self.fighters[i];
                attacker.spent = true;
                if blocked && !attacker.electric_skill() {
                    attacker.bounce = Some(attacker.frame);
                }
                let defender = &mut self.fighters[1 - i];
                self.blocked = blocked;
                self.stop = self.stop.max(if blocked {
                    5
                } else if matches!(
                    attack.action,
                    Action::Heavy | Action::Skill | Action::AirHeavy
                ) {
                    8
                } else {
                    4
                });
                defender.recoil = attack.facing * if blocked { 0.028 } else { 0.078 };
                if !blocked {
                    defender.hp = (defender.hp - attack.action.damage()).max(0);
                    defender.act(if defender.hp == 0 {
                        Action::Ko
                    } else {
                        Action::Hurt
                    });
                    if attack.kind == Kind::Pikachu && attack.action == Action::Skill {
                        self.shock = 16;
                    }
                }
            }
        }
        if self.fighters.iter().any(|f| f.hp == 0) {
            self.round_over = true;
            self.over_ticks = 0;
        }
    }
}

#[cfg(test)]
#[path = "game/duel_tests.rs"]
mod duel_tests;
