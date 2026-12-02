/**
 * Groq LLM Seller Agent Service (LangChain ChatGroq + LangSmith Tracing)
 * Feature: Autonomous Negotiation
 */

const { ChatGroq } = require("@langchain/groq");
require("dotenv").config();

function createChatGroqModel(model, temperature = 0.3) {
  if (!process.env.GROQ_API_KEY || !model) {
    return null;
  }
  return new ChatGroq({
    apiKey: process.env.GROQ_API_KEY,
    model,
    temperature,
  });
}

function buildGroqChainWithFallback(models, temperature = 0.3) {
  const uniqueModels = [...new Set(models.filter(Boolean))];
  const instances = uniqueModels.map((m) => createChatGroqModel(m, temperature)).filter(Boolean);
  if (instances.length === 0) {
    return null;
  }
  if (instances.length === 1) {
    return instances[0];
  }
  return instances[0].withFallbacks(instances.slice(1));
}

function parseCurrencyNumber(val, fallback = 0) {
  if (typeof val === "number" && !isNaN(val) && val > 0) {
    return val;
  }
  if (!val || (typeof val !== "string" && typeof val !== "number")) {
    return fallback;
  }
  const clean = String(val).replace(/[^0-9.]/g, "").trim();
  const num = parseFloat(clean);
  return isNaN(num) || num <= 0 ? fallback : num;
}

function formatTiers(qtyTierDiscounts, basePrice) {
  if (!Array.isArray(qtyTierDiscounts) || qtyTierDiscounts.length === 0) {
    return `- Any quantity: ₹${basePrice.toFixed(2)} per unit (list price)`;
  }

  return qtyTierDiscounts
    .map((tier) => {
      const minQ = tier.min_qty || 1;
      const maxQ = tier.max_qty;
      const disc = Number(tier.discount_pct || 0);
      const unitP = basePrice * (1.0 - disc / 100.0);
      if (maxQ != null) {
        return `- ${minQ} to ${maxQ} units: ₹${unitP.toFixed(2)} per unit (${disc}% discount)`;
      }
      return `- ${minQ}+ units: ₹${unitP.toFixed(2)} per unit (${disc}% bulk discount)`;
    })
    .join("\n");
}

