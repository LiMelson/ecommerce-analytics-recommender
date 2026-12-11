<script setup>
defineProps({ message: String, error: String });
</script>

<template>
  <div class="modal-body">
    <p class="confirm-description">{{ message }}</p>
    <p v-if="error" class="error-message" role="alert">{{ error }}</p>
  </div>
</template>
