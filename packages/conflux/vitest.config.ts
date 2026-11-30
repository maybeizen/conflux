import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    coverage: {
      provider: "v8",
      include: ["src/**/*.ts"],
      exclude: [
        "src/commands/types.ts",
        "src/config/types.ts",
        "src/events/fluxer-events.ts",
        "src/events/types.ts",
        "src/cli/start.ts",
        "src/entries/cli.ts",
        "src/entries/start.ts",
        "src/entries/dev-runner.ts",
      ],
      reporter: ["text", "json-summary"],
      thresholds: {
        statements: 95,
        branches: 90,
        functions: 95,
        lines: 95,
      },
    },
  },
});
