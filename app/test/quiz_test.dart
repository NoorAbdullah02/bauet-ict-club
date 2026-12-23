import 'package:bauet_ict_club/screens/quiz_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('quiz times are shown in Bangladesh time', () {
    expect(quizWhen('2026-12-23T12:00:00.000Z'), '2026-12-23 18:00');
    expect(quizWhen('2026-12-31T20:30:00Z'), '2027-01-01 02:30');
    expect(quizWhen(null), '');
  });

  test('time left reads like a person would say it', () {
    final now = DateTime.utc(2026, 12, 23, 12);
    expect(quizUntil('2026-12-29T12:00:00Z', now), '6 days');
    expect(quizUntil('2026-12-23T15:00:00Z', now), '3 hours');
    expect(quizUntil('2026-12-23T12:01:00Z', now), '1 minute');
  });
}
