#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";

// node:sqlite still prints an ExperimentalWarning on Node 22/23; it is stable enough for this use.
const emitWarning = process.emitWarning.bind(process);
process.emitWarning = ((warning: string | Error, ...rest: unknown[]) => {
  if (String(warning).includes("SQLite is an experimental feature")) return;
  return (emitWarning as (...a: unknown[]) => void)(warning, ...rest);
}) as typeof process.emitWarning;

const VERSION = "0.1.0";

const HELP = `blinder ${VERSION} - let AI work on your data without seeing who it is about

Usage:
  blinder serve                 HTTP API + OpenAI-compatible proxy (PORT, default 8787)
  blinder mcp [--allow-reveal]  MCP server over stdio
  blinder anonymize [file]      Anonymise a file or stdin, print the result
  blinder deanonymize [file]    Put real values back (trusted side only)
  blinder check [file]          Exit 1 if the text contains known real values

Configuration is by environment variable; see the README. The main ones:
  BLINDER_DB           vault file (default ./blinder.db, ":memory:" for none)
  BLINDER_DETECTORS    regex,gliner,llm (default regex)
  BLINDER_LLM_MODEL    model for the llm detector, e.g. qwen2.5:7b on Ollama
  BLINDER_UPSTREAM_URL where the proxy forwards, e.g. https://api.openai.com/v1
`;

async function input(file: string | undefined): Promise<string> {
  if (file && file !== "-") return readFileSync(file, "utf8");
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(chunk as Buffer);
  return Buffer.concat(chunks).toString("utf8");
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      "allow-reveal": { type: "boolean" },
      help: { type: "boolean", short: "h" },
      version: { type: "boolean", short: "v" },
    },
  });
  const [command, file] = positionals;
  if (values.version) return console.log(VERSION);
  if (values.help || !command) return console.log(HELP);

  const { blinderFromEnv, serverConfigFromEnv } = await import("./config.js");
  const blinder = blinderFromEnv();

  switch (command) {
    case "serve": {
      const { createServer } = await import("./server.js");
      const config = serverConfigFromEnv();
      const server = createServer(blinder, config);
      server.listen(config.port, config.host, () => {
        console.log(`blinder listening on http://${config.host}:${config.port}`);
        console.log(`  detectors: ${blinder.detectors.map((d) => d.name).join(", ") || "none"}`);
        console.log(`  proxy: ${config.upstreamUrl ? `-> ${config.upstreamUrl}` : "off (set BLINDER_UPSTREAM_URL)"}`);
        console.log(`  reveal: ${config.revealKey ? "on (x-blinder-reveal-key)" : "off"}`);
        if (!config.apiKey && config.host !== "127.0.0.1" && config.host !== "localhost") {
          console.warn("  warning: listening beyond localhost without BLINDER_API_KEY");
        }
      });
      const stop = () => server.close(() => blinder.close().then(() => process.exit(0)));
      process.on("SIGINT", stop);
      process.on("SIGTERM", stop);
      return;
    }
    case "mcp": {
      const { runMcpStdio } = await import("./mcp.js");
      await runMcpStdio(blinder, { allowReveal: values["allow-reveal"], version: VERSION });
      return;
    }
    case "anonymize": {
      process.stdout.write((await blinder.anonymize(await input(file))).text);
      break;
    }
    case "deanonymize": {
      process.stdout.write(await blinder.deanonymize(await input(file)));
      break;
    }
    case "check": {
      const result = await blinder.check(await input(file));
      if (result.clean) console.log("clean");
      else {
        console.log(`contains real values for ${result.leaks.join(", ")}`);
        process.exitCode = 1;
      }
      break;
    }
    default:
      console.error(`unknown command "${command}"\n`);
      console.log(HELP);
      process.exitCode = 2;
  }
  await blinder.close();
}

main().catch((err: unknown) => {
  console.error(`blinder: ${err instanceof Error ? err.message : String(err)}`);
  process.exit(1);
});
