import { defineConfig } from "vite";

// Demo (hexflick-web) is built from demo/ so the GitHub Pages output
// stays isolated from the core library source.
// The build is served from https://plenarc.github.io/hexflick-core/, so the
// base path is applied to build and preview; dev keeps serving from "/".
export default defineConfig(({ command, isPreview }) => ({
    root: "demo",
    base: command === "build" || isPreview ? "/hexflick-core/" : "/",
    build: {
        outDir: "../dist",
        emptyOutDir: true,
    },
}));
