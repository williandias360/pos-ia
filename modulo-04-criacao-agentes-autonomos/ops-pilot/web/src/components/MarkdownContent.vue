<script setup lang="ts">
import { computed } from "vue";
import { renderMarkdown } from "../lib/markdown.js";

const props = defineProps<{
  content: string;
}>();

const renderedHtml = computed(() => renderMarkdown(props.content));
</script>

<template>
  <div
    v-if="renderedHtml !== ''"
    class="markdown-content"
    v-html="renderedHtml"
  />
</template>

<style scoped>
.markdown-content {
  display: flex;
  flex-direction: column;
  gap: var(--space-3);
  min-width: 0;
  max-width: 100%;
  overflow-wrap: anywhere;
}

.markdown-content :deep(h3),
.markdown-content :deep(h4),
.markdown-content :deep(h5),
.markdown-content :deep(h6),
.markdown-content :deep(p),
.markdown-content :deep(ul),
.markdown-content :deep(ol),
.markdown-content :deep(blockquote),
.markdown-content :deep(pre),
.markdown-content :deep(hr) {
  margin: 0;
}

.markdown-content :deep(h3) {
  font-size: var(--font-size-lg);
  font-weight: 700;
  line-height: var(--line-height-tight);
}

.markdown-content :deep(h4) {
  font-size: var(--font-size-base);
  font-weight: 700;
  line-height: var(--line-height-tight);
}

.markdown-content :deep(h5),
.markdown-content :deep(h6) {
  font-size: var(--font-size-sm);
  font-weight: 700;
  line-height: var(--line-height-tight);
}

.markdown-content :deep(strong) {
  font-weight: 700;
}

.markdown-content :deep(em) {
  font-style: italic;
}

.markdown-content :deep(ul),
.markdown-content :deep(ol) {
  display: flex;
  flex-direction: column;
  gap: var(--space-1);
  padding-inline-start: var(--space-5);
}

.markdown-content :deep(li > ul),
.markdown-content :deep(li > ol) {
  margin-top: var(--space-1);
}

.markdown-content :deep(li > p) {
  margin: 0;
}

.markdown-content :deep(a) {
  color: var(--color-accent);
  text-decoration: underline;
  border-radius: var(--radius-sm);
}

.markdown-content :deep(a:hover) {
  color: var(--color-accent-hover);
}

.markdown-content :deep(code) {
  padding: 0 var(--space-1);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  background: var(--color-surface-muted);
  font-family: var(--font-family-mono);
  font-size: var(--font-size-sm);
}

.markdown-content :deep(pre) {
  min-width: 0;
  max-width: 100%;
  padding: var(--space-3);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-md);
  background: var(--color-surface-muted);
  overflow-x: auto;
}

.markdown-content :deep(pre code) {
  padding: 0;
  border: 0;
  border-radius: 0;
  background: transparent;
  font-size: var(--font-size-sm);
  white-space: pre;
}

.markdown-content :deep(blockquote) {
  padding: var(--space-1) 0 var(--space-1) var(--space-3);
  border-left: var(--space-1) solid var(--color-border-strong);
  color: var(--color-text-muted);
}

.markdown-content :deep(blockquote > *) {
  margin: 0;
}

.markdown-content :deep(blockquote > * + *) {
  margin-top: var(--space-2);
}

.markdown-content :deep(hr) {
  width: 100%;
  border: 0;
  border-top: 1px solid var(--color-border);
}

.markdown-content :deep(.markdown-content__table-scroll) {
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
}

.markdown-content :deep(.markdown-content__table-scroll table) {
  width: 100%;
  border-collapse: collapse;
}

.markdown-content :deep(th),
.markdown-content :deep(td) {
  padding: var(--space-2) var(--space-3);
  border: 1px solid var(--color-border);
  text-align: left;
  vertical-align: top;
}

.markdown-content :deep(th) {
  background: var(--color-surface-muted);
  font-weight: 700;
}

.markdown-content :deep(.markdown-content__image-ref) {
  color: var(--color-text-muted);
  font-size: var(--font-size-sm);
}
</style>
