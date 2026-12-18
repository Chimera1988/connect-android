type DockTab = {button: HTMLButtonElement; center: number};
type DockPointer = {
  id: number;
  startX: number;
  startY: number;
  lensCenter: number;
  baseCenter: number;
  canDrag: boolean;
  phase: 'pending' | 'drag' | 'ignore';
  tabs: DockTab[];
  selected: HTMLButtonElement;
};

const dragAttribute = 'data-connect-dock-dragging';
const dragPosition = '--connect-dock-drag-x';
const intentDistance = 9;
const yTolerance = 10;

/** Move the glass only. Navigation still goes through the dock's normal buttons. */
export function enablePwaDockDrag(dock: HTMLElement) {
  if (typeof PointerEvent === 'undefined') return;
  let pointer: DockPointer | null = null;
  let suppressClick = false;
  let settleFrame = 0;
  dock.setAttribute('data-connect-dock-drag', '');

  const resetGlass = () => {
    if (settleFrame) cancelAnimationFrame(settleFrame);
    settleFrame = 0;
    dock.removeAttribute(dragAttribute);
    dock.style.removeProperty(dragPosition);
  };

  function onDown(event: PointerEvent) {
    if (!event.isPrimary) {
      if (pointer) finish(pointer.id, false);
      suppressClick = true;
      return;
    }
    if (event.button !== 0 || pointer) return;
    resetGlass();
    suppressClick = false;
    const selected = dock.querySelector<HTMLButtonElement>(':scope > .connect-calls-tab.selected')
      ?? dock.querySelector<HTMLButtonElement>(':scope > .nav-tab.selected');
    if (!selected) return;

    const glass = getComputedStyle(dock, '::before');
    const box = dock.getBoundingClientRect();
    const width = parseFloat(glass.width);
    if (glass.content === 'none' || !(width > 0) || box.width === 0) return;
    const baseCenter = box.left + dock.clientLeft + parseFloat(glass.left) + width / 2;
    const lensCenter = baseCenter + new DOMMatrixReadOnly(glass.transform === 'none' ? undefined : glass.transform).m41;
    const scale = parseFloat(glass.scale) || 1;
    const lensTop = box.top + dock.clientTop + parseFloat(glass.top);
    const lensBottom = box.top + dock.clientTop + dock.clientHeight - parseFloat(glass.bottom);
    const canDrag = Math.abs(event.clientX - lensCenter) <= width * scale / 2 &&
      event.clientY >= lensTop && event.clientY <= lensBottom;
    const tabs = Array.from(dock.querySelectorAll<HTMLButtonElement>(':scope > button.nav-tab:not(:disabled)'))
      .map(button => {
        const rect = button.getBoundingClientRect();
        return {button, center: (rect.left + rect.right) / 2};
      }).sort((a,b) => a.center - b.center);
    if (tabs.length < 2) return;
    pointer = {
      id: event.pointerId, startX: event.clientX, startY: event.clientY,
      baseCenter, lensCenter, canDrag, phase: 'pending', tabs, selected,
    };
  }

  function shiftedCenter(state: DockPointer, x: number) {
    return Math.max(state.tabs[0].center, Math.min(state.tabs[state.tabs.length-1].center,
      state.lensCenter + x - state.startX));
  }

  function onMove(event: PointerEvent) {
    const state = pointer;
    if (!state || state.id !== event.pointerId || state.phase === 'ignore') return;
    if (state.phase === 'pending') {
      const dx = Math.abs(event.clientX - state.startX);
      const dy = Math.abs(event.clientY - state.startY);
      if (Math.max(dx,dy) < intentDistance) return;
      if (!state.canDrag || dx < dy * 1.25) { state.phase = 'ignore'; return; }
      state.phase = 'drag';
      dock.setPointerCapture(event.pointerId);
      dock.setAttribute(dragAttribute, '');
    }
    dock.style.setProperty(dragPosition, `${shiftedCenter(state,event.clientX) - state.baseCenter}px`);
  }

  function finish(id: number, commit: boolean, event?: PointerEvent) {
    const state = pointer;
    if (!state || id !== state.id) return;
    pointer = null;
    if (state.phase === 'pending') return;
    suppressClick = true;
    if (state.phase !== 'drag') return;
    if (commit && event) {
      const box = dock.getBoundingClientRect();
      if (event.clientY >= box.top - yTolerance && event.clientY <= box.bottom + yTolerance) {
        const center = shiftedCenter(state,event.clientX);
        const target = state.tabs.reduce((nearest, tab) =>
          Math.abs(tab.center-center) < Math.abs(nearest.center-center) ? tab : nearest).button;
        if (target !== state.selected && dock.contains(target)) target.click();
      }
    }
    // Let the normal tab click commit the next selected class before the glass settles.
    settleFrame = requestAnimationFrame(resetGlass);
  }

  const onUp = (event: PointerEvent) => finish(event.pointerId, true, event);
  const onCancel = (event: PointerEvent) => finish(event.pointerId, false);
  // The initiating button loses implicit touch capture when the dock takes over.
  const onLostCapture = (event: PointerEvent) => {
    if (event.target === dock) onCancel(event);
  };
  function onClick(event: MouseEvent) {
    if (!suppressClick || !event.isTrusted ||
        (event.detail === 0 && !('pointerType' in event && event.pointerType))) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    suppressClick = false;
  }

  dock.addEventListener('pointerdown',onDown);
  dock.addEventListener('pointermove',onMove);
  window.addEventListener('pointerup',onUp);
  window.addEventListener('pointercancel',onCancel);
  dock.addEventListener('lostpointercapture',onLostCapture);
  dock.addEventListener('click',onClick,true);
  return () => {
    if (pointer && dock.hasPointerCapture(pointer.id)) dock.releasePointerCapture(pointer.id);
    pointer = null;
    resetGlass();
    dock.removeAttribute('data-connect-dock-drag');
    dock.removeEventListener('pointerdown',onDown);
    dock.removeEventListener('pointermove',onMove);
    window.removeEventListener('pointerup',onUp);
    window.removeEventListener('pointercancel',onCancel);
    dock.removeEventListener('lostpointercapture',onLostCapture);
    dock.removeEventListener('click',onClick,true);
  };
}
