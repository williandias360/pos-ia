<script setup lang="ts">
import { computed } from "vue";
import type { ApprovalCardState } from "../lib/chat-state.js";
import TracePanel from "./TracePanel.vue";

const props = defineProps<{
  card: ApprovalCardState;
}>();

const emit = defineEmits<{
  approve: [];
  deny: [];
  retry: [];
  toggleTrace: [id: string];
}>();

const titleId = computed(() => `approval-title-${props.card.id}`);
const traceId = computed(() => `approval-trace-${props.card.id}`);
const busy = computed(() => props.card.state === "submitting");
const finalLabel = computed(() => {
  if (props.card.state === "approved") {
    return "Aprovado";
  }

  if (props.card.state === "denied") {
    return "Negado";
  }

  return null;
});
const hasTrace = computed(() => props.card.trace.length > 0);
</script>

<template>
  <article class="approval-card" :aria-labelledby="titleId">
    <h3 :id="titleId" class="approval-card__title">
      Ação aguardando aprovação
    </h3>

    <p class="approval-card__description">{{ card.description }}</p>

    <p v-if="card.state === 'pending'" class="approval-card__hint">
      Escolha uma decisão para continuar.
    </p>

    <div
      v-if="card.state === 'pending' || card.state === 'submitting'"
      class="approval-card__actions"
    >
      <button
        type="button"
        class="button"
        :disabled="busy"
        @click="emit('approve')"
      >
        Aprovar
      </button>
      <button
        type="button"
        class="button button--danger"
        :disabled="busy"
        @click="emit('deny')"
      >
        Negar
      </button>
    </div>

    <p v-if="card.state === 'submitting'" class="status-message" role="status">
      Enviando…
    </p>

    <p
      v-if="finalLabel !== null"
      class="approval-card__status"
      :class="{
        'approval-card__status--approved': card.state === 'approved',
        'approval-card__status--denied': card.state === 'denied',
      }"
      role="status"
    >
      {{ finalLabel }}
    </p>

    <div v-if="card.state === 'error'" class="error-message" role="alert">
      <p>{{ card.error ?? "Não foi possível registrar a decisão." }}</p>
      <button
        type="button"
        class="button button--secondary"
        @click="emit('retry')"
      >
        Tentar novamente
      </button>
    </div>

    <div v-if="hasTrace" class="approval-card__trace">
      <button
        type="button"
        class="button button--secondary"
        :aria-expanded="card.traceOpen"
        :aria-controls="traceId"
        @click="emit('toggleTrace', card.id)"
        @keydown.enter.prevent="emit('toggleTrace', card.id)"
        @keydown.space.prevent="emit('toggleTrace', card.id)"
      >
        {{ card.traceOpen ? "Ocultar raciocínio" : "Ver raciocínio" }}
      </button>

      <TracePanel
        v-if="card.traceOpen"
        :id="traceId"
        :events="card.trace"
      />
    </div>
  </article>
</template>

<style scoped>
.approval-card {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-warning);
  border-radius: var(--radius-md);
  background: var(--color-warning-surface);
}

.approval-card__title {
  font-size: var(--font-size-base);
  font-weight: 700;
}

.approval-card__description {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}

.approval-card__hint {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.approval-card__actions {
  display: flex;
  flex-wrap: wrap;
  gap: var(--space-2);
}

.approval-card__status {
  font-weight: 700;
}

.approval-card__status--approved {
  color: var(--color-success);
}

.approval-card__status--denied {
  color: var(--color-danger);
}

.approval-card__trace {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
}
</style>
