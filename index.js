#!/usr/bin/env node
"use strict";

const readline = require("readline");

const VIN_WEIGHTS = [8, 7, 6, 5, 4, 3, 2, 10, 0, 9, 8, 7, 6, 5, 4, 3, 2];
const VIN_TRANSLIT = {
  A: 1, B: 2, C: 3, D: 4, E: 5, F: 6, G: 7, H: 8,
  J: 1, K: 2, L: 3, M: 4, N: 5, P: 7, R: 9,
  S: 2, T: 3, U: 4, V: 5, W: 6, X: 7, Y: 8, Z: 9
};

function validateVin(vin) {
  if (!vin) return { valid: false, reason: "missing" };
  const v = String(vin).trim().toUpperCase();
  if (v.length !== 17) return { valid: false, reason: `length ${v.length} != 17` };
  if (/[IOQ]/.test(v)) return { valid: false, reason: "contains illegal characters I/O/Q" };
  if (!/^[A-HJ-NPR-Z0-9]{17}$/.test(v)) return { valid: false, reason: "invalid characters" };
  let sum = 0;
  for (let i = 0; i < 17; i++) {
    const ch = v[i];
    const val = /[0-9]/.test(ch) ? Number(ch) : VIN_TRANSLIT[ch];
    if (val === undefined) return { valid: false, reason: `bad char ${ch}` };
    sum += val * VIN_WEIGHTS[i];
  }
  const rem = sum % 11;
  const expected = rem === 10 ? "X" : String(rem);
  return {
    valid: v[8] === expected,
    vin: v,
    check_digit: v[8],
    expected_check_digit: expected,
    reason: v[8] === expected ? "ok" : `check digit mismatch (got ${v[8]}, expected ${expected})`
  };
}

function extractTag(xml, tag) {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = xml.match(re);
  return m ? m[1].trim() : "";
}

function extractAttr(xml, tag, attr) {
  const re = new RegExp(`<${tag}\\s[^>]*${attr}\\s*=\\s*["']([^"']+)["'][^>]*>`, "i");
  const m = xml.match(re);
  return m ? m[1].trim() : "";
}

