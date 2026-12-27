import 'package:flutter_test/flutter_test.dart';
import 'package:bauet_ict_club/core/utils.dart';

void main() {
  test('a new member is level 1 with nothing earned', () {
    final j = memberJourney(points: 0, events: 0);
    expect(j.level, 1);
    expect(j.toNext, 50);
    expect(j.milestones.where((m) => m.earned), isEmpty);
    expect(j.next!.name, 'First Step');
  });
  test('level and progress follow the points', () {
    final j = memberJourney(points: 120, events: 3);
    expect(j.level, 3);
    expect(j.into, 20);
    expect(j.toNext, 30);
  });
  test('milestones match the website', () {
    final j = memberJourney(points: 100, events: 4);
    expect(j.milestones.where((m) => m.earned).map((m) => m.name), ['First Step', 'Regular', 'Century']);
    expect(j.next!.name, 'Club Star');
    expect(j.next!.have, 4);
    expect(j.next!.fraction, 0.8);
  });
}
