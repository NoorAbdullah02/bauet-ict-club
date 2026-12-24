import test from 'node:test';
import assert from 'node:assert/strict';
import { run, plain } from './terminal.js';

const now = new Date(2026, 11, 25, 9);
const events = [{ date: '2026-12-20', title: 'Old' }, { date: '2027-01-02', title: 'Later' }, { date: '2026-12-27T00:00:00.000Z', title: 'Soon', location: 'Lab 1' }];

test('next picks the nearest event that has not passed and counts the days', () => {
  assert.deepEqual(run('next', { events, now }).lines, ['2026-12-27  Soon @ Lab 1', '2 days to go']);
});

test('empty data says so instead of inventing anything', () => {
  for (const c of ['next', 'events', 'week', 'notices']) assert.match(run(c, { now }).lines[0], /^No /);
});

test('open only goes to known pages', () => {
  assert.equal(run('cd ~/team/', {}).open, '/team');
  assert.equal(run('open https://example.com', {}).open, undefined);
});

test('sentences go to the AI, even when they start with a command word', () => {
  assert.equal(run('join korbo kivabe?', {}).ask, 'join korbo kivabe?');
  assert.equal(run('ask who leads the club', {}).ask, 'who leads the club');
  assert.equal(run('join', {}).open, '/join');
});

test('markdown from the AI is shown as plain text', () => {
  assert.equal(plain('**Join** at [the page](/join)'), 'Join at the page (/join)');
});
