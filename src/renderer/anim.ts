/** 关闭弹窗：先播退场动画再移除 DOM（入场动画由 CSS 类自带） */
export function closeWithFade(overlay: HTMLElement): void {
  if (overlay.classList.contains('closing')) return;
  overlay.classList.add('closing');
  setTimeout(() => overlay.remove(), 120);
}
