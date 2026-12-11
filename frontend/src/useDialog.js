import { nextTick, onBeforeUnmount, onMounted, ref } from 'vue';
import { trapTab } from './focus.js';

export function useDialog({ busy, dismissToast }) {
  const dialog = ref(null);
  const modalElement = ref(null);
  const dialogError = ref('');
  const confirming = ref(false);
  let previousFocus;

  function openDialog(value) {
    previousFocus = document.activeElement;
    dialogError.value = '';
    dialog.value = value;
    nextTick(() => modalElement.value?.querySelector('#modal-title')?.focus());
  }
  function closeDialog() {
    if (!dialog.value) return;
    const focus = previousFocus;
    previousFocus = null;
    dialog.value = null;
    nextTick(() => {
      if (dialog.value) return;
      const target = focus?.isConnected ? focus : document.querySelector('#main-content h1');
      target?.focus({ preventScroll: true });
    });
  }
  function dismissDialog() {
    if (!busy.value && !confirming.value) closeDialog();
  }
  function askConfirmation(options, action) {
    openDialog({ kind: 'confirm', ...options, action });
  }
  async function confirmDialog() {
    const opened = dialog.value;
    if (opened?.kind !== 'confirm' || confirming.value) return;
    confirming.value = true;
    dialogError.value = '';
    try {
      await opened.action();
      if (dialog.value === opened) closeDialog();
    } catch (error) {
      if (dialog.value === opened) dialogError.value = error.message;
    } finally {
      confirming.value = false;
    }
  }
  function handleKeys(event) {
    if (event.key === 'Escape') {
      if (event.defaultPrevented) return;
      if (dialog.value) dismissDialog();
      else dismissToast();
      return;
    }
    if (!dialog.value) return;
    trapTab(event, modalElement.value);
  }
  onMounted(() => document.addEventListener('keydown', handleKeys));
  onBeforeUnmount(() => document.removeEventListener('keydown', handleKeys));
  return { dialog, modalElement, dialogError, confirming, openDialog, closeDialog, dismissDialog, askConfirmation, confirmDialog };
}
