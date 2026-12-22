<script setup lang="ts">
import AppHeader from "./components/AppHeader.vue";
import ChatComposer from "./components/ChatComposer.vue";
import ChatPanel from "./components/ChatPanel.vue";
import SettingsDialog from "./components/SettingsDialog.vue";
import { useApiSettings } from "./composables/useApiSettings.js";
import { useChat } from "./composables/useChat.js";
import { createApiClient } from "./lib/api-client.js";

const apiSettings = useApiSettings();
const client = createApiClient({
  getApiUrl: () => apiSettings.apiUrl.value,
});
const chat = useChat({ client });

const {
  draft,
  messages,
  sending,
  error: chatError,
  submit,
  retry,
  newConversation,
  toggleReasoning,
  decide,
  retryDecision,
} = chat;

const {
  apiUrl,
  defaultApiUrl,
  validationError: settingsValidationError,
  dialogOpen,
  persistenceWarning,
  openDialog,
  closeDialog,
  clearValidationError,
  saveApiUrl,
  restoreDefault,
} = apiSettings;
</script>

<template>
  <div class="app-shell">
    <AppHeader
      :sending="sending"
      :settings-open="dialogOpen"
      @new-conversation="newConversation"
      @open-settings="openDialog"
    />

    <main class="app-main">
      <p v-if="persistenceWarning !== null" class="app-main__warning" role="status">
        {{ persistenceWarning }}
      </p>

      <ChatPanel
        :messages="messages"
        :sending="sending"
        :error="chatError"
        @retry="retry"
        @toggle-trace="toggleReasoning"
        @approve="decide($event, 'approve')"
        @deny="decide($event, 'deny')"
        @retry-approval="retryDecision"
      />

      <ChatComposer v-model="draft" :sending="sending" @send="submit" />
    </main>

    <SettingsDialog
      :open="dialogOpen"
      :api-url="apiUrl"
      :default-api-url="defaultApiUrl"
      :validation-error="settingsValidationError"
      @close="closeDialog"
      @save="saveApiUrl"
      @restore-default="restoreDefault"
      @clear-error="clearValidationError"
    />
  </div>
</template>

<style scoped>
.app-shell {
  display: flex;
  flex-direction: column;
  min-height: 100vh;
  background: var(--color-bg);
}

.app-main {
  display: flex;
  flex-direction: column;
  gap: var(--space-4);
  width: min(100%, var(--content-width));
  margin: 0 auto;
  padding: var(--space-5) var(--space-4);
}

.app-main__warning {
  padding: var(--space-3);
  border: 1px solid var(--color-warning);
  border-radius: var(--radius-sm);
  background: var(--color-warning-surface);
  color: var(--color-warning);
  font-size: var(--font-size-sm);
}
</style>
