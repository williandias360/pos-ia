import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

export default defineConfig({
  base: "/opspilot/",
  plugins: [vue()],
  test: {
    environment: "happy-dom",
    include: ["src/tests/**/*.test.ts"],
    restoreMocks: true,
  },
});
