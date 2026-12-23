import 'package:bauet_ict_club/widgets/event_calendar.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('a weekly session is found on the weekday the admin typed', () {
    final thursday = DateTime(2026, 12, 24).weekday;
    expect(meetsOn('Thursday', thursday), isTrue);
    expect(meetsOn('Sun & Thu', thursday), isTrue);
    expect(meetsOn('Every day', thursday), isTrue);
    expect(meetsOn('Friday', thursday), isFalse);
    expect(meetsOn('', thursday), isFalse);
  });
}
