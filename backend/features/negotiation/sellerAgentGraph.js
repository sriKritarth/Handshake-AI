/**
 * LangGraph.js Negotiation Seller Agent
 * Feature: Autonomous Negotiation Agent with Memory & Toolbox Waterfall Rules
 * Matches Handshake AI HLD:
 * - Toolbox (Waterfall Rules)
 * - Seller Agent (LangGraph + Memory)
 * - Post-Guardrail (Final rules check <-> Merchant Review)
 */

const { StateGraph, END, START, Annotation, MemorySaver } = require("@langchain/langgraph");
const { evaluateBuyerGuardrails, applyPostLlmGuardrails } = require("./guardrails");
const sellerAgent = require("./sellerAgent");

// Define LangGraph State Schema
const NegotiationState = Annotation.Root({
  sessionId: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => "",
  }),
  currentRound: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => 1,
  }),
  maxRounds: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => 5,
  }),
  buyerOffer: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => ({ offered_price: 0, quantity: 1, message: "" }),
  }),
  catalogSku: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => ({}),
  }),
  pricingPolicy: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => ({}),
  }),
  lastSellerPrice: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => null,
  }),
  waterfallResult: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => ({}),
  }),
  sellerDecision: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => ({}),
  }),
  evaluator: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => ({ verdict: "PASS", feedback: "" }),
  }),
  iterationCount: Annotation({
    reducer: (prev, next) => (next === 0 ? 0 : (prev || 0) + (next || 0)),
    default: () => 0,
  }),

  status: Annotation({
    reducer: (prev, next) => next ?? prev,
    default: () => "IN_PROGRESS",
  }),
  messages: Annotation({
    reducer: (prev, next) => (next ? prev.concat(next) : prev),
    default: () => [],
  }),
});

/**
 * Node 1: Toolbox (Waterfall Rules)
 * Executes deterministic business rules: FloorPrice, MarginFloor, QuantityTier, MaxDiscount
 */
async function toolboxWaterfallNode(state) {
  const { buyerOffer, catalogSku, pricingPolicy, currentRound, maxRounds, lastSellerPrice } = state;

  const waterfallResult = evaluateBuyerGuardrails({
    buyerMove: buyerOffer,
    catalogSku,
    policyDict: pricingPolicy,
    currentRound,
    maxRounds,
    lastSellerPrice,
  });


  if (waterfallResult.passed) {
    return {
      waterfallResult,
      sellerDecision : {},
      iterationCount: 0,
      evaluator: { verdict: "PASS", feedback: "Pre-guardrail node is passed and verified" },
    }
  }

  return {
    waterfallResult,
    sellerDecision : {},
    iterationCount: 0,
    evaluator: { verdict: "FAIL", feedback: "" }
  }


}

/**
 * Node 2: Seller Agent (Generator / Optimizer)
 * Uses Groq LLM to draft or refine strategic B2B counter-offer
 */
async function sellerAgentNode(state) {
  const {
    catalogSku,
    pricingPolicy,
    currentRound,
    maxRounds,
    buyerOffer,
    lastSellerPrice,
    messages,
    iterationCount,
    evaluator,
    sellerDecision,
  } = state;

  const decisionFn = sellerAgent.getSellerDecision;
  const rawDecision = await decisionFn({
    catalogSku,
    pricingPolicy,
    currentRound,
    maxRounds,
    buyerOfferedPrice: buyerOffer.offered_price,
    buyerQuantity: buyerOffer.quantity,
    buyerMessage: buyerOffer.message,
    lastSellerPrice,
    offerHistory: messages,
    evaluatorFeedback: iterationCount > 0 ? evaluator?.feedback : "",
    previousDraft: iterationCount > 0 ? sellerDecision : null,
  });

  return {
    sellerDecision: rawDecision,
    iterationCount: 1,
  };
}

/**
 * Node 3: Evaluator Agent (Independent LLM Critic)
 * Audits draft quality, text-to-JSON consistency, reneging & confidentiality
 */
async function evaluatorAgentNode(state) {
  const evalFn = sellerAgent.evaluateSellerDraft;
  if (typeof evalFn !== "function") {
    return { evaluator: { verdict: "FAIL", feedback: "Not Approved" } };
  }

  const evaluation = await evalFn({
    draftDecision: state.sellerDecision,
    buyerOffer: state.buyerOffer,
    currentRound: state.currentRound,
    offerHistory: state.messages,
  });

  return {
    evaluator: evaluation,
  };
}