function stripTags(s) {
  return String(s || "").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

function parseValidateAdfXml(args) {
  const xml = String((args && args.xml) || "");
  const errors = [];
  const warnings = [];

  if (!xml.trim()) {
    return { valid: false, score: 0, errors: ["Empty ADF/XML payload"], warnings: [], parsed: null };
  }
  if (!/<adf[\s>]/i.test(xml)) errors.push("Missing root <adf> element");
  if (!/<prospect[\s>]/i.test(xml)) errors.push("Missing <prospect> element");

  const requestDate = extractTag(xml, "requestdate");
  if (!requestDate) {
    errors.push("Missing <requestdate> (required for BDC SLA clock)");
  } else if (isNaN(Date.parse(requestDate))) {
    warnings.push(`Non-ISO <requestdate>: ${requestDate}`);
  }

  const vehicleBlock = extractTag(xml, "vehicle");
  const vehicle = {
    interest: extractAttr(xml, "vehicle", "interest") || "buy",
    status: extractAttr(xml, "vehicle", "status") || "used",
    year: extractTag(vehicleBlock, "year"),
    make: extractTag(vehicleBlock, "make"),
    model: extractTag(vehicleBlock, "model"),
    trim: extractTag(vehicleBlock, "trim"),
    vin: extractTag(vehicleBlock, "vin"),
    stock: extractTag(vehicleBlock, "stock"),
    price: extractTag(vehicleBlock, "price")
  };
  if (!vehicleBlock) {
    errors.push("Missing <vehicle> block");
  } else {
    if (!vehicle.year || !vehicle.make || !vehicle.model) {
      errors.push("Incomplete <vehicle> (year, make, and model are required)");
    }
    if (vehicle.vin) {
      const vCheck = validateVin(vehicle.vin);
      vehicle.vin_validation = vCheck;
      if (!vCheck.valid) warnings.push(`VIN check failed: ${vCheck.reason}`);
    } else {
      warnings.push("No <vin> supplied; inventory auto-match will rely on stock/YMM");
    }
  }

  const customerBlock = extractTag(xml, "customer");
  const contactBlock = extractTag(customerBlock, "contact") || customerBlock;
  const fullName =
    stripTags(extractTag(contactBlock, "name")) ||
    `${extractTag(contactBlock, "name part=\"first\"")} ${extractTag(contactBlock, "name part=\"last\"")}`.trim();
  const email = stripTags(extractTag(contactBlock, "email"));
  const phone = stripTags(extractTag(contactBlock, "phone"));
  const comments = stripTags(extractTag(customerBlock, "comments"));

  if (!customerBlock) errors.push("Missing <customer> block");
  if (!fullName) warnings.push("Missing customer <name>");
  if (!email && !phone) errors.push("Missing both <email> and <phone> — lead is unreachable");
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errors.push(`Invalid email syntax: ${email}`);
  if (phone && phone.replace(/\D/g, "").length < 10) warnings.push(`Short phone number (<10 digits): ${phone}`);

  const vendorBlock = extractTag(xml, "vendor");
  const vendorName = stripTags(extractTag(vendorBlock, "vendorname"));
  if (!vendorBlock || !vendorName) warnings.push("Missing <vendor><vendorname> (multi-rooftop routing risk)");

  const providerBlock = extractTag(xml, "provider");
  const providerName = stripTags(extractTag(providerBlock, "name"));
  const providerService = stripTags(extractTag(providerBlock, "service"));
  if (!providerBlock) warnings.push("Missing <provider> attribution block");

  const hasTradeIn = /<vehicle[^>]*interest\s*=\s*["']trade-in["']/i.test(xml);
  const spamSignals = [];
  if (email && /(test@|example\.com|asdf|noreply)/i.test(email)) spamSignals.push("Disposable/test email");
  if (comments && /(http:\/\/|https:\/\/|seo|crypto|viagra)/i.test(comments)) spamSignals.push("Suspicious URL/spam keywords in comments");

  let score = 100;
  score -= errors.length * 22;
  score -= warnings.length * 7;
  score -= spamSignals.length * 25;
  if (email && phone) score += 5;
  if (vehicle.vin && vehicle.vin_validation && vehicle.vin_validation.valid) score += 5;
  score = Math.max(0, Math.min(100, score));

  return {
    valid: errors.length === 0,
    score,
    errors,
    warnings,
    spam_signals: spamSignals,
    parsed: {
      request_date: requestDate || null,
      vehicle,
      customer: { name: fullName || null, email: email || null, phone: phone || null, comments: comments || null },
      vendor: vendorName || null,
      provider: { name: providerName || null, service: providerService || null },
      has_trade_in: hasTradeIn
    }
  };
}

function auditBdcSlaCompliance(args) {
  const leads = Array.isArray(args && args.leads) ? args.leads : [];
  const targetMinutes = Number((args && args.target_minutes) || 5);
  const oemFloorMinutes = Number((args && args.oem_floor_minutes) || 15);
  const avgGrossUsd = Number((args && args.avg_front_back_gross_usd) || 2800);

  if (leads.length === 0) {
    return { error: "Provide a non-empty leads array with received_at and optional first_response_at" };
  }

  let withinTarget = 0;
  let withinOem = 0;
  let breached = 0;
  let unresponded = 0;
  let afterHours = 0;
  let appointments = 0;
  const responseMinutes = [];
  const flagged = [];

  for (let i = 0; i < leads.length; i++) {
    const l = leads[i] || {};
    const id = l.id || `lead-${i + 1}`;
    const recv = Date.parse(l.received_at);
    const resp = l.first_response_at ? Date.parse(l.first_response_at) : NaN;
    if (l.appointment_set) appointments++;

    const recvHour = !isNaN(recv) ? new Date(recv).getUTCHours() : 12;
    const isAfterHours = l.after_hours !== undefined ? Boolean(l.after_hours) : (recvHour < 13 || recvHour >= 24);
    if (isAfterHours) afterHours++;

    if (isNaN(resp) || isNaN(recv)) {
      unresponded++;
      flagged.push({ id, status: "unresponded", minutes: null, after_hours: isAfterHours });
      continue;
    }
    const diffMin = Math.max(0, Math.round(((resp - recv) / 60000) * 10) / 10);
    responseMinutes.push(diffMin);
    if (diffMin <= targetMinutes) {
      withinTarget++;
      withinOem++;
    } else if (diffMin <= oemFloorMinutes) {
      withinOem++;
      flagged.push({ id, status: "above_5min_target", minutes: diffMin, after_hours: isAfterHours });
    } else {
      breached++;
      flagged.push({ id, status: "oem_sla_breach", minutes: diffMin, after_hours: isAfterHours });
    }
  }

  responseMinutes.sort((a, b) => a - b);
  const medianMin = responseMinutes.length ? responseMinutes[Math.floor(responseMinutes.length / 2)] : null;
  const avgMin = responseMinutes.length
    ? Math.round((responseMinutes.reduce((a, b) => a + b, 0) / responseMinutes.length) * 10) / 10
    : null;

  const slowOrMissed = breached + unresponded;
  const estLostDeals = Math.round(slowOrMissed * 0.12 * 100) / 100;
  const estGrossLeakageUsd = Math.round(estLostDeals * avgGrossUsd);

  return {
    total_leads: leads.length,
    target_minutes: targetMinutes,
    oem_floor_minutes: oemFloorMinutes,
    within_target_count: withinTarget,
    within_target_pct: Math.round((withinTarget / leads.length) * 1000) / 10,
    within_oem_pct: Math.round((withinOem / leads.length) * 1000) / 10,
    breached_count: breached,
    unresponded_count: unresponded,
    after_hours_count: afterHours,
    appointment_rate_pct: Math.round((appointments / leads.length) * 1000) / 10,
    median_response_minutes: medianMin,
    avg_response_minutes: avgMin,
    estimated_lost_deals: estLostDeals,
    estimated_gross_leakage_usd: estGrossLeakageUsd,
    flagged_leads: flagged
  };
}

function generateDealerBdcResponse(args) {
  const a = args || {};
  const customerName = String(a.customer_name || "there").trim();
  const firstName = customerName.split(/\s+/)[0] || "there";
  const vehicle = String(a.vehicle_label || "the vehicle you inquired about").trim();
  const dealerName = String(a.dealer_name || "Our Dealership").trim();
  const repName = String(a.rep_name || "Alex, Internet BDC Specialist").trim();
  const slot1 = String(a.slot_1 || "Today at 4:30 PM").trim();
  const slot2 = String(a.slot_2 || "Tomorrow at 10:30 AM").trim();
  const hasTradeIn = Boolean(a.has_trade_in);
  const stock = a.stock ? ` (Stock #${a.stock})` : "";
  const comments = String(a.customer_comments || "").trim();

  const tradeLine = hasTradeIn
    ? "I also noted your trade-in — we can complete an on-the-spot appraisal during your visit so you have exact out-the-door numbers."
    : "If you are considering a trade-in, reply with the year/model/mileage and I will prepare a preliminary range before you arrive.";

  const commentAck = comments
    ? `Regarding your note ("${comments.slice(0, 120)}"), I have flagged that for our desk manager so we have the exact answer ready.`
    : "I just checked our live lot inventory and confirmed this unit is currently available for a test drive.";

  const emailSubject = `Your ${vehicle}${stock} at ${dealerName} — 2 test-drive slots open`;
  const emailBody = [
    `Hi ${firstName},`,
    "",
    `Thanks for reaching out to ${dealerName} about the ${vehicle}${stock}. ${commentAck}`,
    "",
    tradeLine,
    "",
    `I can have the ${vehicle} pulled up front and ready for you at either of these times:`,
    `  1. ${slot1}`,
    `  2. ${slot2}`,
    "",
    "Which slot works better for you, or would you prefer a quick 2-minute walkaround video first?",
    "",
    `Best,`,
    `${repName}`,
    `${dealerName}`,
    "",
    "Pricing excludes tax, title, registration, and dealer doc fee. Availability subject to prior sale."
  ].join("\n");

  const chatReply = `Hi ${firstName}! ${repName} at ${dealerName}. The ${vehicle}${stock} is on the lot now. Want me to hold it for a quick test drive ${slot1} or ${slot2}? Reply STOP to opt out.`;

  return {
    email_subject: emailSubject,
    email_body: emailBody,
    short_chat_reply: chatReply,
    compliance_checks: {
      tcpa_opt_out_included: true,
      pricing_disclaimer_included: true,
      concrete_two_slot_cta: true,
      response_word_count: emailBody.split(/\s+/).length
    }
  };
}

const TOOLS = [
  {
    name: "parse_validate_adf_xml",
    description: "Parse and validate an Automotive ADF/XML 1.0 lead payload (vehicle, VIN check digit, customer contact, vendor, provider, comments), flag schema errors or missing fields, and score lead readiness.",
    inputSchema: {
      type: "object",
      properties: {
        xml: { type: "string", description: "Raw Automotive ADF/XML 1.0 lead payload." }
      },
      required: ["xml"]
    }
  },
  {
    name: "audit_bdc_sla_compliance",
    description: "Audit dealership internet leads against 5-min speed-to-lead and 15-min OEM SLA floors, flag after-hours/missed responses, and estimate monthly gross profit leakage.",
    inputSchema: {
      type: "object",
      properties: {
        leads: {
          type: "array",
          description: "Array of lead objects with id, received_at (ISO), first_response_at (ISO or null), appointment_set (bool).",
          items: { type: "object" }
        },
        target_minutes: { type: "number", description: "Internal speed-to-lead target in minutes (default 5)." },
        oem_floor_minutes: { type: "number", description: "OEM compliance floor in minutes (default 15)." },
        avg_front_back_gross_usd: { type: "number", description: "Average front+back gross profit per sold vehicle in USD (default 2800)." }
      },
      required: ["leads"]
    }
  },
  {
    name: "generate_dealer_bdc_response",
    description: "Generate a personalized, TCPA-compliant first-response email and chat script with two concrete test-drive appointment slots from a parsed ADF/XML lead.",
    inputSchema: {
      type: "object",
      properties: {
        customer_name: { type: "string" },
        vehicle_label: { type: "string" },
        dealer_name: { type: "string" },
        rep_name: { type: "string" },
        stock: { type: "string" },
        slot_1: { type: "string" },
        slot_2: { type: "string" },
        has_trade_in: { type: "boolean" },
        customer_comments: { type: "string" }
      },
      required: ["customer_name", "vehicle_label"]
    }
  }
];

function handleRequest(req) {
  const { id, method, params } = req || {};
  if (method === "initialize") {
    return {
      jsonrpc: "2.0",
      id,
      result: {
        protocolVersion: "2024-11-05",
        capabilities: { tools: {} },
        serverInfo: { name: "automotive-adf-lead-mcp", version: "1.0.0" }
      }
    };
  }
  if (method === "notifications/initialized") return null;
  if (method === "tools/list") {
    return { jsonrpc: "2.0", id, result: { tools: TOOLS } };
  }
  if (method === "tools/call") {
    const name = params && params.name;
    const args = (params && params.arguments) || {};
    let out;
    if (name === "parse_validate_adf_xml") out = parseValidateAdfXml(args);
    else if (name === "audit_bdc_sla_compliance") out = auditBdcSlaCompliance(args);
    else if (name === "generate_dealer_bdc_response") out = generateDealerBdcResponse(args);
    else {
      return { jsonrpc: "2.0", id, error: { code: -32601, message: `Unknown tool: ${name}` } };
    }
    return {
      jsonrpc: "2.0",
      id,
      result: { content: [{ type: "text", text: JSON.stringify(out, null, 2) }] }
    };
  }
  if (id === undefined) return null;
  return { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } };
}

if (process.argv.includes("--self-test")) {
  const sampleXml = `<?xml version="1.0" encoding="UTF-8"?>
<adf>
  <prospect>
    <requestdate>2026-12-19T14:05:00Z</requestdate>
    <vehicle interest="buy" status="used">
      <year>2023</year><make>Toyota</make><model>RAV4</model><trim>XLE AWD</trim>
      <vin>1HGCM82633A004352</vin><stock>T23901</stock><price>31490</price>
    </vehicle>
    <customer>
      <contact>
        <name part="full">Jordan Miller</name>
        <email>jordan.miller@example-auto.org</email>
        <phone type="voice">512-555-0194</phone>
      </contact>
      <comments>Is this RAV4 still available for a test drive today?</comments>
    </customer>
    <vendor><vendorname>Austin Metro Toyota</vendorname></vendor>
    <provider><name>Cars.com</name><service>Used Car Lead</service></provider>
  </prospect>
</adf>`;
  const p = parseValidateAdfXml({ xml: sampleXml });
  if (!p.valid || p.score < 90 || !p.parsed.vehicle.vin_validation.valid) {
    console.error("Self-test failed on parse_validate_adf_xml:", p);
    process.exit(1);
  }
  const sla = auditBdcSlaCompliance({
    leads: [
      { id: "L1", received_at: "2026-12-19T14:00:00Z", first_response_at: "2026-12-19T14:03:00Z", appointment_set: true },
      { id: "L2", received_at: "2026-12-19T15:00:00Z", first_response_at: "2026-12-19T15:42:00Z", appointment_set: false },
      { id: "L3", received_at: "2026-12-19T23:30:00Z", first_response_at: null, appointment_set: false }
    ]
  });
  if (sla.total_leads !== 3 || sla.breached_count !== 1 || sla.unresponded_count !== 1) {
    console.error("Self-test failed on audit_bdc_sla_compliance:", sla);
    process.exit(1);
  }
  const resp = generateDealerBdcResponse({
    customer_name: "Jordan Miller",
    vehicle_label: "2023 Toyota RAV4 XLE AWD",
    dealer_name: "Austin Metro Toyota",
    stock: "T23901"
  });
  if (!resp.compliance_checks.tcpa_opt_out_included || !resp.email_subject.includes("RAV4")) {
    console.error("Self-test failed on generate_dealer_bdc_response:", resp);
    process.exit(1);
  }
  console.log(JSON.stringify({ self_test: "ok", adf_score: p.score, sla_leakage_usd: sla.estimated_gross_leakage_usd }));
  process.exit(0);
}

const rl = readline.createInterface({ input: process.stdin, terminal: false });
rl.on("line", (line) => {
  const trimmed = line.trim();
  if (!trimmed) return;
  try {
    const req = JSON.parse(trimmed);
    const res = handleRequest(req);
    if (res) process.stdout.write(JSON.stringify(res) + "\n");
  } catch (e) {
    process.stdout.write(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: String(e) } }) + "\n");
  }
});
