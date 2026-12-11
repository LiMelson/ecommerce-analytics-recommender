<script setup>
import { onBeforeUnmount, onMounted, ref } from 'vue';

defineOptions({ inheritAttrs: false });
const props = defineProps({
  caption: { type: String, required: true },
  tableClass: String,
  bounded: Boolean,
  wide: Boolean,
  stickyActions: Boolean,
  stickyFirst: Boolean,
});
const viewport = ref(null);
const table = ref(null);
const overflow = ref(false);
let observer;

function measure() {
  const element = viewport.value;
  if (element) overflow.value = element.scrollWidth > element.clientWidth + 1;
}

onMounted(() => {
  measure();
  if (typeof ResizeObserver === 'undefined') return;
  observer = new ResizeObserver(measure);
  observer.observe(viewport.value);
  observer.observe(table.value);
});
onBeforeUnmount(() => observer?.disconnect());
</script>

<template>
  <p v-if="overflow" class="table-scroll-hint">左右滑动查看更多列</p>
  <div
    v-bind="$attrs" ref="viewport"
    class="table-scroll"
    :class="{ 'wide-table': wide, 'bounded-table': bounded, 'sticky-actions': stickyActions, 'sticky-first': stickyFirst }"
    :tabindex="overflow || bounded ? 0 : undefined"
    :role="overflow || bounded ? 'region' : undefined"
    :aria-label="overflow || bounded ? props.caption + '表格' : undefined"
  >
    <table ref="table" :class="tableClass">
      <caption class="sr-only">{{ caption }}</caption>
      <slot />
    </table>
  </div>
</template>
