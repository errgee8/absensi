import test from 'node:test';
import assert from 'node:assert/strict';
import { computeShiftLateMinutes, computeEffectiveLateMinutes, resolveShift } from '../src/utils/shiftResolver.js';

const SCHEDULES = [
  { id: 1, name: 'Shift 1', start_time: '13:30', end_time: '22:30', venue: 'LuckyCat', division: 'Server' },
  { id: 2, name: 'Shift 2', start_time: '18:30', end_time: '03:30', venue: 'LuckyCat', division: 'Server' }
];

test('on-time and within 10-minute grace period produce 0 effective late minutes', () => {
  const onTime = {
    staff_venue: 'LuckyCat',
    staff_division: 'Server',
    scheduled_start: '13:30',
    scheduled_end: '22:30',
    checkin_time: '2026-12-23T13:30:00+08:00'
  };
  const withinGrace = {
    ...onTime,
    checkin_time: '2026-12-23T13:40:00+08:00'
  };
  assert.equal(computeEffectiveLateMinutes(onTime, SCHEDULES, null, 10), 0);
  assert.equal(computeEffectiveLateMinutes(withinGrace, SCHEDULES, null, 10), 0);
});

test('late beyond 10-minute grace period counts minutes after grace', () => {
  const lateShift = {
    staff_venue: 'LuckyCat',
    staff_division: 'Server',
    scheduled_start: '13:30',
    scheduled_end: '22:30',
    checkin_time: '2026-12-23T13:55:00+08:00'
  };
  assert.equal(computeShiftLateMinutes(lateShift, SCHEDULES), 25);
  assert.equal(computeEffectiveLateMinutes(lateShift, SCHEDULES, null, 10), 15);
});

test('resolveShift honors explicit scheduled_start/scheduled_end custom shifts', () => {
  const custom = resolveShift(
    {
      staff_venue: 'LuckyCat',
      staff_division: 'Server',
      scheduled_start: '15:00',
      scheduled_end: '23:00',
      checkin_time: '2026-12-23T15:00:00+08:00'
    },
    SCHEDULES
  );
  assert.equal(custom.startTime, '15:00');
  assert.equal(custom.endTime, '23:00');
});

test('overnight shift check-in after midnight is still evaluated accurately', () => {
  const overnight = {
    staff_venue: 'LuckyCat',
    staff_division: 'Server',
    scheduled_start: '23:30',
    scheduled_end: '08:30',
    checkin_time: '2026-12-24T00:00:00+08:00'
  };
  assert.equal(computeShiftLateMinutes(overnight, SCHEDULES), 30);
  assert.equal(computeEffectiveLateMinutes(overnight, SCHEDULES, null, 10), 20);
});
