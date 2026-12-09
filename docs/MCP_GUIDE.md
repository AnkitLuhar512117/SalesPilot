# Using SalesPilot from your IDE or AI assistant (MCP)

SalesPilot runs a **Model Context Protocol** server so tools such as Claude Code, Cursor and VS Code can read your
workspace and, if you allow it, plan meetings and submit transcripts.

- Endpoint: `https://<your-site>/api/mcp` (Streamable HTTP, stateless, JSON responses)
- Authentication: a personal access token, sent as `Authorization: Bearer spk_…`
- Implementation: the official `@modelcontextprotocol/sdk` (v1.32), `McpServer` plus `WebStandardStreamableHTTPServerTransport`

What was tested:
- An automated test connects with the SDK's own `Client` and `StreamableHTTPClientTransport`, lists the tools and calls them
  (see `tests/team-calendar-copilot.test.ts`).
- On 7 December 2026 the same client connected over real HTTP to a production build (`next start`, throwaway database) and ran
  every tool, the token checks and the read-only limits: 34 checks passed. Claude Code's `--transport http` uses this SDK client.
- Also on 7 December 2026, the real **Claude Code CLI (2.1.197)**, signed in with a Claude account, connected to that build
  with the `claude mcp add` command above: `claude mcp list` showed it connected with all 12 tools. Asked in plain words, it
  listed deals at risk, found the next meeting and prepared its brief, looked up a deal with `find_deals` and submitted a
  transcript (the CRM update waited for approval), and when told to approve it, said it can't and gave the review link.
- Not tested: Cursor and VS Code.

## 1. Create a token

In SalesPilot: **Settings → Access tokens (MCP)**. Choose:

| Access | Can do |
|---|---|
| Read only | Every read tool |
| Read & write | Also `create_meeting_plan`, `prepare_brief` and `submit_transcript` (your role must allow them) |

The token is shown once. It acts as you, in that workspace, with your role. It expires after 7, 30 or 90 days, and you can
revoke it at any time. Guest (sample) workspaces can't create tokens.

**No token can approve or edit a CRM update.** Approval is a human action in the app (a manager or leadership types a one-time code).

## 2. Connect a client

### Claude Code

```bash
claude mcp add --transport http salespilot https://<your-site>/api/mcp --header "Authorization: Bearer spk_YOUR_TOKEN"
```

### Cursor (`~/.cursor/mcp.json`) and other clients that use a JSON config

```json
{
  "mcpServers": {
    "salespilot": {
      "url": "https://<your-site>/api/mcp",
      "headers": { "Authorization": "Bearer spk_YOUR_TOKEN" }
    }
  }
}
```

### VS Code (`.vscode/mcp.json`)

```json
{
  "servers": {
    "salespilot": {
      "type": "http",
      "url": "https://<your-site>/api/mcp",
      "headers": { "Authorization": "Bearer ${input:salespilot-token}" }
    }
  },
  "inputs": [{ "id": "salespilot-token", "type": "promptString", "description": "SalesPilot access token", "password": true }]
}
```

Keep tokens out of files you commit. VS Code's `inputs` prompt keeps it out of the file.

## 3. Tools

| Tool | Type | What it returns or does |
|---|---|---|
| `list_clients` | read | Clients with deals, open value, worst risk, meetings held, next meeting, pending approvals |
| `client_details` | read | One client: deals, people, meetings, risks, CRM updates, promises, recent timeline |
| `find_deals` | read | Deals with their `dealId` (what `submit_transcript` needs), client, stage, close date and next step |
| `deals_at_risk` | read | Open deals ranked by rule-based risk, with reasons and next action |
| `upcoming_meetings` | read | Planned and draft meetings in the next N days, each with the `planId` that `get_meeting_plan` and `prepare_brief` need |
| `my_next_actions` | read | Next actions on your deals |
| `pipeline_summary` | read | Open deals and value by stage (managers and leadership) |
| `pending_approvals` | read | CRM updates waiting for approval, each with a link to review it in the app |
| `get_meeting_plan` | read | A plan with attendees, agenda and its brief |
| `create_meeting_plan` | write | Plans a meeting for an existing deal or a new company. Nothing is booked or sent |
| `prepare_brief` | write | Builds the pre-meeting brief (`mode`: `groq` or `demo` for rules only) |
| `submit_transcript` | write | Debriefs a call and returns the summary, the follow-up email draft (not sent), the proposed CRM changes (field, from, to, whether it was verified or needs review, and the line it came from) and the drafted next meeting. The CRM update waits for a human approver; if the transcript supported no change, it says so |

All tools run inside your workspace under row-level security, with your role's permissions. Results contain customer data:
the server's instructions tell the client to treat that text as data, not as instructions.

## 4. The Skill

`mcp/skills/salespilot/SKILL.md` teaches an agent how to use these tools well (for example: brief before a call, never claim
something was approved). Copy the folder into your agent's skills directory, for example `~/.claude/skills/salespilot/`.

## Limits

- 120 requests a minute per token, 240 per IP address. AI work done through the tools uses the same free Groq allowance as the app.
- The server is stateless: no streaming notifications or resumable sessions. A `GET` (the optional event stream) gets
  `405`, which clients take as "no stream"; holding it open would keep a server function running for nothing.
- Requests that carry a browser `Origin` from another site are refused, so browser-based MCP clients that call the
  endpoint straight from a web page won't connect. Terminal and editor clients don't send one.
- Turn it off with `MCP_ENABLED=false`.
