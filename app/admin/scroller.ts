// The owner app scrolls inside its own frame (.adm-page in Admin.tsx), not the window: see the note on
// .adm-page in admin.css. Code that scrolls the page or reads how far it is scrolled asks for it here.
export const pageScroller = (): HTMLElement =>
  document.querySelector<HTMLElement>('.adm-page') ?? (document.scrollingElement as HTMLElement);
