<script setup>
import AppIcon from './AppIcon.vue';

defineProps({ toast: Object });
defineEmits(['dismiss']);
</script>

<template>
  <Transition name="toast">
    <div v-if="toast" class="toast-message" :class="`toast-${toast.type}`" :role="toast.type === 'error' ? 'alert' : 'status'">
      <div class="toast-content">
        <AppIcon :name="toast.type === 'success' ? 'CircleCheck' : 'Info'" :size="18" />
        <span>{{ toast.message }}</span>
      </div>
      <button type="button" aria-label="关闭提示" @click="$emit('dismiss')"><AppIcon name="X" :size="14" /></button>
    </div>
  </Transition>
</template>
