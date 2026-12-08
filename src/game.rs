//! The fixed-step (60 Hz) duel. Player and local CPU submit the same command type.
#[path = "game/ai.rs"]
mod ai;
#[path = "game/regions.rs"]
mod regions;
use ai::Cpu;

pub const FIGHTER_SCALE: f32 = 0.85;
pub const MAX_HP: i16 = 100;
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
            spent: false,
            air_used: false,
            recoil: 0.,
            reuse: 0,
            bounce: None,
            buffer: None,
        }
    }
    fn act(&mut self, action: Action) {
        self.action = action;
        self.frame = 0;
        self.spent = false;
        self.bounce = None;
    }
    /// A blocking shield arrests the outgoing limb. Renderer and collision use the same recovery.
    pub fn pose_frame(&self) -> u16 {
        if let Some(hit) = self.bounce {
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
            Action::Skill if self.kind == Kind::Pikachu => (23, 38),
            _ => return false,
        };
        (lo..=hi).contains(&self.frame)
    }
    fn queue(&mut self, c: Command) {
        let action = if c.jump && self.flight.is_none() {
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
    fn step(&mut self, c: Command) {
        self.reuse = self.reuse.saturating_sub(1);
        self.x += self.recoil;
        self.recoil *= 0.75;
        self.frame = self.frame.wrapping_add(1);
        if let Some(mut j) = self.flight {
            j += 1;
            let u = ((j as f32 - 3.) / 37.).clamp(0., 1.);
            self.y = FIGHTER_SCALE
                * 4.
                * u
                * (1. - u)
                * if self.kind == Kind::Link { 1.66 } else { 1.86 };
            if j >= 42 {
                self.flight = None;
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
        if !self.action.ready() && self.action != Action::Jump && self.frame >= self.action.len() {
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
                self.x += axis * 0.039;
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

pub struct Duel {
    pub fighters: [Fighter; 2],
    pub round: u32,
    pub round_over: bool,
    pub blocked: bool,
    pub impact: u8,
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
            impact: 0,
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
    fn separate(&mut self, gap: f32) {
        let [left, right] = &mut self.fighters;
        left.x = left.x.clamp(-WALL, WALL);
        right.x = right.x.clamp(-WALL, WALL);
        let excess = gap - (right.x - left.x);
        if excess > 0. {
            let l = (excess * 0.5).min(left.x + WALL);
            let r = (excess - l).min(WALL - right.x);
            right.x += r;
            left.x -= (excess - r).min(left.x + WALL);
        }
    }
    pub fn tick(&mut self, player: Command) {
        self.impact = self.impact.saturating_sub(1);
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
            return;
        }
        let bot = self.cpu.decide(&self.fighters[1], &self.fighters[0]);
        self.fighters[1].queue(bot);
        let previous = [self.fighters[0].x, self.fighters[1].x];
        self.fighters[0].step(player);
        self.fighters[1].step(bot);
        let [a, b] = &mut self.fighters;
        let excess = b.x - a.x - MAX_GAP;
        if excess > 0. {
            let l = (previous[0] - a.x).max(0.);
            let r = (b.x - previous[1]).max(0.);
            let share = if l + r > 0. { l / (l + r) } else { 0.5 };
            a.x += excess * share;
            b.x -= excess * (1. - share);
        }
        let poses = [regions::pose(a), regions::pose(b)];
        let gap = regions::spacing(poses[0], poses[1], a.y, b.y);
        self.separate(gap);
        let [a, b] = self.fighters;
        let hits = [
            regions::strike(&a, &b, poses[0], poses[1]),
            regions::strike(&b, &a, poses[1], poses[0]),
        ];
        for i in 0..2 {
            if let Some(blocked) = hits[i] {
                let attack = [a, b][i];
                let attacker = &mut self.fighters[i];
                attacker.spent = true;
                if blocked {
                    attacker.bounce = Some(attacker.frame);
                }
                let defender = &mut self.fighters[1 - i];
                self.blocked = blocked;
                self.impact = 12;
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
