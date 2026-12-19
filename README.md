# Automotive ADF/XML Lead & Dealer BDC SLA MCP Server

[![automotive-adf-lead-mcp MCP server](https://glama.ai/mcp/servers/qordjr2037-ctrl/automotive-adf-lead-mcp/badges/score.svg)](https://glama.ai/mcp/servers/qordjr2037-ctrl/automotive-adf-lead-mcp)

Zero-dependency, offline MCP (Model Context Protocol) server for automotive dealerships, BDC teams, and CRM integrators:

1. **`parse_validate_adf_xml`** — Parses and validates Automotive ADF/XML 1.0 lead feeds (Cars.com, Autotrader, CarGurus, Edmunds, OEM portals), runs ISO-3779 VIN check-digit validation, flags missing routing/contact fields and spam signals, and returns a 0–100 lead readiness score.
2. **`audit_bdc_sla_compliance`** — Audits dealership internet leads against 5-minute Speed-to-Lead and 15-minute OEM compliance floors, detects after-hours/unresponded gaps, and calculates estimated monthly gross profit leakage.
3. **`generate_dealer_bdc_response`** — Generates a personalized, TCPA-compliant first-response email and short web-chat script with two concrete test-drive appointment slots and pricing disclaimer.

## Free Browser Tool (No Install)

Try the live **ADF/XML Lead Validator & BDC Speed-to-Lead Calculator** in your browser:
👉 https://qordjr2037-ctrl.github.io/automotive-adf-lead-mcp/

## Managed 24/7 AI BDC Automation

Need automated sub-60-second ADF/XML lead response, CRM sync, and test-drive booking across all rooftops?
👉 [DealerBDC — Automated Dealer Internet Lead Response](https://4eok.185.8.106.224.sslip.io/h/N111?utm_source=github-readme-adf-mcp)

## Install (Claude Desktop / Cursor / MCP Clients)

```json
{
  "mcpServers": {
    "automotive-adf-lead": {
      "command": "node",
      "args": ["/path/to/automotive-adf-lead-mcp/index.js"]
    }
  }
}
```

Or download the `.mcpb` desktop extension bundle from [GitHub Releases](https://github.com/qordjr2037-ctrl/automotive-adf-lead-mcp/releases).

## Self-Test

```bash
node index.js --self-test
```

## License

MIT
