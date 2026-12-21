import { defineConfig } from "vitest/config";

/**
 * Isolated test config — unit tests exercise pure library logic
 * (coordinates, URL state, data parsing, sequence, user-data handling)
 * and do not need the React/Tailwind build plugins.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/lib/**/*.test.ts"],
  },
});
