<script setup lang="ts">
import { computed, ref } from "vue";
import { useI18n } from "vue-i18n";
import { useDismiss } from "../../composables/useDismiss";
import { useEscapeKey } from "../../composables/useEscapeKey";

const props = defineProps<{
  visible: boolean;
  pos: { left: number; top: number };
  from: string;
  to: string;
}>();

const emit = defineEmits<{
  (e: "update:from", v: string): void;
  (e: "update:to", v: string): void;
  (e: "apply"): void;
  (e: "close"): void;
}>();

const { t } = useI18n();
const popoverRef = ref<HTMLDivElement>();

useDismiss(popoverRef, () => emit("close"), { enabled: () => props.visible });
useEscapeKey(() => emit("close"), () => props.visible);

const valid = computed(() => Boolean(props.from && props.to && props.from <= props.to));
</script>

<template>
  <Teleport to="body">
    <Transition name="hl-digest-custom">
      <div
        v-if="visible"
        ref="popoverRef"
        class="hl-digest-popover"
        :style="{ left: pos.left + 'px', top: pos.top + 'px' }"
      >
        <div class="hl-digest-popover-row">
          <span class="hl-digest-popover-label">{{ t("highlights.rangeFilter.customFrom") }}</span>
          <input
            type="date"
            :aria-label="t('highlights.rangeFilter.customFrom')"
            :value="from"
            @input="emit('update:from', ($event.target as HTMLInputElement).value)"
          />
        </div>
        <div class="hl-digest-popover-row">
          <span class="hl-digest-popover-label">{{ t("highlights.rangeFilter.customTo") }}</span>
          <input
            type="date"
            :aria-label="t('highlights.rangeFilter.customTo')"
            :value="to"
            @input="emit('update:to', ($event.target as HTMLInputElement).value)"
          />
        </div>
        <button
          type="button"
          class="s-btn primary hl-digest-popover-apply"
          :disabled="!valid"
          @click="emit('apply')"
        >
          {{ t("highlights.rangeFilter.apply") }}
        </button>
      </div>
    </Transition>
  </Teleport>
</template>
