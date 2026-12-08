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
    pika.frame = 25;
    let mut block = None;
    for gap in 110..260 {
        pika.x = link.x + gap as f32 / 100.;
        let contact = regions::strike(pika, link, regions::pose(pika), regions::pose(link));
        if contact == Some(true) {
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
            let saved = d.fighters[1].frame;
            d.tick(Command::default());
            assert_eq!(d.fighters[1].frame, saved);
            break;
        }
    }
    assert!(seen);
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
