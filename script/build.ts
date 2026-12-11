import { build as esbuild } from "esbuild";
import { build as viteBuild } from "vite";
import { rm, readFile } from "node:fs/promises";

// server deps to bundle to reduce openat(2) syscalls
// which helps cold start times
const allowlist = [
  "@google/generative-ai",
  "axios",
  "cors",
  "date-fns",
  "drizzle-orm",
  "drizzle-zod",
  "express",
  "express-rate-limit",
  "express-session",
  "jsonwebtoken",
  "memorystore",
  "multer",
  "nanoid",
  "nodemailer",
  "openai",
  "passport",
  "passport-local",
  "stripe",
  "uuid",
  "ws",
  "xlsx",
  "zod",
  "zod-validation-error",
];

async function buildAll() {
  await rm("dist", { recursive: true, force: true });

  console.log("building client...");
  await viteBuild();

  console.log("checking wording (Warren-free)...");
  await checkWording();

  console.log("building server...");
  const pkg = JSON.parse(await readFile("package.json", "utf-8"));
  const allDeps = [
    ...Object.keys(pkg.dependencies || {}),
    ...Object.keys(pkg.devDependencies || {}),
  ];
  const externals = allDeps.filter((dep) => !allowlist.includes(dep));

  await esbuild({
    entryPoints: ["server/index.ts"],
    platform: "node",
    bundle: true,
    format: "cjs",
    outfile: "dist/index.cjs",
    define: {
      "process.env.NODE_ENV": '"production"',
    },
    minify: true,
    external: externals,
    logLevel: "info",
  });
}

buildAll().catch((err) => {
  console.error(err);
  process.exit(1);
});

/** Warren-free wording check: fail the build if banned words reach the visitor-facing app. */
async function checkWording() {
  const { readdir } = await import("fs/promises");
  const path = await import("path");
  const test = /\b(warren|buffett|strong[\s\u00a0-]+buy|achat[\s\u00a0]+fort)\b/gi;
  const hits: string[] = [];
  const walk = async (dir: string) => {
    for (const e of await readdir(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) await walk(p);
      else if (/\.(js|html|css|json|webmanifest|txt)$/.test(e.name)) {
        const txt = await readFile(p, "utf-8");
        for (const m of txt.matchAll(test)) {
          const i = m.index ?? 0;
          hits.push(`${path.relative("dist/public", p)}: ...${txt.slice(Math.max(0, i - 40), i + 40)}...`);
        }
      }
    }
  };
  await walk("dist/public");
  if (hits.length) {
    console.error("Wording check FAILED. Banned words found in the visible app:\n" + hits.slice(0, 20).join("\n"));
    process.exit(1);
  }
  console.log("wording check passed: no Warren, Buffett or Strong Buy in the app");
}
