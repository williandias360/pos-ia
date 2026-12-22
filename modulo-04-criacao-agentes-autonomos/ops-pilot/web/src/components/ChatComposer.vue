<script setup lang="ts">
import { ref } from "vue";

const props = defineProps<{
  sending: boolean;
}>();

const emit = defineEmits<{
  send: [text: string];
}>();

const draft = defineModel<string>({ required: true });
const fieldError = ref<string | null>(null);
const errorId = "chat-message-error";

function submit(): void {
  if (props.sending) {
    return;
  }

  const text = draft.value.trim();

  if (text === "") {
    fieldError.value = "Digite uma mensagem para enviar.";
    return;
  }

  fieldError.value = null;
  emit("send", text);
}

function onInput(): void {
  if (fieldError.value !== null) {
    fieldError.value = null;
  }
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
    event.preventDefault();
    submit();
  }
}
</script>

<template>
  <form class="composer" novalidate @submit.prevent="submit">
    <div class="field">
      <label class="field__label" for="chat-message">Mensagem</label>
      <textarea
        id="chat-message"
        v-model="draft"
        class="field__input composer__input"
        rows="3"
        :disabled="sending"
        :aria-invalid="fieldError !== null"
        :aria-describedby="fieldError === null ? undefined : errorId"
        @input="onInput"
        @keydown="onKeydown"
      />
      <p v-if="fieldError !== null" :id="errorId" class="field__error">
        {{ fieldError }}
      </p>
    </div>

    <div class="composer__actions">
      <span class="composer__hint">Ctrl+Enter para enviar</span>
      <button type="submit" class="button" :disabled="sending">
        {{ sending ? "Enviando…" : "Enviar" }}
      </button>
    </div>
  </form>
</template>

<style scoped>
.composer {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface);
}

.composer__input {
  min-height: calc(var(--touch-target) + var(--space-6));
  resize: vertical;
}

.composer__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-3);
}

.composer__hint {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}
</style>
