// Keyboard and mouse input. Arrows or WASD drive, Space boosts, P pauses,
// R restarts, M mutes. Clicks land on the title and finish buttons. The
// state the race reads is just steer/throttle/brake/boost plus edge actions.
export const ACTION_CONFIRM = 1;
export const ACTION_PAUSE = 2;
export const ACTION_RESTART = 4;
export const ACTION_MUTE = 8;

const KEYMAP = {
  ArrowUp: 'up',
  KeyW: 'up',
  ArrowDown: 'down',
  KeyS: 'down',
  ArrowLeft: 'left',
  KeyA: 'left',
  ArrowRight: 'right',
  KeyD: 'right',
  Space: 'boost',
};

export function createInput(canvas) {
  const keys = new Set();
  let actions = 0;
  let click = null;

  function onKeyDown(event) {
    const mapped = KEYMAP[event.code];
    if (mapped) {
      keys.add(mapped);
      // Space is both boost and confirm, so it starts the race from the
      // title screen and boosts while racing.
      if (event.code === 'Space') actions |= ACTION_CONFIRM;
      event.preventDefault();
      return;
    }
    if (event.code === 'Enter' || event.code === 'Space') actions |= ACTION_CONFIRM;
    if (event.code === 'KeyP' || event.code === 'Escape') actions |= ACTION_PAUSE;
    if (event.code === 'KeyR') actions |= ACTION_RESTART;
    if (event.code === 'KeyM') actions |= ACTION_MUTE;
  }
  function onKeyUp(event) {
    const mapped = KEYMAP[event.code];
    if (mapped) keys.delete(mapped);
  }
  function onClick(event) {
    const rect = canvas.getBoundingClientRect();
    click = { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('click', onClick);

  return {
    /** The driving state right now: steer -1..1, throttle/brake/boost 0..1. */
    drive() {
      const steer = (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
      return {
        steer,
        throttle: keys.has('up') ? 1 : 0,
        brake: keys.has('down') ? 1 : 0,
        boost: keys.has('boost') ? 1 : 0,
      };
    },
    takeActions() {
      const taken = actions;
      actions = 0;
      return taken;
    },
    takeClick() {
      const taken = click;
      click = null;
      return taken;
    },
  };
}
