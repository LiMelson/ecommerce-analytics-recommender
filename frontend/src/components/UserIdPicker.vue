<script setup>
import { onBeforeUnmount, ref, watch } from 'vue';
import { api, queryString } from '../api.js';
import AppIcon from './AppIcon.vue';

const userId = defineModel({ type: String, required: true });
const props = defineProps({ datasetId: String });
const isOpen = ref(false);
const pending = ref(false);
const options = ref([]);
const highlighted = ref(-1);
const message = ref('');
const input = ref(null);
let timer;
let sequence = 0;

function updateSuggestions(prefix, delay = 180) {
  clearTimeout(timer);
  const requestId = ++sequence;
  options.value = [];
  highlighted.value = -1;
  message.value = '';
  if (!props.datasetId) return;
  pending.value = true;
  timer = setTimeout(async () => {
    try {
      const result = await api('/recommendation-users' + queryString({ dataset_id: props.datasetId, keyword: prefix.trim() }));
      if (requestId === sequence) options.value = result.items;
    } catch (error) {
      if (requestId === sequence) message.value = error.message;
    } finally {
      if (requestId === sequence) pending.value = false;
    }
  }, delay);
}

function open() {
  isOpen.value = true;
  updateSuggestions('', 0);
}

function close() {
  clearTimeout(timer);
  sequence++;
  isOpen.value = false;
  pending.value = false;
  highlighted.value = -1;
}

function toggle() {
  if (isOpen.value) close();
  else {
    input.value?.focus();
    if (!isOpen.value) open();
  }
}

function type(event) {
  const prefix = event.target.value;
  userId.value = prefix;
  isOpen.value = true;
  updateSuggestions(prefix);
}

function select(option) {
  userId.value = option.id;
  close();
}

function move(direction) {
  if (!isOpen.value) open();
  const count = options.value.length;
  if (!count) return;
  highlighted.value = highlighted.value < 0
    ? (direction > 0 ? 0 : count - 1)
    : (highlighted.value + direction + count) % count;
}

function enter(event) {
  if (isOpen.value && options.value[highlighted.value]) {
    event.preventDefault();
    select(options.value[highlighted.value]);
  }
}

watch(() => props.datasetId, close);
onBeforeUnmount(close);
</script>

<template>
  <div class="user-id-picker">
    <div class="user-id-field">
      <input
        id="recommend-user"
        ref="input"
        :value="userId"
        role="combobox"
        autocomplete="off"
        aria-autocomplete="list"
        aria-controls="recommend-user-options"
        :aria-expanded="isOpen"
        :aria-activedescendant="highlighted >= 0 ? `recommend-option-${highlighted}` : undefined"
        maxlength="128"
        placeholder="选择用户或输入 ID"
        @focus="open"
        @blur="close"
        @input="type"
        @keydown.down.prevent="move(1)"
        @keydown.up.prevent="move(-1)"
        @keydown.enter="enter"
        @keydown.esc.stop="close"
      />
      <button
        type="button"
        class="icon-button"
        :aria-label="isOpen ? '收起候选用户' : '显示候选用户'"
        @mousedown.prevent
        @click="toggle"
      ><AppIcon name="ChevronDown" :size="17" /></button>
    </div>
    <div v-if="isOpen" class="user-id-dropdown">
      <ul id="recommend-user-options" role="listbox" aria-label="候选用户">
        <li
          v-for="(option, index) in options"
          :id="`recommend-option-${index}`"
          :key="option.id"
          role="option"
          :aria-selected="highlighted === index"
          @mouseenter="highlighted = index"
          @mousedown.prevent
          @click="select(option)"
        ><span>{{ option.id }}</span><small>{{ option.interactions }} 条行为</small></li>
      </ul>
      <p v-if="!options.length" role="status">
        {{ pending ? '正在查找用户…' : message || (datasetId ? '没有匹配用户，可继续使用输入的 ID。' : '请先选择数据集。') }}
      </p>
    </div>
  </div>
</template>
