import { build } from "esbuild";
await build({
  entryPoints: ["src/background.js"],
  bundle: true,
  format: "esm",
  platform: "browser",
  target: "chrome116",
  outfile: "dist/background.js",
  minify: false,
});
console.log("built dist/background.js");
