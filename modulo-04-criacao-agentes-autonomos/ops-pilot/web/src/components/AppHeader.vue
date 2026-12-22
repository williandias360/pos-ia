<script setup lang="ts">
defineProps<{
  sending: boolean;
  settingsOpen: boolean;
}>();

const emit = defineEmits<{
  newConversation: [];
  openSettings: [];
}>();
</script>

<template>
  <header class="app-header">
    <div class="app-header__brand">
      <h1 class="app-header__title">OpsPilot — War room</h1>
      <p class="app-header__subtitle">Copiloto de plantão</p>
    </div>

    <div class="app-header__actions">
      <button
        type="button"
        class="button button--secondary"
        :disabled="sending"
        @click="emit('newConversation')"
      >
        Nova conversa
      </button>

      <button
        type="button"
        class="button button--ghost app-header__gear"
        aria-label="Configurar URL da API"
        aria-haspopup="dialog"
        :aria-expanded="settingsOpen"
        @click="emit('openSettings')"
      >
        <svg
          class="app-header__icon"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          aria-hidden="true"
        >
          <path
            d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7Z"
          />
          <path
            d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 .6 1.7 1.7 0 0 0-.4 1.1V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.55 1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-.6-1 1.7 1.7 0 0 0-1.1-.4H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.55-1.1 1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-.6 1.7 1.7 0 0 0 .4-1.1V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1.1 1.55 1.7 1.7 0 0 0 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06A1.7 1.7 0 0 0 19.4 9c.14.36.36.68.64.94.3.27.68.42 1.08.46H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5.6Z"
          />
        </svg>
      </button>
    </div>
  </header>
</template>

<style scoped>
.app-header {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--space-4);
  padding: var(--space-4) var(--space-5);
  border-bottom: 1px solid var(--color-border);
  background: var(--color-surface);
}

.app-header__brand {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
}

.app-header__title {
  font-size: var(--font-size-lg);
  font-weight: 700;
}

.app-header__subtitle {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.app-header__actions {
  display: flex;
  align-items: center;
  gap: var(--space-2);
}

.app-header__gear {
  padding: var(--space-2);
}

.app-header__icon {
  width: var(--space-5);
  height: var(--space-5);
}

@media (max-width: 480px) {
  .app-header {
    align-items: flex-start;
  }

  .app-header__actions {
    width: 100%;
    justify-content: space-between;
  }
}
</style>
