<script setup lang="ts">
// A message-only confirmation modal — the themed replacement for the native
// `window.confirm` on destructive actions. Mirrors PromptDialog's chrome.
//
// Cancel takes initial focus on purpose: an absent-minded Enter then backs out
// of the action rather than carrying out the irreversible one.

import { onBeforeUnmount, onMounted, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useFocusTrap } from "../composables/useFocusTrap";
import { useEscapeKey } from "../composables/useEscapeKey";
import Icon from "./Icon.vue";

const props = withDefaults(
  defineProps<{
    title: string;
    message: string;
    confirmLabel: string;
    /** Style the confirm button as destructive. On by default — this dialog
     *  exists for destructive confirmations. */
    danger?: boolean;
  }>(),
  {
    danger: true,
  },
);

const emit = defineEmits<{
  (e: "confirm"): void;
  (e: "cancel"): void;
}>();

const { t } = useI18n();

const dialogRef = ref<HTMLElement>();
useFocusTrap(dialogRef);

// Cancel button gets initial focus.
const cancelRef = ref<HTMLButtonElement>();
let trigger: HTMLElement | null = null;

// Escape must close regardless of which control holds focus.
useEscapeKey(() => emit("cancel"));

onMounted(() => {
  trigger = document.activeElement as HTMLElement | null;
  cancelRef.value?.focus();
});

onBeforeUnmount(() => {
  trigger?.focus?.();
});

const confirm = () => {
  emit("confirm");
};
</script>

<template>
  <Teleport to="body">
    <div class="modal-backdrop confirm-dialog" @click="emit('cancel')">
      <div
        class="modal"
        ref="dialogRef"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="confirm-dialog-title"
        aria-describedby="confirm-dialog-message"
        @click.stop
      >
        <div class="confirm-dialog-head">
          <span class="confirm-dialog-ico" :class="{ danger }" aria-hidden="true">
            <Icon :name="danger ? 'alert' : 'sparkle'" :size="15" />
          </span>
          <h2 id="confirm-dialog-title">{{ title }}</h2>
        </div>
        <p id="confirm-dialog-message" class="modal-hint">
          {{ message }}
        </p>
        <div class="modal-actions">
          <button type="button" class="s-btn" ref="cancelRef" aria-keyshortcuts="Escape" @click="emit('cancel')">
            {{ t("common.cancel") }}
            <kbd class="modal-kbd">Esc</kbd>
          </button>
          <button
            type="button"
            class="s-btn primary"
            :class="{ danger }"
            @click="confirm"
          >
            {{ confirmLabel }}
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
