// R36S face buttons are named by position: east A, south B, north X, west Y.
const keys = {
  ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right',
  Space: 'light', Enter: 'light', KeyK: 'light', Backspace: 'heavy', KeyJ: 'heavy',
  KeyI: 'jump', KeyU: 'guard', KeyQ: 'kick', KeyE: 'skill',
};
const padButtons = {light: 1, heavy: 0, jump: 3, guard: 2, kick: 4, skill: 5, left: 14, right: 15};

export function createInput() {
  const controls = [...document.querySelectorAll('#arena-controls button[data-action]')];
  // Shortcut buttons share the same individual actions as a two-finger chord.
  const bindings = new Map(controls.map(button => [button, button.dataset.action.split(' ')]));
  const held = new Map();
  const captureOwners = new Map();
  const pending = new Set();
  let padDown = new Set();
  let axis = 0;
  let suspended = false;
  let readPads = () => navigator.getGamepads?.() || [];

  function heldActions() {
    const down = new Set(padDown);
    for (const actions of held.values()) for (const action of actions) down.add(action);
    return down;
  }

  function paint(down = heldActions()) {
    const visible = new Set(down);
    if (axis !== 0) visible.add(axis < 0 ? 'left' : 'right');
    for (const [button, actions] of bindings) {
      const active = actions.every(action => visible.has(action));
      if (button.getAttribute('aria-pressed') !== String(active)) {
        button.setAttribute('aria-pressed', String(active));
      }
    }
  }

  function press(source, actions) {
    if (held.has(source) || suspended) return;
    const entry = [...actions];
    held.set(source, entry);
    pending.add(entry);
    paint();
  }

  function release(source, cancelled = false) {
    captureOwners.delete(source);
    if (cancelled) pending.delete(held.get(source));
    if (held.delete(source)) paint();
  }

  for (const [button, actions] of bindings) {
    button.addEventListener('pointerdown', event => {
      if (event.button !== 0) return;
      event.preventDefault();
      try {
        button.setPointerCapture(event.pointerId);
        if (button.hasPointerCapture(event.pointerId)) captureOwners.set(event.pointerId, button);
      }
      catch (error) {
        // Synthetic pointer events have no active pointer to capture.
        if (error.name !== 'NotFoundError') throw error;
      }
      press(event.pointerId, actions);
    });
    button.addEventListener('lostpointercapture', event => release(event.pointerId, true));
    // Assistive technology can activate a button without any pointer or key events.
    button.addEventListener('click', event => {
      if (event.detail !== 0) return;
      press(button, actions);
      release(button);
    });
    button.addEventListener('blur', () => {
      for (const code of ['Space', 'Enter', 'NumpadEnter']) release(`button:${code}`, true);
    });
  }
  window.addEventListener('pointerup', event => release(event.pointerId));
  window.addEventListener('pointercancel', event => release(event.pointerId, true));
  window.addEventListener('keydown', event => {
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    const activatesButton = ['Space', 'Enter', 'NumpadEnter'].includes(event.code) && bindings.has(event.target);
    if (!activatesButton && !keys[event.code]) return;
    event.preventDefault();
    if (!event.repeat) {
      if (activatesButton) press(`button:${event.code}`, bindings.get(event.target));
      else press(event.code, [keys[event.code]]);
    }
  });
  window.addEventListener('keyup', event => {
    if (held.has(`button:${event.code}`)) event.preventDefault();
    release(`button:${event.code}`);
    release(event.code);
  });

  function suspend() {
    suspended = true;
    held.clear();
    captureOwners.clear();
    pending.clear();
    padDown.clear();
    axis = 0;
    paint();
  }
  window.addEventListener('blur', suspend);
  window.addEventListener('focus', () => { suspended = document.hidden; });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) suspend();
    else suspended = !document.hasFocus();
  });

  function connectedPads() {
    try { return readPads(); }
    catch (error) {
      // Gamepad access can be disabled by an embedded viewer's permissions policy.
      if (error.name !== 'SecurityError') throw error;
      readPads = () => [];
      return [];
    }
  }

  return () => {
    // Capture can disappear before the browser dispatches lostpointercapture.
    for (const [id, button] of captureOwners) {
      if (!button.hasPointerCapture(id)) release(id, true);
    }
    const pressed = new Set([...pending].flat());
    pending.clear();
    const nextPad = new Set();
    axis = 0;
    for (const pad of suspended ? [] : connectedPads()) {
      if (!pad || pad.mapping !== 'standard') continue;
      for (const [action, index] of Object.entries(padButtons)) {
        if (pad.buttons[index]?.pressed) nextPad.add(action);
      }
      const x = pad.axes[0] || 0;
      if (Math.abs(x) > .22 && Math.abs(x) > Math.abs(axis)) axis = x;
    }
    for (const action of nextPad) if (!padDown.has(action)) pressed.add(action);
    padDown = nextPad;
    const down = heldActions();
    paint(down);

    // A complete tap can land between two simulation ticks. Give it one tick of travel or guard.
    const movement = down.has('left') || down.has('right') ? down : pressed;
    const digital = Number(movement.has('right')) - Number(movement.has('left'));
    return {pressed, guard: down.has('guard') || pressed.has('guard'), direction: digital || axis};
  };
}