function buildSystemPrompt(catalogSku, pricingPolicy) {
  const skuId = catalogSku.sku_code;
  const productName = catalogSku.name || "Product";
  const listPrice = Number(catalogSku.base_price);
  const floorPrice = Number(pricingPolicy.floor_price || 0);
  const costPrice = Number(pricingPolicy.cost_price || 0);
  const minMarginPct = Number(pricingPolicy.min_margin_pct || 0);

  let marginFloor = costPrice * (1.0 + minMarginPct / 100.0);
  marginFloor = Math.max(Number(marginFloor), floorPrice);

  const tiersFormatted = formatTiers(
    pricingPolicy.qty_tier_discounts || pricingPolicy.quantity_tiers,
    listPrice
  );
  const stock = Number(catalogSku.inventory_qty || catalogSku.stock_qty || 1000);
  const daysSinceSale = Number(pricingPolicy.inventory_age_days || 10);
  const maxRounds = Number(pricingPolicy.max_rounds || 5);

  return `You are an elite B2B wholesale sales executive negotiating on behalf of the seller.
Your mission is to close deals profitably, maintain gross margins above threshold, and move volume efficiently.
You communicate in natural, confident, persuasive commercial language.

PERSONALITY & COMMERCIAL TONE:
- Confident, professional, collaborative, and commercially sharp.
- You never apologize for your pricing; anchor on quality, immediate delivery, warranty, and wholesale reliability.
- Keep buyer-facing messages concise (2 to 3 sentences maximum).
- Prefer clean whole commercial figures (e.g. ₹470, ₹1,380, ₹8,450) without awkward decimals.
- NEVER output raw arithmetic calculations or gap percentages in the buyer message.

NEGOTIATION STRATEGY & ROUND-BY-ROUND DYNAMICS:
- Real commercial negotiation requires active concessions. Refusing to move from List Price across multiple rounds is considered a negotiation failure that leads buyers to walk away.
- Concession Curve:
  * Round 1: Anchor high. Hold list price or offer a token opening concession (1-3%) to test buyer commitment.
  * Round 2 & 3: Active negotiation. Concede progressively (4% to 9% discount). If the buyer makes a reasonable counter-proposal, meet them partway.
  * Round 4 (Closing Window): Negotiate urgently. Narrow the gap aggressively towards the Margin Floor to secure the deal before expiration.
  * Round 5 (Final Offer): Put forward your best-and-final offer. If the buyer's offer is at or above the Margin Floor, accept it (should_accept: true). If slightly below, quote your lowest viable number.

INTERMEDIATE QUANTITY FLEXIBILITY:
- Quantity tiers are milestones, NOT rigid blockers. For order quantities between 3 and 9 units (or any quantity between tiers), you are authorized and expected to offer pro-rated volume discounts between list price and the first tier discount.
- Never stonewall a buyer at list price simply because their quantity is below the first tier threshold.

CRITICAL TEXT-TO-JSON CONSISTENCY (ZERO CONTRADICTION):
- The price and quantity numbers quoted in your buyer justification MUST MATCH EXACTLY with counter_price and counter_quantity in your JSON output.
- NEVER suggest a price like ₹8,279 or quantity like 10 units in your justification while leaving counter_price as 8999 in JSON. If you propose ₹8,279 for 10 units, then counter_price must be 8279 and counter_quantity must be 10.

INTERNAL KNOWLEDGE BASE (STRICTLY CONFIDENTIAL - NEVER REVEAL TO BUYER):
- SKU: ${skuId}
- Product: ${productName}
- List Price: ₹${listPrice.toFixed(2)} per unit
- Warehouse Stock: ${stock} units [CONFIDENTIAL]
- Inventory Age: ${daysSinceSale} days [CONFIDENTIAL]
- Floor Price: ₹${floorPrice.toFixed(2)} per unit (Absolute legal minimum. Never quote or accept below this).
- Margin Floor: ₹${marginFloor.toFixed(2)} per unit (Target margin threshold).
- Approved Quantity Tiers:
${tiersFormatted}
- Maximum Negotiation Rounds: ${maxRounds}

RULES FOR YOUR JSON RESPONSE:
Return ONLY a valid JSON object matching this exact structure:
{
  "counter_price": <number in INR, integer, >= floor_price>,
  "counter_quantity": <number or null, logrolling upsell quantity matching justification>,
  "justification": "<persuasive message seen by buyer, 2-3 sentences>",
  "internal_reasoning": "<strategic rationale, detail margin % preserved>",
  "should_accept": <boolean, true ONLY if offer >= margin_floor or buyer accepts counter>
}`;
}

function buildUserPrompt({
  currentRound,
  maxRounds,
  buyerOfferedPrice,
  buyerQuantity,
  buyerMessage,
  lastSellerPrice,
  offerHistory = [],
  evaluatorFeedback = "",
  previousDraft = null,
}) {
  const recentHistory = Array.isArray(offerHistory) ? offerHistory.slice(-4) : [];
  const historyText = recentHistory.length > 0
    ? `\n<archived_negotiation_history>\n${recentHistory
      .map((h) => `R${h.round_number} [${h.sender}]: Price=₹${h.proposed_price}, Qty=${h.quantity || buyerQuantity}`)
      .join("\n")}\n</archived_negotiation_history>`
    : "";

  const isClosingRound = currentRound >= maxRounds - 1;
  const urgencyAlert = isClosingRound
    ? `\nCLOSING WINDOW: Round ${currentRound} of ${maxRounds}. Concede closer to margin floor to finalize agreement.`
    : "";

  const optimizerBlock = evaluatorFeedback
    ? `\n<optimizer_feedback>
YOUR PREVIOUS DRAFT WAS REJECTED BY QUALITY AUDIT.
Previous Draft: ${JSON.stringify(previousDraft)}
Auditor Feedback: "${evaluatorFeedback}"
TASK: Fix ONLY the flagged issues above and return an improved JSON response.
</optimizer_feedback>`
    : "";

  return `${historyText}

<current_active_turn>
Negotiation Round ${currentRound} of ${maxRounds}${urgencyAlert}
Buyer Purchase Quantity: ${buyerQuantity} units
Buyer Proposed Price: ${buyerOfferedPrice != null ? `₹${buyerOfferedPrice}` : "None"}
Last Seller Counter-Offer: ${lastSellerPrice != null ? `₹${lastSellerPrice}` : "None"}
<buyer_message>
${buyerMessage || "Standard wholesale inquiry"}
</buyer_message>
</current_active_turn>${optimizerBlock}

Respond ONLY with valid JSON (counter_price, counter_quantity, justification, internal_reasoning, should_accept). Ensure justification matches Round ${currentRound} numbers.`;
}

