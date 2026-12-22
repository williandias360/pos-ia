<script setup lang="ts">
import { computed } from "vue";
import type {
  AssistantChatItem,
  UserChatItem,
} from "../lib/chat-state.js";
import MarkdownContent from "./MarkdownContent.vue";
import TracePanel from "./TracePanel.vue";

const props = defineProps<{
  item: UserChatItem | AssistantChatItem;
}>();

const emit = defineEmits<{
  toggleTrace: [id: string];
}>();

const user = computed(() =>
  props.item.role === "user" ? props.item : null,
);
const assistant = computed(() =>
  props.item.role === "assistant" ? props.item : null,
);
const traceId = computed(() =>
  assistant.value === null ? undefined : `trace-${assistant.value.id}`,
);
</script>

<template>
  <article
    v-if="user !== null"
    class="message message--user"
    aria-label="Mensagem do operador"
  >
    <p class="message__content">{{ user.content }}</p>
  </article>

  <article
    v-else-if="assistant !== null"
    class="message message--assistant"
    aria-label="Resposta do copiloto"
  >
    <MarkdownContent :content="assistant.content" />

    <div class="message__actions">
      <button
        type="button"
        class="button button--secondary"
        :aria-expanded="assistant.traceOpen"
        :aria-controls="traceId"
        @click="emit('toggleTrace', assistant.id)"
        @keydown.enter.prevent="emit('toggleTrace', assistant.id)"
        @keydown.space.prevent="emit('toggleTrace', assistant.id)"
      >
        {{ assistant.traceOpen ? "Ocultar raciocínio" : "Ver raciocínio" }}
      </button>
    </div>

    <TracePanel
      v-if="assistant.traceOpen"
      :id="traceId"
      :events="assistant.trace"
    />
  </article>
</template>

<style scoped>
.message {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
}

.message--user {
  align-self: flex-end;
  max-width: min(100%, 42rem);
  border-color: var(--color-border-strong);
  background: var(--color-surface-muted);
}

.message--assistant {
  align-self: flex-start;
  width: 100%;
  max-width: 48rem;
}

.message__content {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.message__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
