import 'package:bauet_ict_club/screens/quiz_screen.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('quiz times are shown in Bangladesh time', () {
    expect(quizWhen('2026-12-23T12:00:00.000Z'), '2026-12-23 18:00');
    expect(quizWhen('2026-12-31T20:30:00Z'), '2027-01-01 02:30');
    expect(quizWhen(null), '');
  });
}
