<script setup lang="ts">
import { nextTick, ref, watch } from "vue";

const props = defineProps<{
  open: boolean;
  apiUrl: string;
  defaultApiUrl: string;
  validationError: string | null;
}>();

const emit = defineEmits<{
  close: [];
  save: [rawUrl: string];
  restoreDefault: [];
  clearError: [];
}>();

const draft = ref(props.apiUrl);
const dialog = ref<HTMLElement | null>(null);
const input = ref<HTMLInputElement | null>(null);
let previouslyFocused: HTMLElement | null = null;

watch(
  () => props.open,
  async (open) => {
    if (open) {
      previouslyFocused =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      draft.value = props.apiUrl;
      await nextTick();
      input.value?.focus();
      return;
    }

    const target = previouslyFocused;
    previouslyFocused = null;
    await nextTick();
    target?.focus();
  },
);

watch(
  () => props.apiUrl,
  (value) => {
    if (props.open) {
      draft.value = value;
    }
  },
);

function submit(): void {
  emit("save", draft.value);
}

function onKeydown(event: KeyboardEvent): void {
  if (event.key === "Escape") {
    event.preventDefault();
    emit("close");
    return;
  }

  if (event.key !== "Tab") {
    return;
  }

  const root = dialog.value;

  if (root === null) {
    return;
  }

  const focusable = Array.from(
    root.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), [href], [tabindex]:not([tabindex="-1"])',
    ),
  );

  if (focusable.length === 0) {
    return;
  }

  const first = focusable[0];
  const last = focusable[focusable.length - 1];

  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}
</script>

<template>
  <div v-if="open" class="settings-backdrop">
    <div
      ref="dialog"
      class="settings-dialog"
      role="dialog"
      aria-modal="true"
      aria-labelledby="settings-title"
      @keydown="onKeydown"
    >
      <div class="settings-dialog__header">
        <h2 id="settings-title" class="settings-dialog__title">
          Configurações da API
        </h2>
        <button
          type="button"
          class="button button--ghost"
          aria-label="Fechar configurações"
          @click="emit('close')"
        >
          Fechar
        </button>
      </div>

      <form class="settings-dialog__form" novalidate @submit.prevent="submit">
        <div class="field">
          <label class="field__label" for="api-url">URL da API</label>
          <input
            id="api-url"
            ref="input"
            v-model="draft"
            class="field__input"
            type="url"
            inputmode="url"
            autocomplete="off"
            spellcheck="false"
            placeholder="http://localhost:3000"
            :aria-invalid="validationError !== null"
            :aria-describedby="
              validationError !== null ? 'api-url-error' : 'api-url-default'
            "
            @input="emit('clearError')"
          />
          <p
            v-if="validationError !== null"
            id="api-url-error"
            class="field__error"
          >
            {{ validationError }}
          </p>
          <p v-else id="api-url-default" class="settings-dialog__hint">
            Padrão: {{ defaultApiUrl }}
          </p>
        </div>

        <div class="settings-dialog__actions">
          <button type="submit" class="button">Salvar</button>
          <button
            type="button"
            class="button button--secondary"
            @click="emit('restoreDefault')"
          >
            Restaurar padrão
          </button>
          <button
            type="button"
            class="button button--ghost"
            @click="emit('close')"
          >
            Cancelar
          </button>
        </div>
      </form>
    </div>
  </div>
</template>

<style scoped>
.settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 20;
  display: flex;
  align-items: center;
  justify-content: center;
  padding: var(--space-4);
  background: var(--color-overlay);
}

.settings-dialog {
  width: min(100%, 32rem);
  max-height: calc(100vh - var(--space-8));
  overflow-y: auto;
  padding: var(--space-5);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-lg);
  background: var(--color-surface-raised);
  box-shadow: var(--shadow-raised);
}

.settings-dialog__header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  margin-bottom: var(--space-4);
}

.settings-dialog__title {
  font-size: var(--font-size-lg);
  font-weight: 700;
}

.settings-dialog__form {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
}

.settings-dialog__hint {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
  overflow-wrap: anywhere;
}

.settings-dialog__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}
</style>