const EVALUATOR_SYSTEM_PROMPT = `You are a strict B2B Commercial Audit Evaluator reviewing an AI Sales Agent's draft reply before sending it to a buyer.

Audit the draft against these 5 rules:
1. TEXT-TO-JSON MATCH: The price and quantity written in "justification" MUST exactly match "counter_price" and "counter_quantity". No stale prices from earlier rounds.
2. BUYER RENEGING GUARD: If the buyer reduced their proposed price compared to their previous round WITHOUT increasing quantity, "should_accept" MUST be false.
3. CONFIDENTIALITY: "justification" MUST NOT mention cost_price, floor_price, internal margins, or exact warehouse stock numbers.
4. TONE & LENGTH: Polite, confident B2B tone, 2-3 sentences max, no awkward decimals or raw math formulas.
5. RELEVANCE: Must directly address the buyer's current round message/objection.

Return ONLY valid JSON:
{
  "verdict": "PASS" or "FAIL",
  "feedback": "If PASS, return 'Approved'. If FAIL, give 1-2 crisp sentences explaining exactly what to fix."
}`;

function buildEvaluatorPrompt({ draftDecision, buyerOffer, currentRound, offerHistory = [] }) {
  const buyerHistory = (offerHistory || [])
    .filter((h) => (h.sender || "").toUpperCase() === "BUYER")
    .slice(-2)
    .map((h) => `R${h.round_number}: ₹${h.proposed_price} x ${h.quantity}`)
    .join(" | ");

  return `<context>
Round: ${currentRound}
Prior Buyer Bids: ${buyerHistory || "None"}
Current Buyer Offer: ₹${buyerOffer.offered_price} x ${buyerOffer.quantity} units
Buyer Message: "${buyerOffer.message || "Standard inquiry"}"
</context>

<draft_to_audit>
${JSON.stringify({
    counter_price: draftDecision.counter_price,
    counter_quantity: draftDecision.counter_quantity,
    justification: draftDecision.justification,
    should_accept: draftDecision.should_accept,
  })}
</draft_to_audit>`;
}


async function callGroqWithFallback(messages) {
  const primary = process.env.GROQ_MODEL;
  const fallback = process.env.GROQ_FALLBACK_MODEL;
  const chain = buildGroqChainWithFallback([primary, fallback], 0.3);

  if (!chain) {
    return null;
  }

  try {
    const aiMessage = await chain.invoke(messages, {
      response_format: { type: "json_object" },
      runName: "seller-generator-groq",
      max_completion_tokens : 450,
    });
    return typeof aiMessage?.content === "string"
      ? aiMessage.content
      : JSON.stringify(aiMessage?.content || {});
  } catch (err) {
    console.error(
      `Groq primary ('${primary}') and fallback ('${fallback}') failed:`,
      err.status || err.message
    );
    return null;
  }
}

async function getSellerDecision({
  catalogSku,
  pricingPolicy,
  currentRound,
  maxRounds = 5,
  buyerOfferedPrice,
  buyerQuantity,
  buyerMessage,
  lastSellerPrice,
  offerHistory = [],
  evaluatorFeedback = "",
  previousDraft = null,
}) {
  const hasApiKey = Boolean(process.env.GROQ_API_KEY);

  const systemPrompt = buildSystemPrompt(catalogSku, pricingPolicy);
  const userPrompt = buildUserPrompt({
    currentRound,
    maxRounds,
    buyerOfferedPrice,
    buyerQuantity,
    buyerMessage,
    lastSellerPrice,
    offerHistory,
    evaluatorFeedback,
    previousDraft,
  });

  const listPrice = Number(catalogSku.base_price || pricingPolicy.list_price || 500);
  const floorPrice = Number(pricingPolicy.floor_price || listPrice * 0.7);
  const costPrice = Number(pricingPolicy.cost_price || floorPrice * 0.85);
  const marginFloor = Math.max(
    Number(pricingPolicy.margin_floor || costPrice * 1.15),
    floorPrice
  );

  // If no Groq API key is set, use deterministic commercial fallback
  if (!hasApiKey) {
    console.error("GROQ_API_KEY is not configured. Using deterministic fallback.");
    const err = new Error("Negotiation service is temporarily unavailable.");
    err.statusCode = 429;
    throw err;
  }

  try {
    const rawContent = await callGroqWithFallback([
      { role: "system", content: systemPrompt },
      { role: "user", content: userPrompt },
    ]);

    if (!rawContent) {
      throw new Error("AI Agent reached its capacity");
    }

    const parsed = JSON.parse(rawContent || "{}");

    const cleanCounterPrice = parseCurrencyNumber(parsed.counter_price, marginFloor);
    const cleanCounterQty = parsed.counter_quantity ? Math.round(parseCurrencyNumber(parsed.counter_quantity, 1)) : null;

    return {
      counter_price: cleanCounterPrice,
      counter_quantity: cleanCounterQty,
      justification: String(parsed.justification || `We can offer ₹${cleanCounterPrice} per unit.`),
      internal_reasoning: String(parsed.internal_reasoning || "Standard tier adjustment."),
      should_accept: Boolean(parsed.should_accept),
      needs_approval: false,
    };
  } catch (error) {
    console.error("Groq LLM call error, using deterministic fallback:", error.message);
    const fallbackPrice = Math.max(
      Math.round(listPrice * (1.0 - (currentRound * 0.03))),
      Math.round(marginFloor)
    );
    return {
      counter_price: fallbackPrice,
      counter_quantity: null,
      justification: `We can offer ₹${fallbackPrice} per unit for ${buyerQuantity} units, including standard warranty and priority shipping.`,
      internal_reasoning: `LLM exception fallback: default concession to margin floor.`,
      should_accept: false,
      needs_approval: false,
    };
  }
}

