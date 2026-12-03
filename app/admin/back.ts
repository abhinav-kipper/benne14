// Android's Back button (or back swipe) in the owner app. Without this, Back leaves the app even
// with a sheet open. Anything that opens on top of a page (a sheet, System, the menu's history)
// registers here while it is open: Back then closes the top one, and only leaves from a main tab.
// One browser-history entry stands for each thing that is open.
const open: (() => void)[] = [];
let ours = 0; // moves back we made ourselves (something closed by its own button): not the owner's Back
let listening = false;
// History steps whose owners have just closed. If the next thing opens straight away (one sheet
// handing over to another, a page to its parent) it takes a step over; what is left we step back
// over in one move. A step is only ever added when something opens on the owner's tap: Chrome
// skips steps a page adds by itself, and stepping back and adding one in the same moment is not
// something browsers agree on.
let spare = 0;
let timer: ReturnType<typeof setTimeout> | null = null;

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
  if (spare > 0) spare--;
  else history.pushState({ b14: open.length }, '');
  return () => {
    const i = open.lastIndexOf(close);
    if (i < 0) return; // Back closed it: its history entry is already gone
    open.splice(i, 1);
    spare++;
    timer ??= setTimeout(() => {
      timer = null;
      if (spare === 0) return;
      const n = spare;
      spare = 0;
      ours++; // one move, however many steps: the browser reports it once
      history.go(-n);
    }, 0);
  };
}
