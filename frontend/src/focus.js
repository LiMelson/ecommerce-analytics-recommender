export function trapTab(event, container) {
  if (event.key !== 'Tab' || !container) return;

  const controls = [...container.querySelectorAll(
    'a[href], button, input, select, textarea, summary, [tabindex]',
  )].filter((element) => element.tabIndex >= 0 && !element.matches(':disabled') && element.getClientRects().length);
  const first = controls[0];
  const last = controls.at(-1);
  const active = document.activeElement;
  if (!controls.includes(active) || active === (event.shiftKey ? first : last)) {
    event.preventDefault();
    (event.shiftKey ? last : first)?.focus();
  }
}