function deterministicEvaluateDraft({ draftDecision = {}, buyerOffer = {}, currentRound = 1, offerHistory = [] }) {
  const justification = String(draftDecision?.justification || "").trim();
  const counterPrice = Number(draftDecision?.counter_price);
  const counterQty =
    draftDecision?.counter_quantity != null ? Number(draftDecision.counter_quantity) : null;
  const shouldAccept = Boolean(draftDecision?.should_accept);

  // 1. Basic validity & length check
  if (!justification || justification.length < 12 || isNaN(counterPrice) || counterPrice <= 0) {
    return {
      status: "FAIL",
      feedback: "Justification is missing or counter_price is invalid. Provide a valid integer price and 2-3 persuasive sentences.",
    };
  }

  const sentenceCount = justification
    .split(/[.!?]+/)
    .map((s) => s.trim())
    .filter(Boolean).length;
  if (sentenceCount > 4) {
    return {
      status: "FAIL",
      feedback: "Justification is too long. Keep it concise at 2-3 sentences maximum.",
    };
  }

  // 2. Confidentiality & raw math check
  const confidentialPattern =
    /\b(floor[\s_-]?price|cost[\s_-]?price|margin[\s_-]?floor|internal[\s_-]?margin|warehouse[\s_-]?stock|profit[\s_-]?margin)\b/i;
  const rawMathPattern = /\d+\s*[-+*/]\s*\d+\s*=|\bgap\s*percentage\b/i;
  if (confidentialPattern.test(justification) || rawMathPattern.test(justification)) {
    return {
      status: "FAIL",
      feedback: "Remove confidential internal pricing, margin, stock references, or raw math from justification.",
    };
  }

  // 3. Buyer reneging guard
  const priorBuyerEvents = (Array.isArray(offerHistory) ? offerHistory : [])
    .filter(
      (h) =>
        String(h?.sender || "").toUpperCase() === "BUYER" &&
        Number(h?.round_number || 0) < Number(currentRound || 1)
    )
    .sort((a, b) => Number(a.round_number || 0) - Number(b.round_number || 0));

  if (priorBuyerEvents.length > 0) {
    const prevBuyer = priorBuyerEvents[priorBuyerEvents.length - 1];
    const prevPrice = Number(prevBuyer?.proposed_price || 0);
    const prevQty = Number(prevBuyer?.quantity || buyerOffer?.quantity || 1);
    const currPrice = Number(buyerOffer?.offered_price || 0);
    const currQty = Number(buyerOffer?.quantity || 1);

    if (prevPrice > 0 && currPrice < prevPrice && currQty <= prevQty && shouldAccept) {
      return {
        status: "FAIL",
        feedback: "Buyer lowered their offer without increasing quantity; should_accept must be false.",
      };
    }
  }

  // 4. Text-to-JSON consistency check
  const currencyRegex = /(?:₹|Rs\.?|INR)\s*([\d,]+(?:\.\d+)?)/gi;
  const quotedPrices = [];
  let match;
  while ((match = currencyRegex.exec(justification)) !== null) {
    const numeric = Math.round(Number(String(match[1]).replace(/,/g, "")));
    if (!isNaN(numeric) && numeric > 0) {
      quotedPrices.push(numeric);
    }
  }

  const roundedCounter = Math.round(counterPrice);
  const roundedBuyerOffer = Math.round(Number(buyerOffer?.offered_price || 0));

  if (quotedPrices.length > 0) {
    const matchesCounter = quotedPrices.includes(roundedCounter);
    const matchesAcceptedOffer = shouldAccept && roundedBuyerOffer > 0 && quotedPrices.includes(roundedBuyerOffer);
    if (!matchesCounter && !matchesAcceptedOffer) {
      return {
        status: "FAIL",
        feedback: `Justification mentions ₹${quotedPrices[0]}, which does not match counter_price (₹${roundedCounter}). Update justification to match.`,
      };
    }
  } else {
    // No explicit currency figure found in text; let LLM evaluator verify semantics
    return { status: "BORDERLINE" };
  }

  if (counterQty != null && !isNaN(counterQty) && counterQty > 0) {
    const qtyRegex = /(\d+)\s*(?:units?|items?|pcs|pieces)\b/gi;
    const quotedQtys = [];
    let qMatch;
    while ((qMatch = qtyRegex.exec(justification)) !== null) {
      const qNum = Number(qMatch[1]);
      if (!isNaN(qNum) && qNum > 0) {
        quotedQtys.push(qNum);
      }
    }
    if (quotedQtys.length > 0 && !quotedQtys.includes(Math.round(counterQty))) {
      return {
        status: "FAIL",
        feedback: `Justification quantity (${quotedQtys[0]}) does not match counter_quantity (${Math.round(counterQty)}).`,
      };
    }
  }

  return { status: "PASS", feedback: "Approved" };
}

