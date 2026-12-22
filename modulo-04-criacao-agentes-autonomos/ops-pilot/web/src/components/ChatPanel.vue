<script setup lang="ts">
import type { ChatItem } from "../lib/chat-state.js";
import type { UiError } from "../lib/errors.js";
import ApprovalCard from "./ApprovalCard.vue";
import MessageItem from "./MessageItem.vue";

defineProps<{
  messages: ChatItem[];
  sending: boolean;
  error: UiError | null;
}>();

const emit = defineEmits<{
  retry: [];
  toggleTrace: [id: string];
  approve: [id: string];
  deny: [id: string];
  retryApproval: [id: string];
}>();
</script>

<template>
  <section class="chat-panel" aria-labelledby="chat-heading">
    <h2 id="chat-heading" class="sr-only">Conversa</h2>

    <div class="chat-panel__messages" :aria-busy="sending">
      <p v-if="messages.length === 0 && !sending" class="empty-state">
        Envie uma mensagem para conversar com o copiloto do plantão.
      </p>

      <ol v-else class="chat-panel__list">
        <li v-for="item in messages" :key="item.id" class="chat-panel__item">
          <MessageItem
            v-if="item.role !== 'approval'"
            :item="item"
            @toggle-trace="emit('toggleTrace', $event)"
          />
          <ApprovalCard
            v-else
            :card="item"
            @approve="emit('approve', item.id)"
            @deny="emit('deny', item.id)"
            @retry="emit('retryApproval', item.id)"
            @toggle-trace="emit('toggleTrace', $event)"
          />
        </li>
      </ol>

      <div v-if="sending" class="status-message" role="status">
        <span class="chat-panel__spinner" aria-hidden="true"></span>
        <span>O copiloto está pensando…</span>
      </div>

      <div v-if="error !== null" class="error-message" role="alert">
        <p>{{ error.message }}</p>
        <button type="button" class="button button--secondary" @click="emit('retry')">
          Tentar novamente
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.chat-panel {
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.chat-panel__messages {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.chat-panel__list {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  margin: 0;
  padding: 0;
  list-style: none;
}

.chat-panel__item {
  display: flex;
  flex-direction: column;
}

.chat-panel__spinner {
  width: var(--space-4);
  height: var(--space-4);
  border: 2px solid var(--color-border);
  border-top-color: var(--color-accent);
  border-radius: 50%;
  animation: spin 800ms linear infinite;
}

@keyframes spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
