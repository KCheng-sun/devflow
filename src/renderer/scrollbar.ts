/** 滚动条仅滚动时可见：滚动中加 .scrolling，静置后移除（样式见 style.css） */
export function autoHideScrollbar(el: HTMLElement): void {
  let timer: number | undefined;
  el.addEventListener(
    'scroll',
    () => {
      el.classList.add('scrolling');
      clearTimeout(timer);
      timer = window.setTimeout(() => el.classList.remove('scrolling'), 800);
    },
    { passive: true },
  );
}