/**
 * Conditional Router after Evaluator Agent
 * Loops back to seller_agent once if FAIL; otherwise proceeds to post_guardrail
 */
function routeAfterEvaluator(state) {
  const MAX_ITERATIONS = 2; // 1 initial draft + max 1 optimizer refinement
  if (state.evaluator?.verdict === "PASS" || (state.iterationCount || 0) >= MAX_ITERATIONS) {
    return "post_guardrail";
  }
  return "seller_agent";
}



/**
 * Conditional Router after Toolbox Waterfall (PERF-AI-01)
 * Evaluates whether Groq LLM node is needed or can be bypassed.
 * - Condition A (Auto-Accept): Buyer offer meets or exceeds list price.
 * - Condition B (Terminal Expiry): Negotiation reached max rounds limit.
 * - Condition C (Negotiation Needed): Offer in negotiation range, proceed to LLM.
 */
function routeAfterWaterfall(state) {
  const { buyerOffer = {}, catalogSku = {}, pricingPolicy = {}, currentRound = 1, maxRounds = 5 } = state;
  const listPrice = Number(catalogSku.base_price);
  const inventory_qty = catalogSku.inventory_qty;
  const quantity = buyerOffer.quantity;
  const offeredPrice = Number(buyerOffer.offered_price || 0);
  const round = Number(currentRound || 1);
  const maxR = Number(maxRounds || 5);
  const sellerPrice = state.lastSellerPrice ? Number(state.lastSellerPrice) : listPrice;
  const acceptThreshold = Math.min(listPrice, sellerPrice);

  // Condition A: Auto-Accept when buyer offer >= list price
  if (offeredPrice >= acceptThreshold || offeredPrice >= listPrice || inventory_qty < quantity || round > maxR) {
    return "post_guardrail";
  }

  // Condition B: Active negotiation required
  return "seller_agent";
}

/**
 * Node 3: Post-Guardrail (Final rules check <-> Merchant Review)
 * Enforces hard floor compliance and routes to Merchant Review if rules fail
 */
