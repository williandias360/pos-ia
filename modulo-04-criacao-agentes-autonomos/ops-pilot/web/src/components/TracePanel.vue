<script setup lang="ts">
import type { TraceEvent } from "../lib/trace.js";
import TraceEventItem from "./TraceEventItem.vue";

defineProps<{
  events: TraceEvent[];
  id?: string;
}>();
</script>

<template>
  <section :id="id" class="trace-panel" aria-label="Raciocínio do copiloto">
    <h3 class="trace-panel__title">Raciocínio</h3>

    <p v-if="events.length === 0" class="trace-panel__empty">
      Nenhum evento de raciocínio registrado para esta resposta.
    </p>

    <ol v-else class="trace-panel__list">
      <TraceEventItem
        v-for="(event, index) in events"
        :key="index"
        :event="event"
      />
    </ol>
  </section>
</template>

<style scoped>
.trace-panel {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  padding: var(--space-4);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-muted);
  max-height: 32rem;
  overflow-y: auto;
}

.trace-panel__title {
  font-size: var(--font-size-base);
  font-weight: 700;
}

.trace-panel__empty {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.trace-panel__list {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  margin: 0;
  padding: 0;
  list-style: none;
}
</style>
