export const CAMERA_ACTIONS = Object.freeze({
  CHECKIN: 'checkin',
  CHECKOUT: 'checkout',
  BREAK_START: 'break_start',
  BREAK_END: 'break_end'
});

const CAMERA_ACTION_ALIASES = Object.freeze({
  checkin: CAMERA_ACTIONS.CHECKIN,
  in: CAMERA_ACTIONS.CHECKIN,
  checkout: CAMERA_ACTIONS.CHECKOUT,
  out: CAMERA_ACTIONS.CHECKOUT,
  break_start: CAMERA_ACTIONS.BREAK_START,
  break_end: CAMERA_ACTIONS.BREAK_END
});

export function normalizeCameraAction(action) {
  const key = String(action || '').trim().toLowerCase();
  return CAMERA_ACTION_ALIASES[key] || CAMERA_ACTIONS.CHECKIN;
}

export const BREAK_STATUS = Object.freeze({
  NONE: 'NONE',
  ON_BREAK: 'ON_BREAK',
  COMPLETED: 'COMPLETED'
});

export const ROSTER_TABS = Object.freeze({
  MY: 'MY',
  SUMMARY: 'SUMMARY',
  CAPTAIN: 'CAPTAIN',
  SWAP_INCOMING: 'SWAP_INCOMING',
  LEAVES: 'LEAVES'
});

export const HISTORY_TABS = Object.freeze({
  LATE: 'LATE',
  ABSENT: 'ABSENT',
  AUDIT: 'AUDIT'
});
