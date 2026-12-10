# VBO Tickets plugins

Official plugins that connect AI agents to [VBO Tickets](https://vbotickets.com).

| Plugin | What it does | Status |
| --- | --- | --- |
| [`vbo-help`](plugins/vbo-help) | Search and read the [VBO Tickets help center](https://help.vbotickets.com) | Beta |

Every plugin signs in with your VBO Tickets Event Manager account. Nothing is
stored in this repository but instructions and server addresses: the servers
themselves run at VBO.

## Install

### Claude Code

```bash
claude plugin marketplace add VBOTickets/plugins
claude plugin install vbo-help@vbo
```

The first time a tool runs, your browser opens to sign in. To sign in ahead of
time, run `/mcp` in a session and pick `vbo-help`.

### Codex

```bash
codex plugin marketplace add VBOTickets/plugins
```

Then install `vbo-help` from the VBO Tickets marketplace in `/plugins`.

### Claude (claude.ai) and ChatGPT

Add the help center as a custom connector with this URL:

```
https://help.vbotickets.com/mcp
```

- **Claude:** Settings → Connectors → Add custom connector.
- **ChatGPT:** at [chatgpt.com/plugins](https://chatgpt.com/plugins), click **+** → **Add custom MCP server**, paste the URL, choose **OAuth**, then **Create as a plugin**. A directory listing is on the way.

### Any other MCP client

Point it at `https://help.vbotickets.com/mcp` (Streamable HTTP, OAuth). Clients
that support MCP authorization register and open the sign-in page themselves.

## How this repository works

Each plugin in [`plugins/`](plugins) is written once as an
[Agent Plugins 1.0.0](https://agent-plugins.org) package:

```
plugins/<name>/
├── plugin.json        # identity: name, version, description…
├── mcp.json           # the MCP servers it connects to
└── skills/<skill>/SKILL.md
```

Everything client-specific is **generated** from those files by
[`scripts/plugins.mjs`](scripts/plugins.mjs), and committed so clients can
install straight from GitHub:

| Generated file | For |
| --- | --- |
| `plugins/<name>/.claude-plugin/plugin.json` | Claude Code |
| `plugins/<name>/.codex-plugin/plugin.json` | Codex |
| `plugins/<name>/.mcp.json` | Claude Code and Codex |
| `.claude-plugin/marketplace.json` | Claude Code catalog |
| `.agents/plugins/marketplace.json` | Codex catalog |

Don't edit generated files by hand. Change the source, then:

```bash
node scripts/plugins.mjs sync
```

CI runs `node scripts/plugins.mjs check`, which fails if a source is invalid
or a generated file is out of date. Node 22+, no dependencies.

### Adding a plugin

1. Create `plugins/<name>/` with `plugin.json` and `mcp.json` (copy
   `vbo-help`), plus a skill in `skills/` that tells the agent when and how
   to use the tools. Prefix names with `vbo-` (for example `vbo-events`) so
   they stay recognizable next to other vendors' plugins.
2. Run `node scripts/plugins.mjs sync` and commit everything.
3. Add it to the table above and to [CHANGELOG.md](CHANGELOG.md).

Keep one plugin per product area, so people can install read-only help
without also granting tools that change their events.

### Publishing to ChatGPT

ChatGPT takes the same Agent Plugins package as a ZIP. Its settings live under
`extensions["com.openai"]`:

- **`plugin.json`:**
  - `interface`: the directory listing (name, descriptions, links, icons in `assets/`)
  - `review.test_cases`: exactly 5 positive and 3 negative cases
  - `review.demo_recording_url`
  - `publication`
- **`mcp.json`:** each server's `auth`. VBO servers use OAuth with dynamic client registration.

`check` lists anything a submission still needs. When nothing is missing:

```bash
node scripts/plugins.mjs pack vbo-help
```

writes `dist/vbo-help-<version>-chatgpt.zip` (`plugin.json`, `mcp.json`,
`skills/`, `assets/` at the ZIP root). Then, at
[platform.openai.com/plugins](https://platform.openai.com/plugins):

1. **Upload new or existing plugin** under the verified VBO Tickets, Inc.
   developer identity, and fix anything validation reports.
2. **MCPs → Connect:** set `OPENAI_APPS_CHALLENGE` on the help center to the
   token shown, deploy, and connect again. Then **Scan Tools**.
3. **Review details:** add the reviewer's Event Manager test account. It must
   sign in with a username and password: no MFA and no email codes. Never put
   credentials in this repository.
4. **Submit for review.** After approval, press **Publish**.

Changes to the server's tools reach ChatGPT on OpenAI's daily scan (or
**Rescan**). Changes to the listing, skills or test cases need a new ZIP and
another review.

### Releasing

Bump `version` in the plugin's `plugin.json`, run `sync`, note it in the
changelog and merge. Clients pick up the new version from `main` when they
update the marketplace (`claude plugin marketplace update vbo`).

## Support

Questions about VBO Tickets: [help.vbotickets.com](https://help.vbotickets.com).
Problems with a plugin: open an issue in this repository.

## License

[MIT](LICENSE)
