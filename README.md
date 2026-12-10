# Blinder

**Let AI agents work on your data without seeing who it is about.**

Blinder sits between your data and any model. Before a model sees text, Blinder swaps personal data for stable tokens. After the model answers, it puts the real values back for whoever is allowed to see them.

```
you      →  "Refund Jana Nováková, jana@firma.cz, IBAN CZ65 0800 0000 1920 0014 5399"
model    ←  "Refund [[PERSON_1]], [[EMAIL_1]], IBAN [[IBAN_1]]"
model    →  "Done. Refund sent to [[IBAN_1]], confirmation to [[EMAIL_1]]."
you      ←  "Done. Refund sent to CZ65 0800 0000 1920 0014 5399, confirmation to jana@firma.cz."
```

- **Works with any model.** OpenAI, Anthropic through an OpenAI-compatible gateway, Grok, Mistral, or a local model. Change one base URL.
- **Stable tokens.** The same person is always `[[PERSON_1]]`, across messages and restarts, so the model can still reason about who is who.
- **Catches spelling variants.** Case, diacritics (`Tomáš` = `TOMAS`), first names on their own (`Peter` of `Peter Theil`), and aliases you define (`NYC` = `New York`).
- **Leak check.** `check()` tells you if any known real value is in a text, naming the token, never the value.
- **Runs on a CPU.** Regex detection is built in. Names and places use a small GLiNER model or any local LLM. No GPU needed.
- **Self-hosted, Apache 2.0.**

Born at the Cursor hackathon in Prague (December 2026) as the privacy layer of a Santa's-workshop agent demo: what HTTPS did for the internet, for agents.

## Quick start