async function postGuardrailNode(state) {
  const {
    sellerDecision,
    catalogSku,
    pricingPolicy,
    buyerOffer,
    currentRound,
    maxRounds,
    waterfallResult,
    lastSellerPrice,
  } = state;

  const floorPrice = Number(pricingPolicy.floor_price || catalogSku.base_price * 0.7);
  const costPrice = Number(pricingPolicy.cost_price);
  const minMarginPct = Number(pricingPolicy.min_margin_pct);
  const marginFloor = costPrice * (1.0 + minMarginPct / 100.0);

  const listPrice = Number(catalogSku.base_price || pricingPolicy.list_price);
  const offeredPrice = Number(buyerOffer.offered_price || 0);
  const currentRoundNum = Number(currentRound);
  const maxRoundsNum = Number(maxRounds || 5);
  const sellerPrice = lastSellerPrice ? Number(lastSellerPrice) : listPrice;
  const acceptThreshold = Math.max(floorPrice, Math.min(listPrice, sellerPrice));


  let decisionToApply = sellerDecision;

  // Synthesize deterministic decision if LLM node was bypassed (PERF-AI-01)
  if (!decisionToApply || Object.keys(decisionToApply).length === 0) {    
    if (offeredPrice >= acceptThreshold) {
      decisionToApply = {
        counter_price: offeredPrice,
        counter_quantity: buyerOffer.quantity || 1,
        justification: `We are pleased to accept your offer of ₹${offeredPrice} per unit for ${buyerOffer.quantity || 1} units.`,
        internal_reasoning: "Deterministic Auto-Accept: Buyer offer matches or exceeds seller's proposed price.",
        should_accept: true,
        needs_approval: false,
      };
    }

    else if (offeredPrice >= listPrice) {
      decisionToApply = {
        counter_price: offeredPrice,
        counter_quantity: buyerOffer.quantity || 1,
        justification: `We are pleased to accept your offer of ₹${offeredPrice} per unit for ${buyerOffer.quantity || 1} units.`,
        internal_reasoning: "Deterministic Auto-Accept: Buyer offer meets or exceeds list price. LLM bypassed.",
        should_accept: true,
        needs_approval: false,
      };
    }

    else if (currentRoundNum > maxRoundsNum) {
      const finalPrice = lastSellerPrice ? Number(lastSellerPrice) : listPrice;
      decisionToApply = {
        counter_price: finalPrice,
        counter_quantity: buyerOffer.quantity || 1,
        justification: `We have reached the maximum negotiation round limit. Our final offer stands at ₹${finalPrice} per unit.`,
        internal_reasoning: "Deterministic Terminal Expiry: Maximum negotiation rounds reached. LLM bypassed.",
        should_accept: false,
        needs_approval: false,
        is_final_offer: true,
      };
    }
    else {
      decisionToApply = {
        counter_price: listPrice,
        counter_quantity: buyerOffer.quantity || 1,
        justification: `We can offer ₹${listPrice} per unit for ${buyerOffer.quantity || 1} units.`,
        internal_reasoning: "Deterministic fallback decision.",
        should_accept: false,
        needs_approval: false,
      };
    }
  }

  // 1. Post-Guardrail Clamping
  const finalDecision = applyPostLlmGuardrails({
    decision: decisionToApply,
    floorPrice,
    marginFloor,
    policyDict: pricingPolicy,
    quantity: buyerOffer.quantity,
    currentRound,
    maxRounds,
  });


  if (lastSellerPrice && finalDecision.counter_price > Number(lastSellerPrice)) {
    finalDecision.counter_price = Number(lastSellerPrice);
  }

  const orderQty = Number(buyerOffer.quantity || 1);
  const availableStock = Number(Math.max(0, catalogSku.inventory_qty));



  let nextStatus = "IN_PROGRESS";
  // Pure Autonomous Decision State Transition (Zero Merchant Escalation)
  if (availableStock === 0) {
    finalDecision.should_accept = false;
    finalDecision.counter_quantity = 0;
    finalDecision.justification = "This SKU is currently out of stock and unavailable for wholesale dispatch.";

  }


  else if (availableStock > 0 && orderQty > availableStock) {
    finalDecision.should_accept = false;
    finalDecision.counter_quantity = availableStock;
    finalDecision.justification = `We currently have ${availableStock} units ready for immediate wholesale dispatch. We can offer ₹${finalDecision.counter_price} per unit for these ${availableStock} units.`;
    finalDecision.internal_reasoning = `Autonomous Inventory Allocation: Buyer requested ${orderQty} units, countered with available stock (${availableStock} units).`;

  }

  else if (currentRound > maxRounds) {
    finalDecision.should_accept = false;
    nextStatus = "EXPIRED";
  }

  else if (finalDecision.should_accept) {
    nextStatus = "AGREED";
  }




  // 3. Append to LangGraph memory
  const newMemory = [
    {
      round_number: currentRound,
      sender: "BUYER",
      proposed_price: buyerOffer.offered_price,
      quantity: buyerOffer.quantity,
      public_justification: buyerOffer.message,
    },
    {
      round_number: currentRound,
      sender: "SELLER_AI",
      proposed_price: finalDecision.counter_price,
      quantity: finalDecision.counter_quantity || buyerOffer.quantity,
      public_justification: finalDecision.justification,
    },
  ];

  return {
    sellerDecision: finalDecision,
    status: nextStatus,
    messages: newMemory,
  };
}

// Build StateGraph with Evaluator-Optimizer loop and conditional routing
const workflow = new StateGraph(NegotiationState)
  .addNode("toolbox_waterfall", toolboxWaterfallNode)
  .addNode("seller_agent", sellerAgentNode)
  .addNode("evaluator_agent", evaluatorAgentNode)
  .addNode("post_guardrail", postGuardrailNode)
  .addEdge(START, "toolbox_waterfall")
  .addConditionalEdges("toolbox_waterfall", routeAfterWaterfall, {
    seller_agent: "seller_agent",
    post_guardrail: "post_guardrail",
  })
  .addEdge("seller_agent", "evaluator_agent")
  .addConditionalEdges("evaluator_agent", routeAfterEvaluator, {
    seller_agent: "seller_agent",
    post_guardrail: "post_guardrail",
  })
  .addEdge("post_guardrail", END);

// Compile with LangGraph in-memory state checkpointer
const memory = new MemorySaver();
const sellerAgentApp = workflow.compile({ checkpointer: memory });


// Evict a finished or expired session's LangGraph checkpoints from RAM.

async function evictThreadMemory(sessionId) {
  if (!sessionId) return;
  try {
    await memory.deleteThread(String(sessionId));
  } catch (err) {
    console.warn(`[MemorySaver] Failed to evict thread '${sessionId}':`, err.message);
  }
}

module.exports = {
  sellerAgentApp,
  evictThreadMemory,
  routeAfterWaterfall,
  routeAfterEvaluator,
  toolboxWaterfallNode,
  sellerAgentNode,
  evaluatorAgentNode,
  postGuardrailNode,
  NegotiationState,
};
