import { describe, expect, test } from "vitest";
import webPackage from "../../package.json";
import viteConfigSource from "../../vite.config.ts?raw";

describe("base publicada", () => {
  test("BASE_URL do app é /opspilot/", () => {
    expect(import.meta.env.BASE_URL).toBe("/opspilot/");
  });

  test("vite.config.ts preserva a base local /opspilot/", () => {
    expect(viteConfigSource).toMatch(/base:\s*["']\/opspilot\/["']/);
  });

  test("script build executa typecheck e build do Vite", () => {
    expect(webPackage.scripts.build).toBe("vue-tsc --noEmit && vite build");
  });
});