Blinder ships as one self-contained binary (built with [Bun](https://bun.sh)); nothing else to install.

| Install | Command |
| --- | --- |
| Homebrew | `brew install yggdrasill501/blinder/blinder` |
| Docker | `docker run -p 8787:8787 -v blinder:/data ghcr.io/yggdrasill501/blinder-ai` |
| Binary | Download from [Releases](https://github.com/Yggdrasill501/blinder-ai/releases) (macOS, Linux, Windows) |
| npm (library, MCP) | `npm install blinder-ai` · `npx blinder-ai mcp` |
| From source | `bun install && bun run compile` → `dist/bin/blinder` |

Homebrew, Docker, binaries and npm go live with the first tagged release; until then, build from source.

```sh
echo "Mail jana@firma.cz or call +420 603 123 456" | blinder anonymize
# Mail [[EMAIL_1]] or call [[PHONE_1]]

echo "Call [[PHONE_1]] tomorrow" | blinder deanonymize
# Call +420 603 123 456 tomorrow
```

The vault lives in `./blinder.db` (set `BLINDER_DB`).

> Out of the box only the regex detector runs: emails, phones, IBANs, card numbers and IP addresses. **Names, places and addresses need a model detector**, see [Detectors](#detectors).

## Use it as an OpenAI-compatible proxy

The easiest way in: your app keeps its SDK and its API key and only changes the base URL.

```sh
BLINDER_UPSTREAM_URL=https://api.openai.com/v1 blinder serve
```

```python
from openai import OpenAI
client = OpenAI(base_url="http://localhost:8787/v1")  # your usual API key is passed through
client.chat.completions.create(model="gpt-4o-mini", messages=[{"role": "user", "content": "Write to jana@firma.cz"}])
```

The upstream sees only tokens. Your app gets real values back, including inside tool-call arguments and in streamed responses (tokens split across chunks are handled). Blinder adds one short system note telling the model to keep placeholders as they are; turn it off with `BLINDER_SYSTEM_HINT=0`.

Any OpenAI-compatible upstream works: OpenAI, OpenRouter, Groq, Together, xAI, Mistral, LiteLLM, Ollama, vLLM.

## Use it from an agent (MCP)

```json
{
  "mcpServers": {
    "blinder": {
      "command": "blinder",
      "args": ["mcp"],
      "env": { "BLINDER_DB": "/absolute/path/to/blinder.db" }
    }
  }
}
```

Without Homebrew, use `npx blinder-ai mcp` or the full path to the binary. Tools: `anonymize` and `check`. There is deliberately no reveal tool, because an agent that can reveal can see everything. Add `--allow-reveal` only for an agent that is itself inside your trust boundary.

Setting it up with Claude Code, Cursor or another coding agent? Point it at [AGENTS.md](AGENTS.md).

## Use it as a library

```ts
import { Blinder, RegexDetector, LlmDetector, SqliteStore } from "blinder-ai";

const blinder = new Blinder({
  store: new SqliteStore("vault.db"),
  detectors: [
    new RegexDetector(),
    new LlmDetector({ baseURL: "http://localhost:11434/v1", model: "qwen2.5:7b" }),
  ],
  allowlist: ["Acme Corp"],
  aliases: { LOCATION: { NYC: "New York" } },
});

const { text } = await blinder.anonymize(input);     // send this to any model
const answer = await blinder.deanonymize(modelReply); // for the trusted side
await blinder.assertClean(outgoing);                  // throws if a real value slipped through
```

## Detectors

Detectors see raw text, so they always run on your side.

| Detector | What it finds | Needs |
| --- | --- | --- |
| `regex` (default) | Emails, phones, IBANs (checksummed), card numbers (Luhn), IPv4, your own patterns | Nothing |
| `gliner` | Names, places, addresses, IDs, dates of birth, any label you name | The sidecar in `detector-gliner/` (Python, runs on CPU) |
| `llm` | All of the above in messy or multilingual text | Any OpenAI-compatible local server (Ollama, vLLM, LM Studio) |

Combine them: `BLINDER_DETECTORS=regex,gliner,llm`. Which models work, and how well, is tracked in [docs/models.md](docs/models.md). Why things are built this way: [docs/decisions.md](docs/decisions.md).

Everything with GLiNER, on one machine:

```sh
docker compose up   # blinder on :8787, GLiNER sidecar baked in, vault in a volume
```

## HTTP API

| Endpoint | Body | Returns | Auth |
| --- | --- | --- | --- |
| `POST /v1/anonymize` | `{text, entities?}` | `{text, tokens, counts}` | `x-blinder-key` |
| `POST /v1/check` | `{text}` | `{clean, leaks}` | `x-blinder-key` |
| `POST /v1/deanonymize` | `{text}` | `{text}` | `x-blinder-reveal-key` |
| `POST /v1/reveal` | `{tokens}` | `{values}` | `x-blinder-reveal-key` |
| `POST /v1/chat/completions` | OpenAI request | OpenAI response | `x-blinder-key` |
| `GET /healthz` | | `{ok, detectors}` | none |

`x-blinder-key` is checked only when `BLINDER_API_KEY` is set. The reveal endpoints are **off** until you set `BLINDER_REVEAL_KEY`.

## Configuration

| Variable | Default | |
| --- | --- | --- |
| `BLINDER_DB` | `blinder.db` | Vault file. `:memory:` keeps nothing. |
| `BLINDER_DETECTORS` | `regex` | Comma list of `regex`, `gliner`, `llm`. |
| `BLINDER_GLINER_URL` | `http://localhost:8001` | GLiNER sidecar. |
| `BLINDER_LLM_BASE_URL` | `http://localhost:11434/v1` | OpenAI-compatible server for the `llm` detector. |
| `BLINDER_LLM_MODEL` | | Required with `llm`, e.g. `qwen2.5:7b`. |
| `BLINDER_ALLOWLIST` | | Comma list of values never tokenised. |
| `BLINDER_CONFIG` | | JSON file for allowlist, aliases, custom patterns. See [examples/blinder.config.json](examples/blinder.config.json). |
| `BLINDER_UPSTREAM_URL` | | Turns on the proxy, e.g. `https://api.openai.com/v1`. |
| `BLINDER_UPSTREAM_API_KEY` | | Use this key upstream instead of passing the caller's through. |
| `BLINDER_API_KEY` | | Required from callers when set. |
| `BLINDER_REVEAL_KEY` | | Turns on deanonymize and reveal. |
| `HOST`, `PORT` | `127.0.0.1`, `8787` | |

## What Blinder does not do

Please read this before trusting it with real data.

- **Detection is never perfect.** Whatever the detectors miss reaches the model in clear text. Regex alone does not find names at all. Test on your own data, and use `check()` on outputs.
- **Context can identify people.** "The only cardiologist in Nitra" stays readable after names are removed. Blinder pseudonymises; it does not make data anonymous in the GDPR sense.
- **Over-redaction is the chosen failure mode.** Once "Peter Theil" is in the vault, every later "Peter" becomes `[[PERSON_1]]`, even a different Peter. That costs some accuracy and protects the first Peter.
- **The vault is the crown jewels.** It holds every real value in plain text. Keep it on your side, back it up like a database of personal data, and don't commit it.
- **Images, audio and files are not covered yet**, only text.
- **Whoever runs Blinder is trusted.** Run it yourself and nobody else sees your data. If you use someone's hosted Blinder, they can.

## Roadmap

- Public benchmark: what each detector model catches and misses, per language
- Postgres and Redis vault stores
- MCP gateway mode: wrap another MCP server (Gmail, Drive, a database) so the agent only ever sees tokens
- Anthropic Messages API and OpenAI Responses API in the proxy
- One-click deploy into your own cloud account

## Development

```sh
bun install
bun test            # no network needed; `bun run test:node` runs the same suite on Node
bun run typecheck
bun run compile     # single binary in dist/bin/blinder
cd detector-gliner && pip install fastapi pydantic pytest httpx && python -m pytest
```

## License

Apache 2.0
