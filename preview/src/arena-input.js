// R36S / Gizlet face buttons are named by position: east A, south B, north X, west Y.
const keys = {ArrowLeft:'left', KeyA:'left', ArrowRight:'right', KeyD:'right',
  Space:'light', Enter:'light', KeyK:'light', Backspace:'heavy', KeyJ:'heavy',
  KeyI:'jump', KeyU:'guard', KeyQ:'kick', KeyE:'skill'};
const buttons = {light:1, heavy:0, jump:3, guard:2, kick:4, skill:5, left:14, right:15};
export function createInput() {
  const held = new Set(), taps = new Set();
  let previous = new Set();
  let readPads = () => navigator.getGamepads?.() || [];
  // Some embedded HTML viewers disable Gamepad API access by permissions policy.
  function connectedPads() {
    try { return readPads(); }
    catch (error) {
      if (error.name !== 'SecurityError') throw error;
      readPads = () => [];
      return [];
    }
  }
  window.addEventListener('keydown', event => {
    if (!keys[event.code] || event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    if (!event.repeat) taps.add(keys[event.code]);
    held.add(event.code);
  });
  window.addEventListener('keyup', event => held.delete(event.code));
  window.addEventListener('blur', () => {held.clear(); taps.clear(); previous.clear();});
  return () => {
    const down = new Set([...held].map(key => keys[key]));
    let axis = 0;
    for (const pad of connectedPads()) {
      if (!pad || pad.mapping !== 'standard') continue;
      for (const [action, index] of Object.entries(buttons)) {
        if (pad.buttons[index]?.pressed) down.add(action);
      }
      const x = pad.axes[0] || 0;
      if (Math.abs(x) > .22 && Math.abs(x) > Math.abs(axis)) axis = x;
    }
    const pressed = new Set([...taps, ...[...down].filter(key => !previous.has(key))]);
    previous = down; taps.clear();
    const digital = Number(down.has('right')) - Number(down.has('left'));
    return {pressed, guard:down.has('guard'), direction:digital || axis};
  };
}
