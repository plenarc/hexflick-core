import { defineConfig } from "vitest/config";

// Separate from vite.config.ts (whose root is demo/) so tests run
// against src/ without pulling in the demo's DOM-oriented build setup.
export default defineConfig({
    test: {
        include: ["test/**/*.test.ts"],
        environment: "node",
        // Let test/layout-fit.test.ts read the demo's key sizes via `?raw`
        // (Vitest otherwise hands CSS imports over as empty strings).
        css: { include: [/demo\/style\.css/] },
    },
});
