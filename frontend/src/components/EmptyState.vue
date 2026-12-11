<script setup>
import AppIcon from './AppIcon.vue';

defineProps({ icon: { type: String, default: 'Info' }, title: String, description: String });
</script>

<template>
  <div class="panel-empty-state">
    <span class="context-icon"><AppIcon :name="icon" :size="20" /></span>
    <div><strong>{{ title }}</strong><p v-if="description">{{ description }}</p></div>
    <slot />
  </div>
</template>
