import test from 'node:test';
import assert from 'node:assert/strict';
import { journey } from './journey.js';

test('a new member starts at level 1 with nothing earned', () => {
  const j = journey({});
  assert.equal(j.level, 1); assert.equal(j.pct, 0); assert.equal(j.toNext, 50);
  assert.equal(j.milestones.filter((m) => m.earned).length, 0);
  assert.equal(j.next.key, 'first');
});
test('level and progress follow the points', () => {
  const j = journey({ points: 120, eventsCount: 3 });
  assert.equal(j.level, 3); assert.equal(j.into, 20); assert.equal(j.pct, 40); assert.equal(j.toNext, 30);
});
test('milestones are earned from events and points, and the next one shows progress', () => {
  const j = journey({ points: 100, eventsCount: 4 });
  assert.deepEqual(j.milestones.filter((m) => m.earned).map((m) => m.key), ['first', 'regular', 'century']);
  assert.equal(j.next.key, 'star'); assert.equal(j.next.have, 4); assert.equal(j.next.pct, 80);
});
test('bad numbers do not break it', () => {
  assert.equal(journey({ points: -5, eventsCount: 'x' }).level, 1);
});
