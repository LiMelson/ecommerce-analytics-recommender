<script setup>
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import AppIcon from './AppIcon.vue';
import { pageMap } from '../navigation.js';
import { useWorkspace } from '../workspaceContext.js';

const { current, tabs, navigate, closeTab, closeOtherTabs } = useWorkspace();
const tabsBar = ref(null);
const moreTabs = ref(false);
function measureOverflow() {
  const bar = tabsBar.value;
  if (bar) moreTabs.value = bar.scrollWidth - bar.clientWidth - bar.scrollLeft > 5;
}
function revealTab() {
  const bar = tabsBar.value;
  const selected = bar?.querySelector('.selected');
  if (!selected) return;
  const outer = bar.getBoundingClientRect();
  const inner = selected.getBoundingClientRect();
  if (inner.right > outer.right) bar.scrollLeft += inner.right - outer.right + 8;
  if (inner.left < outer.left) bar.scrollLeft -= outer.left - inner.left + 8;
  measureOverflow();
}

watch([current, tabs], revealTab, { flush: 'post', deep: true });
onMounted(() => {
  revealTab();
  window.addEventListener('resize', revealTab);
});
onBeforeUnmount(() => window.removeEventListener('resize', revealTab));
</script>

<template>
  <div class="tabs-layout">
  <nav ref="tabsBar" class="tabs-bar" :class="{ 'more-tabs': moreTabs }" aria-label="已打开页面" @scroll.passive="measureOverflow">
    <div
      v-for="id in tabs"
      :key="id"
      class="workspace-tab"
      :class="{ selected: current === id }"
    >
      <button
        :aria-current="current === id ? 'page' : undefined"
        @click="navigate(id)"
      >
        {{ pageMap[id].title }}</button
      ><button
        v-if="id !== 'home'"
        class="tab-close"
        :aria-label="`关闭${pageMap[id].title}页签`"
        @click="closeTab(id)"
      >
        <AppIcon name="X" :size="12" />
      </button>
    </div>
  </nav>
  <button v-if="tabs.length > (current === 'home' ? 1 : 2)" class="icon-button close-other-tabs" type="button" aria-label="关闭其他页签" title="关闭其他页签" @click="closeOtherTabs"><AppIcon name="Layers" :size="17" /></button>
  </div>
</template>
