// Android's Back button (or back swipe) in the owner app. Without this, Back leaves the app even
// with a sheet open. Anything that opens on top of a page (a sheet, System, the menu's history)
// registers here while it is open: Back then closes the top one, and only leaves from a main tab.
// One browser-history entry stands for each thing that is open.
const open: (() => void)[] = [];
let ours = 0; // steps back we took ourselves (something closed by its own button): not the owner's Back
let listening = false;
// A history step whose owner has just closed. If the next thing opens straight away (one sheet
// handing over to another, a page to its parent) it takes this step over; otherwise we step back.
// Stepping back and adding a step in the same moment is not something browsers agree on.
let spare: ReturnType<typeof setTimeout> | null = null;

function onPop() {
  if (ours > 0) {
    ours--;
    return;
  }
  open.pop()?.();
}

// Call when something opens; call what it returns when it closes, however it closed.
export function onBack(close: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  if (!listening) {
    window.addEventListener('popstate', onPop);
    listening = true;
  }
  open.push(close);
  if (spare) {
    clearTimeout(spare);
    spare = null;
  } else history.pushState({ b14: open.length }, '');
  return () => {
    const i = open.lastIndexOf(close);
    if (i < 0) return; // Back closed it: its history entry is already gone
    open.splice(i, 1);
    if (spare) {
      // two closed in the same moment: the earlier one's step goes now
      clearTimeout(spare);
      ours++;
      history.back();
    }
    spare = setTimeout(() => {
      spare = null;
      ours++;
      history.back();
    }, 0);
  };
}
