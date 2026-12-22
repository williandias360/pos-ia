import { flushPromises, mount, type VueWrapper } from "@vue/test-utils";
import { nextTick } from "vue";
import { vi } from "vitest";
import App from "../../App.vue";
import type { FetchResponseLike } from "../../lib/api-client.js";
import { createFetchStub, type FetchStub } from "./fakes.js";

export interface MountedApp {
  wrapper: VueWrapper;
  stub: FetchStub;
}

export async function mountApp(
  handler: (
    url: string,
    init?: RequestInit,
  ) => FetchResponseLike | Promise<FetchResponseLike>,
  options: { preserveStorage?: boolean } = {},
): Promise<MountedApp> {
  if (!options.preserveStorage) {
    localStorage.clear();
  }

  const stub = createFetchStub(handler);
  vi.stubGlobal("fetch", stub.fetch);
  const wrapper = mount(App, { attachTo: document.body });
  await flushPromises();
  return { wrapper, stub };
}

export async function sendMessage(
  wrapper: VueWrapper,
  text: string,
): Promise<void> {
  await wrapper.get("#chat-message").setValue(text);
  await wrapper.get("form.composer").trigger("submit");
  await nextTick();
}

export async function flushUi(): Promise<void> {
  await flushPromises();
  await nextTick();
}

export function findButton(wrapper: VueWrapper, text: string) {
  const button = wrapper
    .findAll("button")
    .find((candidate) => candidate.text().trim() === text);

  if (!button) {
    throw new Error(`Botão "${text}" não encontrado.`);
  }

  return button;
}

export function requestBody(init: RequestInit | undefined): unknown {
  return JSON.parse(String(init?.body ?? "null"));
}
