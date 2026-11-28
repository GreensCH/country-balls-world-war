import { build } from "esbuild";

await build({
  entryPoints: ["src/ts/main.ts"],
  bundle: true,
  format: "esm",
  target: "es2022",
  outfile: "src/dist/main.js",
  sourcemap: true,
  logLevel: "info",
});
