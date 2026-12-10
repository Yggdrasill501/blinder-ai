# Setting up Blinder (for coding agents)

You are adding Blinder to a project so that an AI model never sees real personal data. Follow these steps; ask the user only where a step says so.

## 1. Choose the integration

- **The app already calls an OpenAI-compatible API** (OpenAI SDK, LangChain, Vercel AI SDK, LiteLLM, etc.): use the proxy. Change only the base URL. This is the default; prefer it.
- **An agent uses MCP tools** (Claude Code, Cursor, Claude Desktop): add the MCP server.
- **Fine-grained control in a Node/TypeScript codebase**: use the library.

## 2. Choose detectors

Ask the user which applies, if the codebase doesn't make it obvious:

- Only structured data (emails, phones, IBANs, cards): `BLINDER_DETECTORS=regex`. Nothing else to run.
- Names, places or addresses (almost always): add `gliner` and run `docker compose up gliner`, or add `llm` if they already run Ollama.

Never point a detector at a third-party hosted model: the detector sees raw data.

## 3. Proxy setup

```sh
docker compose up -d
# or, from a clone (npm install && npm run build):
BLINDER_UPSTREAM_URL=https://api.openai.com/v1 node dist/cli.js serve
```

Then in the app, set the client's base URL to `http://localhost:8787/v1` and keep its API key; Blinder passes `Authorization` through to the upstream. If `BLINDER_API_KEY` is set, also send it as the `x-blinder-key` header.

Python: `OpenAI(base_url="http://localhost:8787/v1", default_headers={"x-blinder-key": ...})`.
TypeScript: `new OpenAI({ baseURL: "http://localhost:8787/v1", defaultHeaders: { "x-blinder-key": ... } })`.

## 4. MCP setup

```json
{ "mcpServers": { "blinder": { "command": "node", "args": ["/absolute/path/to/blinder/dist/cli.js", "mcp"], "env": { "BLINDER_DB": "/absolute/path/blinder.db" } } } }
```

Do not add `--allow-reveal` unless the user explicitly asks and understands the agent will then be able to see real values.

## 5. Verify

Send one request that contains a fake email and name through the integration, then confirm with `node dist/cli.js check` (or `POST /v1/check`) that the upstream logs or responses contain only tokens. Tell the user which personal-data types are and aren't covered by the detectors they chose.

## Rules

- The vault file (`BLINDER_DB`) holds every real value. Keep it out of git (`*.db` is in `.gitignore`), out of shared volumes and backups the user hasn't approved.
- `BLINDER_REVEAL_KEY` and `/v1/deanonymize` are for the trusted side only. Never give them to an agent or a third party.
