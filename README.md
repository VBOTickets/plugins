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
- **ChatGPT:** Settings → Apps → Advanced → Developer mode, then create an app with the URL.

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

### Releasing

Bump `version` in the plugin's `plugin.json`, run `sync`, note it in the
changelog and merge. Clients pick up the new version from `main` when they
update the marketplace (`claude plugin marketplace update vbo`).

## Support

Questions about VBO Tickets: [help.vbotickets.com](https://help.vbotickets.com).
Problems with a plugin: open an issue in this repository.

## License

[MIT](LICENSE)
