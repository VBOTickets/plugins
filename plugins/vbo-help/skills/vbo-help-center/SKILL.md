---
name: vbo-help-center
description: Answer questions about using VBO Tickets and its Event Manager (setting up events, performances, seating, ticket types, pricing, orders, refunds, exchanges, season tickets, reports, box office, integrations) from the official VBO Tickets help center. Use whenever someone asks how to do something in VBO Tickets, what a VBO setting or screen does, or why VBO behaves a certain way.
---

# VBO Tickets help center

The `vbo-help` MCP server reads the official help center at
https://help.vbotickets.com. Answer VBO Tickets questions from it, not from
memory: the product changes, and a confident wrong answer about refunds or
pricing costs a venue real money.

## Tools

| Tool | Use it to |
| --- | --- |
| `search_help_center` | Find articles by keyword (max 10 results, best first) |
| `get_help_center_article` | Read one article in full, by slug or help center URL |
| `list_help_center_articles` | See every article and section, to browse a topic |

## How to answer

1. **Search with plain keywords**, not the whole question: "refund order",
   not "how do I refund someone who bought the wrong tickets". If the first
   search misses, try VBO's own words (performance, event, ticket type,
   promo code, patron, box office) and synonyms (refund / return / cancel).
2. **Read before you answer.** Open the best one to three results with
   `get_help_center_article`. Snippets are not enough to give steps.
3. **Answer from the articles.** Give the steps in order, using the menu
   and button names exactly as the article spells them. Don't fill gaps with
   guesses about the UI; say what the article doesn't cover.
4. **Link the source.** End with the article title(s) linked to their help
   center URLs, so the user can check screenshots and details.
5. **When nothing fits**, say the help center doesn't cover it and suggest
   contacting VBO support from https://help.vbotickets.com (the chat
   button). Don't invent a workaround.

Use `list_help_center_articles` when the user wants an overview ("what can
I do with season tickets?") or when searches keep missing and the section
names may suggest the right term.

## Sign-in

Every call needs the user to be signed in with their VBO Tickets Event
Manager account; their client opens the sign-in page the first time. If a
tool reports that it is not authorized, ask the user to connect or
re-authenticate the `vbo-help` server (in Claude Code: `/mcp`), then retry.
If it reports too many requests, wait a minute before trying again.

## Scope

These tools only read documentation. They can't see or change the user's
events, orders or settings. If the user asks you to make a change, explain
the steps from the help center for them to follow.
