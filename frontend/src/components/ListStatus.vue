<script setup>
import AppIcon from './AppIcon.vue';

defineProps({ loading: Boolean, error: String, empty: String });
defineEmits(['retry']);
</script>

<template>
  <div v-if="loading" class="list-status" role="status"><span class="list-loading-mark" aria-hidden="true"></span>正在加载…</div>
  <div v-else-if="error" class="list-status list-error" role="alert">
    <AppIcon name="Info" :size="16" />
    <span>{{ error }}</span>
    <button type="button" class="button small-button" @click="$emit('retry')">重试</button>
  </div>
  <div v-else-if="empty" class="list-status" role="status">{{ empty }}</div>
</template>
