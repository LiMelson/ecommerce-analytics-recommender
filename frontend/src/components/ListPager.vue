<script setup>
import { computed, ref, watch } from 'vue';
import { DEFAULT_PAGE_SIZE, MAX_PAGE } from '../pagination.js';
import { number } from '../data/behavior.js';

const emit = defineEmits(['change', 'size']);
const props = defineProps({
  page: Number,
  total: Number,
  pageSize: { type: Number, default: DEFAULT_PAGE_SIZE },
  sizes: Array,
  loading: Boolean,
});
const pages = computed(() => Math.max(1, Math.ceil(props.total / props.pageSize)));
const limit = computed(() => Math.min(pages.value, MAX_PAGE));
const jump = ref(props.page);
watch(() => props.page, (value) => { jump.value = value; });

function go(value) {
  if (!props.loading && Number.isInteger(value) && value >= 1 && value <= limit.value && value !== props.page)
    emit('change', value);
}
</script>

<template>
  <nav class="pagination" aria-label="列表分页" :aria-busy="loading">
    <div class="pagination-summary">
      <span>共 {{ number(total) }} 条</span>
      <label v-if="sizes">每页
        <select aria-label="每页条数" :value="pageSize" :disabled="loading" @change="emit('size', Number($event.target.value))">
          <option v-for="size in sizes" :key="size" :value="size">{{ size }} 条</option>
        </select>
      </label>
      <span v-else>每页 {{ pageSize }} 条</span>
    </div>
    <div v-if="limit > 1 || page > 1" class="pagination-actions">
      <button type="button" class="button small-button" :disabled="loading || page <= 1" @click="go(1)">第一页</button>
      <button type="button" class="button small-button" :disabled="loading || page <= 1" @click="go(Math.min(page - 1, limit))">上一页</button>
      <span aria-live="polite">{{ page }} / {{ number(limit) }}</span>
      <button type="button" class="button small-button" :disabled="loading || page >= limit" @click="go(page + 1)">下一页</button>
      <button type="button" class="button small-button" :disabled="loading || page >= limit" @click="go(limit)">最后一页</button>
      <form class="pagination-jump" @submit.prevent="go(jump)">
        <input v-model.number="jump" type="number" inputmode="numeric" aria-label="跳转页码" min="1" :max="limit" required :disabled="loading" />
        <button type="submit" class="button small-button" :disabled="loading">跳转</button>
      </form>
    </div>
    <p v-if="pages > limit" class="pagination-cap">可查看前 {{ number(limit) }} 页。缩小筛选范围后可继续查看。</p>
  </nav>
</template>
