<script setup lang="ts">
import { computed } from "vue";
import { formatTraceEvent, type TraceEvent } from "../lib/trace.js";

const props = defineProps<{
  event: TraceEvent;
}>();

const view = computed(() => formatTraceEvent(props.event));
</script>

<template>
  <li class="trace-event">
    <div class="trace-event__header">
      <h4 class="trace-event__type">{{ view.typeLabel }}</h4>
      <span v-if="view.node !== ''" class="trace-event__node">
        nó: {{ view.node }}
      </span>
    </div>

    <dl class="trace-event__fields">
      <template v-for="field in view.fields" :key="field.label">
        <dt class="trace-event__label">{{ field.label }}</dt>
        <dd class="trace-event__value">{{ field.value }}</dd>
      </template>
    </dl>
  </li>
</template>

<style scoped>
.trace-event {
  display: flex;
  flex-direction: column;
  gap: var(--space-2);
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface);
}

.trace-event__header {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  justify-content: space-between;
  gap: var(--space-2);
}

.trace-event__type {
  font-size: var(--font-size-sm);
  font-weight: 700;
}

.trace-event__node {
  color: var(--color-text-muted);
  font-family: var(--font-family-mono);
  font-size: var(--font-size-sm);
}

.trace-event__fields {
  display: grid;
  grid-template-columns: minmax(0, auto) minmax(0, 1fr);
  gap: var(--space-1) var(--space-3);
}

.trace-event__label {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}

.trace-event__value {
  font-family: var(--font-family-mono);
  font-size: var(--font-size-sm);
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
</style>
