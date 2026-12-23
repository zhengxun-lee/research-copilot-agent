import { build } from "esbuild";
import { cp, rm } from "node:fs/promises";
const outdir = "web/vendor/projects";
await rm(outdir, { recursive: true, force: true });
await build({
  entryPoints: ["frontend/projects/index.tsx"],
  bundle: true,
  format: "esm",
  splitting: true,
  minify: true,
  target: "es2022",
  outdir,
  legalComments: "external",
  define: { "process.env.NODE_ENV": '"production"' },
});
for (const file of [
  "build/pdf.worker.min.mjs",
  "cmaps",
  "standard_fonts",
  "wasm",
  "LICENSE",
]) {
  await cp(
    "node_modules/pdfjs-dist/" + file,
    outdir + "/" + file.replace("build/", ""),
    {
      recursive: true,
    },
  );
}

for (const pkg of [
  "react",
  "react-dom",
  "scheduler",
  "react-pdf",
  "lucide-react",
  "markdown-it",
]) {
  await cp("node_modules/" + pkg + "/LICENSE", outdir + "/" + pkg + "-LICENSE");
}
