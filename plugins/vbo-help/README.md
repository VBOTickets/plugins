# vbo-help

Search and read the [VBO Tickets help center](https://help.vbotickets.com)
from your AI agent: how-to guides for the VBO Tickets ticketing platform and
its Event Manager.

## What's inside

- **MCP server** `vbo-help` at `https://help.vbotickets.com/mcp`, with
  read-only tools:
  - `search_help_center`: keyword search, up to 10 articles
  - `get_help_center_article`: one article in full, as Markdown
  - `list_help_center_articles`: the table of contents
- **Skill** [`vbo-help-center`](skills/vbo-help-center/SKILL.md): tells the
  agent to answer VBO questions from the help center, read articles before
  giving steps, and link its sources.

## Sign-in

You need a VBO Tickets Event Manager account. The first call opens your
browser to sign in (Event Manager or an emailed link) and approve the agent.
Access lasts until you revoke it; calls are limited to 60 a minute.

The tools only read documentation. They can't see or change your events,
orders or settings.

## Install

See the [repository README](../../README.md#install).
