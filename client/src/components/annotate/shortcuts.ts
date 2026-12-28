// Keyboard shortcuts stay out of the way while text is being typed and while a dialog or menu is open.
export function shortcutBlocked(target: EventTarget | null) {
  if (document.querySelector('dialog[open], :popover-open')) return true
  return target instanceof Element && !!target.closest(
    'textarea, select, [contenteditable], input:not([type=checkbox], [type=radio], [type=range], [type=button])')
}
