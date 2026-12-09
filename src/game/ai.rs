//! Local controller only: observe visible poses and spacing, choose a short-lived
//! intention, and submit the same button edges / held inputs as the human fighter.
use super::{Action, Command, Fighter, FIGHTER_SCALE, WALL};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Intent {
    Approach,
    Hold,
    Backstep,
    Brace,
    Jab,
    Tail,
    LowKick,
    Thunder,
    Hop,
}
#[derive(Clone, Debug)]
pub(super) struct Cpu {
    rng: u32,
    remaining: u8,
    intent: Intent,
    guarding: u8,
    strafing: f32,
}
impl Cpu {
    pub(super) fn new(round: u32) -> Self {
        Self {
            rng: round.wrapping_mul(0x9e3779b9) | 1,
            remaining: 5,
            intent: Intent::Approach,
            guarding: 0,
            strafing: 0.,
        }
    }
    fn roll(&mut self) -> u32 {
        let mut x = self.rng;
        x ^= x << 13;
        x ^= x >> 17;
        x ^= x << 5;
        self.rng = x;
        x
    }
    fn select(&mut self, me: &Fighter, enemy: &Fighter) -> Intent {
        let gap = (me.x - enemy.x).abs() / FIGHTER_SCALE;
        let n = self.roll() % 100;
        let corner = (WALL - me.x.abs()) < 0.72;
        let threat = enemy.action.damage() > 0 && enemy.frame < enemy.action.len() / 2;
        let lag = enemy.action == Action::Hurt
            || (enemy.action.damage() > 0 && enemy.frame > enemy.action.len() * 3 / 5);
        if me.y > 0.1 {
            return if gap < 1.9 {
                Intent::Jab
            } else {
                Intent::Approach
            };
        }
        if gap > 2.6 {
            return Intent::Approach;
        }
        if enemy.y > 0.38 && gap < 1.65 {
            return if n < 57 {
                Intent::Brace
            } else if corner {
                Intent::Tail
            } else {
                Intent::Backstep
            };
        }
        if threat && gap < 2.05 && n < 67 {
            return if n < 44 || corner {
                Intent::Brace
            } else {
                Intent::Backstep
            };
        }
        let guard =
            enemy.action == Action::Guard || (enemy.action == Action::Skill && enemy.frame < 36);
        if guard && self.guarding >= 2 && gap < 1.50 {
            return if n < 70 {
                Intent::LowKick
            } else {
                Intent::Backstep
            };
        }
        if (1.50..=2.60).contains(&gap) && me.reuse == 0 && (!guard || n < 24) {
            return Intent::Thunder;
        }
        if lag && gap < 1.65 {
            return if n < 70 { Intent::Tail } else { Intent::Jab };
        }
        if gap > 1.56 {
            return if n < 78 {
                Intent::Approach
            } else if n < 90 {
                Intent::Hop
            } else {
                Intent::Hold
            };
        }
        if guard {
            return if gap > 1.20 {
                Intent::Approach
            } else if n < 60 {
                Intent::LowKick
            } else {
                Intent::Backstep
            };
        }
        if n < 36 {
            Intent::Jab
        } else if n < 55 {
            Intent::Tail
        } else if n < 68 {
            Intent::LowKick
        } else if n < 79 {
            Intent::Brace
        } else if n < 89 && !corner {
            Intent::Backstep
        } else {
            Intent::Hop
        }
    }
    pub(super) fn decide(&mut self, me: &Fighter, enemy: &Fighter) -> Command {
        let mut cmd = Command::default();
        let towards = if (enemy.x - me.x).abs() > 0.03 {
            (enemy.x - me.x).signum()
        } else {
            me.facing
        };
        if me.perch > 0 {
            cmd.jump = true;
            cmd.axis = towards;
            return cmd;
        }
        if self.remaining == 0 {
            if enemy.action == Action::Guard {
                self.guarding = self.guarding.saturating_add(1)
            } else {
                self.guarding = 0;
            }
            self.intent = self.select(me, enemy);
            self.remaining = (7 + self.roll() % 7) as u8;
            // Never queue a surprise follow-up from an obsolete observation during stun.
            if me.action.ready() || me.action == Action::Jump {
                match self.intent {
                    Intent::Jab => cmd.light = true,
                    Intent::Tail => cmd.heavy = true,
                    Intent::LowKick => cmd.kick = true,
                    Intent::Thunder => cmd.skill = true,
                    Intent::Hop => cmd.jump = true,
                    _ => {}
                }
            }
            self.strafing = match self.intent {
                Intent::Approach => 1.,
                Intent::Hop => 0.77,
                Intent::Backstep => -1.,
                Intent::Jab | Intent::LowKick => 0.38,
                _ => 0.,
            };
        } else {
            self.remaining -= 1;
        }
        cmd.axis =
            if self.intent == Intent::Approach && (enemy.x - me.x).abs() < 1.05 * FIGHTER_SCALE {
                0.
            } else {
                self.strafing * towards
            };
        cmd.guard = self.intent == Intent::Brace;
        cmd
    }
}
#[cfg(test)]
mod tests {
    use super::super::Kind;
    use super::*;
    #[test]
    fn reads_distance_and_recovery_not_a_script() {
        let mut bot = Cpu::new(1);
        let me = Fighter::new(Kind::Pikachu);
        let mut enemy = Fighter::new(Kind::Link);
        assert_eq!(bot.select(&me, &enemy), Intent::Approach);
        enemy.x = me.x - 2. * FIGHTER_SCALE;
        assert_eq!(bot.select(&me, &enemy), Intent::Thunder);
        enemy.x = me.x - 1.2 * FIGHTER_SCALE;
        enemy.action = Action::Heavy;
        enemy.frame = 39;
        assert!(matches!(
            bot.select(&me, &enemy),
            Intent::Jab | Intent::Tail
        ));
    }
    #[test]
    fn adapts_to_a_held_guard() {
        let mut bot = Cpu::new(4);
        let me = Fighter::new(Kind::Pikachu);
        let mut enemy = Fighter::new(Kind::Link);
        enemy.x = me.x - FIGHTER_SCALE;
        enemy.action = Action::Guard;
        bot.guarding = 4;
        assert!(matches!(
            bot.select(&me, &enemy),
            Intent::LowKick | Intent::Backstep
        ));
    }
}