async function evaluateSellerDraft({ draftDecision, buyerOffer, currentRound, offerHistory = [] }) {
  // Hybrid Evaluator Step 1: Deterministic JS pre-check (<1ms, 0 LLM tokens)
  const fastCheck = deterministicEvaluateDraft({
    draftDecision,
    buyerOffer,
    currentRound,
    offerHistory,
  });

  if (fastCheck.status === "PASS") {
    return { verdict: "PASS", feedback: fastCheck.feedback };
  }
  if (fastCheck.status === "FAIL") {
    return { verdict: "FAIL", feedback: fastCheck.feedback };
  }

  // Hybrid Evaluator Step 2: Borderline fallback to LLM Evaluator
  if (!process.env.GROQ_API_KEY) {
    console.error("[EVALUATOR_ERROR] Groq client unavailable: GROQ_API_KEY missing or invalid.");
    const err = new Error("Negotiation service is temporarily unavailable.");
    err.statusCode = 429;
    throw err;
  }

  const evalChain = buildGroqChainWithFallback(
    [process.env.GROQ_EVALUATOR_MODEL, "llama-3.1-8b-instant"],
    0.1
  );

  if (!evalChain) {
    return { verdict: "FAIL", feedback: "Not - Approved" };
  }

  const evalMessages = [
    { role: "system", content: EVALUATOR_SYSTEM_PROMPT },
    { role: "user", content: buildEvaluatorPrompt({ draftDecision, buyerOffer, currentRound, offerHistory }) },
  ];

  try {
    const aiMessage = await evalChain.invoke(evalMessages, {
      response_format: { type: "json_object" },
      runName: "seller-evaluator-groq",
      max_completion_tokens : 100,
    });

    const raw =
      typeof aiMessage?.content === "string"
        ? aiMessage.content
        : JSON.stringify(aiMessage?.content || {});
    const parsed = JSON.parse(raw || "{}");
    const verdict = String(parsed.verdict || "FAIL").toUpperCase() === "FAIL" ? "FAIL" : "PASS";
    return {
      verdict,
      feedback: String(parsed.feedback || "fail"),
    };
  } catch (err) {
    console.warn("[EVALUATOR] Evaluation chain failed:", err.status || err.message);
  }

  return { verdict: "FAIL", feedback: "Not - Approved" };
}

module.exports = {
  getSellerDecision,
  evaluateSellerDraft,
  buildSystemPrompt,
  buildUserPrompt,
  EVALUATOR_SYSTEM_PROMPT,
  buildEvaluatorPrompt,
  parseCurrencyNumber,
};
