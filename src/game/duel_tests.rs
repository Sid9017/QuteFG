use super::*;

#[test]
fn local_opponent_closes_distance_and_can_win_a_round() {
    let mut d = Duel::new();
    let mut saw_special = false;
    let mut saw_hit = false;
    assert_eq!(
        (d.fighters[0].kind, d.fighters[1].kind),
        (Kind::Link, Kind::Pikachu)
    );
    for _ in 0..60 * 90 {
        d.tick(Command::default());
        saw_special |= d.fighters[1].action == Action::Skill;
        saw_hit |= d.fighters[0].hp < MAX_HP;
        if d.round_over {
            break;
        }
    }
    assert!(saw_special && saw_hit);
    assert!(d.round_over);
    assert_eq!(d.fighters[0].hp, 0);
    for _ in 0..150 {
        d.tick(Command::default());
    }
    assert_eq!(d.round, 2);
    assert_eq!(d.fighters[0].hp, MAX_HP);
}
#[test]
fn player_can_win_without_an_automated_demo_controller() {
    let mut d = Duel::new();
    for n in 0..60 * 100 {
        let a = d.fighters[0];
        let b = d.fighters[1];
        let gap = b.x - a.x;
        let input = Command {
            axis: if gap > 1.45 { 1.0 } else { 0.0 },
            heavy: gap < 2.1 && n % 11 == 0,
            light: gap < 1.8 && n % 9 == 0,
            ..Default::default()
        };
        d.tick(input);
        if d.round_over {
            break;
        }
    }
    assert!(d.round_over);
    assert_eq!(d.fighters[1].hp, 0);
    assert!(d.fighters[0].hp > 0);
}
#[test]
fn jumping_attack_keeps_its_flight_and_expires_on_landing() {
    for heavy in [false, true] {
        let mut f = Fighter::new(Kind::Link);
        let mut peak = 0.0f32;
        for tick in 0..46 {
            let cmd = Command {
                jump: tick == 0,
                heavy: tick == 12 && heavy,
                light: tick == 12 && !heavy,
                ..Default::default()
            };
            f.queue(cmd);
            f.step(cmd);
            if tick == 12 {
                assert_eq!(
                    f.action,
                    if heavy {
                        Action::AirHeavy
                    } else {
                        Action::AirLight
                    }
                );
            }
            peak = peak.max(f.y);
        }
        assert_eq!(f.y, 0.);
        assert!(f.flight.is_none());
        assert!((peak - 1.66 * FIGHTER_SCALE).abs() < 0.01);
    }
}
#[test]
fn lightning_respects_range_shield_and_hitstop() {
    let mut d = Duel::new();
    let [link, pika] = &mut d.fighters;
    link.x = -0.7;
    pika.x = 0.7;
    link.act(Action::Guard);
    pika.act(Action::Skill);
    pika.frame = thunderbolt::BOLT_BEGIN;
    pika.y = thunderbolt::lift(pika.frame);
    let mut block = None;
    for gap in 110..260 {
        pika.x = link.x + gap as f32 / 100.;
        let contact = regions::strike(pika, link, regions::pose(pika), regions::pose(link));
        if contact.is_some_and(|c| c.blocked) {
            block = Some(pika.x);
            break;
        }
    }
    assert!(
        block.is_some(),
        "shield should intercept a ray at achievable spacing"
    );
    pika.x = 4.;
    assert_eq!(
        regions::strike(pika, link, regions::pose(pika), regions::pose(link)),
        None
    );
    let mut seen = false;
    for _ in 0..3000 {
        d.tick(Command::default());
        if d.shock > 0 {
            seen = true;
            assert!(!d.blocked);
            assert!(d.fighters[0].hp < MAX_HP);
            let saved = d.fighters[0].frame;
            let bolt_frame = d.fighters[1].frame;
            let contact = d.contacts[1].expect("lightning emitted a contact");
            assert_eq!(contact.age, 0);
            assert_eq!(contact.action, Action::Skill);
            assert!(!contact.blocked);
            assert!(contact.point.iter().all(|value| value.is_finite()));
            d.tick(Command::default());
            assert_eq!(d.fighters[0].frame, saved);
            assert_eq!(d.fighters[1].frame, bolt_frame + 1);
            assert_eq!(d.contacts[1], Some(Contact { age: 1, ..contact }));
            break;
        }
    }
    assert!(seen);
}
#[test]
fn full_discharge_is_ninety_ticks_and_ends_on_the_ground() {
    let mut d = Duel::new();
    let mut ticks = 0;
    for n in 0..160 {
        d.tick_with(
            Command::default(),
            Some(Command {
                skill: n == 0,
                ..Command::default()
            }),
        );
        let pika = d.fighters[1];
        if pika.discharging() {
            assert!((pika.y - thunderbolt::lift(thunderbolt::BOLT_BEGIN)).abs() < 1e-6);
            ticks += 1;
            if ticks == 20 {
                d.stop = 8;
            }
        }
    }
    assert_eq!(ticks, 90);
    assert_eq!(d.fighters[1].y, 0.);
    assert_eq!(d.fighters[1].action, Action::Idle);
}

#[test]
fn descending_feet_earn_one_rejump_and_allow_switching_sides() {
    let mut d = Duel::new();
    d.fighters[0].x = -0.9;
    d.fighters[1].x = 0.;
    let neutral = Command::default();
    let mut touched = false;
    for n in 0..42 {
        let axis = if d.fighters[0].x < -0.07 { 1. } else { 0. };
        d.tick_with(
            Command {
                axis,
                jump: n == 0,
                ..neutral
            },
            Some(neutral),
        );
        if d.fighters[0].perch > 0 {
            touched = true;
            break;
        }
    }
    assert!(
        touched,
        "a descending jump should land on the opponent's solid upper body"
    );
    let at = d.fighters[0].y;
    d.tick_with(
        Command {
            axis: 1.,
            jump: true,
            ..neutral
        },
        Some(neutral),
    );
    assert!(d.fighters[0].perch_spent);
    assert_eq!(d.fighters[0].leap_base, at);
    for _ in 0..21 {
        d.tick_with(
            Command {
                axis: 1.,
                jump: true,
                ..neutral
            },
            Some(neutral),
        );
    }
    assert!(d.fighters[0].x > d.fighters[1].x);
    assert_eq!(d.fighters[0].facing, -1.);
    assert_eq!(d.fighters[1].facing, 1.);
    assert_eq!(
        d.fighters[0].flight,
        Some(21),
        "a third jump cannot renew the flight"
    );
}

#[test]
fn front_guard_blocks_but_the_same_guard_loses_to_a_rear_attack() {
    let mut link = Fighter::new(Kind::Link);
    link.act(Action::Guard);
    link.x = 0.;
    let mut pika = Fighter::new(Kind::Pikachu);
    pika.act(Action::Skill);
    pika.frame = thunderbolt::BOLT_BEGIN;
    pika.y = thunderbolt::lift(pika.frame);
    let strike =
        |a: &Fighter, b: &Fighter| regions::strike(a, b, regions::pose(a), regions::pose(b));
    let mut rear_hit = false;
    for gap in 110..260 {
        let distance = gap as f32 / 100.;
        pika.x = distance;
        pika.facing = -1.;
        link.facing = 1.;
        if !strike(&pika, &link).is_some_and(|c| c.blocked && !c.rear) {
            continue;
        }
        pika.x = -distance;
        pika.facing = 1.;
        if !strike(&pika, &link).is_some_and(|c| !c.blocked && c.rear) {
            continue;
        }
        link.face_opponent(pika.x, true);
        assert_eq!(link.facing, -1.);
        if strike(&pika, &link).is_some_and(|c| c.blocked && !c.rear) {
            rear_hit = true;
            break;
        }
    }
    assert!(
        rear_hit,
        "the same attack must break rear guard but block from either front"
    );
}

#[test]
fn camera_tracks_only_midpoint_and_never_orbits() {
    let mut d = Duel::new();
    assert_eq!(d.camera_x(), 0.0);
    d.fighters[0].x += 0.6;
    d.fighters[1].x += 0.6;
    assert!((d.camera_x() - 0.6).abs() < 1e-5);
    d.fighters[0].x = 3.;
    d.fighters[1].x = 5.;
    assert_eq!(d.camera_x(), 1.35);
}
