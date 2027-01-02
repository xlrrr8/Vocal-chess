// Comprehensive zero-dependency tests for Milestone 3.1:
//   - Generic reusable agent core (registries, bounded SessionMemory, limits, cancellation, stale-state)
//   - Unified ChessIntentRouter (controls, moves, questions, safety separation)
//   - Contextual follow-ups ("why?", "explain that again", "explain it more simply",
//     "what about my knight?", "is there a better move?", "what happened in my previous move?")
//   - All 4 functional chess agents & deterministic tool grounding
//   - ChessFactVerifier blocking fabricated/ungrounded SAN tokens
//   - EvaluationCache avoiding redundant engine calls

const assert = require("node:assert/strict");
const fs = require("node:fs");
const Module = require("node:module");
const os = require("node:os");
const path = require("node:path");
const { describe, it } = require("node:test");
const ts = require("typescript");
const { Chess } = require("chess.js");

const REPO_ROOT = path.resolve(__dirname, "..");
process.env.NODE_PATH = [
  path.join(REPO_ROOT, "node_modules"),
  process.env.NODE_PATH || "",
]
  .filter(Boolean)
  .join(path.delimiter);
Module._initPaths();

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-agents-"));

function compileTs(relPath) {
  const fullPath = path.join(REPO_ROOT, relPath);
  let source = fs.readFileSync(fullPath, "utf8");
  source = source
    .replace(/typeof\s+import\.meta/g, '"undefined"')
    .replace(/import\.meta\.env/g, "undefined")
    .replace(/import\.meta\.url/g, '"file:///local-test"');
  const result = ts.transpileModule(source, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2020,
      esModuleInterop: true,
    },
    fileName: fullPath,
  });
  const relJs = relPath.replace(/^src[\\/]/, "").replace(/\.ts$/, ".js");
  const outPath = path.join(outDir, relJs);
  fs.mkdirSync(path.dirname(outPath), { recursive: true });
  fs.writeFileSync(outPath, result.outputText, "utf8");
  return outPath;
}

// Compile dependency graph preserving directory layout
for (const file of [
  "src/gameModes.ts",
  "src/engine/types.ts",
  "src/engine/agentInterfaces.ts",
  "src/engine/uciParser.ts",
  "src/engine/tactics.ts",
  "src/chess/relationalNlp.ts",
  "src/agents/chess/semanticClassifier.ts",
  "src/ChessEngine.ts",
  "src/engine/stockfishProvider.ts",
  "src/engine/engineManager.ts",
  "src/nlp.ts",
  "src/handsFreeCommands.ts",
  "src/voiceAssistance.ts",
  "src/beginnerCoach.ts",
  "src/agents/core/types.ts",
  "src/agents/core/modelProvider.ts",
  "src/agents/core/registry.ts",
  "src/agents/core/memory.ts",
  "src/agents/core/orchestrator.ts",
  "src/agents/chess/types.ts",
  "src/agents/chess/chessTools.ts",
  "src/agents/chess/boardFacts.ts",
  "src/agents/chess/factVerifier.ts",
  "src/agents/chess/intentRouter.ts",
  "src/agents/chess/agents.ts",
  "src/agents/chess/createChessOrchestrator.ts",
]) {
  compileTs(file);
}

const { SessionMemory } = require(path.join(outDir, "agents/core/memory.js"));
const { ToolRegistry, AgentRegistry } = require(path.join(outDir, "agents/core/registry.js"));
const { AgentOrchestrator } = require(path.join(outDir, "agents/core/orchestrator.js"));
const { createChessOrchestrator } = require(path.join(outDir, "agents/chess/createChessOrchestrator.js"));
const { ChessFactVerifier } = require(path.join(outDir, "agents/chess/factVerifier.js"));
const { SyncMinimaxProvider } = require(path.join(outDir, "engine/engineManager.js"));

process.on("exit", () => {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch {
    // Ignore cleanup errors.
  }
});

function makeSnapshot(game, overrides = {}) {
  return {
    fen: game.fen(),
    history: game.history({ verbose: true }),
    mode: "beginner",
    playerColor: "w",
    isAiMode: true,
    difficulty: "medium",
    hintsEnabled: true,
    paused: false,
    ...overrides,
  };
}

describe("Generic reusable agent core (domain-agnostic)", () => {
  it("enforces duplicate registration protection and bounded SessionMemory", () => {
    const tools = new ToolRegistry();
    tools.register({
      name: "echo",
      description: "echo",
      readOnly: true,
      async execute(input) {
        return { ok: true, tool: "echo", data: input, groundedFacts: [String(input)] };
      },
    });
    assert.throws(() =>
      tools.register({
        name: "echo",
        description: "dup",
        readOnly: true,
        async execute() {
          return { ok: true, tool: "echo", groundedFacts: [] };
        },
      })
    );

    const agents = new AgentRegistry();
    agents.register({
      id: "a1",
      role: "helper",
      description: "helper",
      supportedIntents: ["x"],
      canHandle: (i) => i.kind === "x",
      async run() {
        return {
          ok: true,
          agentId: "a1",
          intentKind: "x",
          text: "ok",
          groundedFacts: [],
          mutatesState: false,
          requiresConfirmation: false,
          stale: false,
          cancelled: false,
        };
      },
    });
    assert.throws(() => agents.register(agents.get("a1")));

    const mem = new SessionMemory(3);
    for (let i = 0; i < 6; i++) {
      mem.recordUser(`q${i}`, "s");
    }
    assert.equal(mem.snapshot().turns.length, 3);
    assert.equal(mem.snapshot().turns[0].text, "q3");
  });

  it("enforces stale-state rejection and cancellation in AgentOrchestrator", async () => {
    let currentVer = "v1";
    const tools = new ToolRegistry();
    tools.register({
      name: "slow_tool",
      description: "slow",
      readOnly: true,
      async execute(_in, ctx) {
        await new Promise((r) => setTimeout(r, 40));
        if (ctx.signal.aborted) {
          return { ok: false, tool: "slow_tool", error: "aborted", groundedFacts: [] };
        }
        return { ok: true, tool: "slow_tool", data: 42, groundedFacts: ["val=42"] };
      },
    });
    const agents = new AgentRegistry();
    agents.register({
      id: "slow-agent",
      role: "test",
      description: "test",
      supportedIntents: ["slow"],
      canHandle: (i) => i.kind === "slow",
      async run(req) {
        await req.callTool("slow_tool", {});
        return {
          ok: true,
          agentId: "slow-agent",
          intentKind: "slow",
          text: "val=42",
          groundedFacts: ["val=42"],
          mutatesState: false,
          requiresConfirmation: false,
          stale: false,
          cancelled: false,
        };
      },
    });

    const orch = new AgentOrchestrator({
      agents,
      tools,
      router: { route: () => ({ kind: "slow" }) },
      memory: new SessionMemory(10),
      getFingerprint: (s) => s.ver,
    });

    // Mutate state mid-flight -> must reject as stale!
    const p1 = orch.handle({
      input: "test",
      state: { ver: "v1" },
      getCurrentState: () => ({ ver: currentVer }),
    });
    setTimeout(() => { currentVer = "v2"; }, 10);
    const staleRes = await p1;
    assert.equal(staleRes.stale, true);
    assert.equal(staleRes.ok, false);
    assert.equal(staleRes.trace.staleRejected, true);

    // Explicit AbortController cancellation
    const ac = new AbortController();
    const p2 = orch.handle({
      input: "test",
      state: { ver: "v2" },
      getCurrentState: () => ({ ver: "v2" }),
      signal: ac.signal,
    });
    ac.abort();
    const cancelRes = await p2;
    assert.equal(cancelRes.cancelled, true);
    assert.equal(cancelRes.ok, false);
  });
});

describe("Chess intent router, 4 agents & contextual follow-ups", () => {
  it("distinguishes questions from destructive commands and routes to all 4 agents", async () => {
    const engine = new SyncMinimaxProvider();
    const sys = createChessOrchestrator(() => engine);
    const game = new Chess();
    const snap = makeSnapshot(game);

    const ctrl = await sys.orchestrator.handle({
      input: "restart game",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(ctrl.agentId, "gameplay-agent");
    assert.equal(ctrl.requiresConfirmation, true);

    const move = await sys.orchestrator.handle({
      input: "horse to f3",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(move.agentId, "gameplay-agent");
    assert.equal(move.intentKind, "move");
    assert.equal(move.mutatesState, true);

    const a11y = await sys.orchestrator.handle({
      input: "what is on e2",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(a11y.agentId, "accessibility-agent");
    assert.match(a11y.text, /White pawn/i);

    const threats = await sys.orchestrator.handle({
      input: "any threats?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(threats.agentId, "analysis-agent");
    assert.equal(threats.mutatesState, false);

    const coach = await sys.orchestrator.handle({
      input: "what is castling",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(coach.agentId, "coaching-agent");
    assert.match(coach.text, /king and rook/i);
  });

  it("handles all 6 required contextual follow-ups accurately", async () => {
    const engine = new SyncMinimaxProvider();
    const sys = createChessOrchestrator(() => engine);
    const game = new Chess();
    game.move("e4");
    game.move("e5");
    game.move("Nf3");
    game.move("Nc6");
    const snap = makeSnapshot(game);

    // 1. Previous player move
    const prev = await sys.orchestrator.handle({
      input: "What happened in my previous move?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(prev.ok, true);
    assert.match(prev.text, /Nf3/);

    // 2. Explain that again
    const repeat = await sys.orchestrator.handle({
      input: "Explain that again.",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(repeat.ok, true);
    assert.equal(repeat.text, prev.text);

    // 3. Explain it more simply
    const simpler = await sys.orchestrator.handle({
      input: "Explain it more simply.",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(simpler.ok, true);
    assert.match(simpler.text, /White moved a knight to f3/i);

    // 4. Why?
    const why = await sys.orchestrator.handle({
      input: "Why?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(why.ok, true);
    assert.match(why.text, /Nc6/);

    // 5. What about my knight?
    const knight = await sys.orchestrator.handle({
      input: "What about my knight?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(knight.ok, true);
    assert.match(knight.text, /f3/i);

    // 6. Is there a better move?
    const better = await sys.orchestrator.handle({
      input: "Is there a better move?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(better.ok, true);
    assert.equal(better.agentId, "analysis-agent");
    assert.match(better.text, /Consider /);
  });

  it("caches evaluations by FEN+depth to avoid redundant engine calls", async () => {
    let calls = 0;
    const countingEngine = {
      kind: "minimax-sync",
      async init() {},
      async evaluate(req) {
        calls++;
        return {
          bestMove: "e2e4",
          score: { type: "cp", value: 25 },
          depth: req.depth,
          pv: ["e2e4"],
          backend: "minimax-sync",
          elapsedMs: 5,
        };
      },
      cancel() {},
      dispose() {},
    };
    const sys = createChessOrchestrator(() => countingEngine);
    const snap = makeSnapshot(new Chess());

    await sys.orchestrator.handle({ input: "evaluate", state: snap, getCurrentState: () => snap });
    await sys.orchestrator.handle({ input: "is there a better move?", state: snap, getCurrentState: () => snap });
    assert.equal(calls, 1, "Second query on same FEN should hit EvaluationCache");
  });

  it("detects hanging pieces deterministically in threat scan", async () => {
    const sys = createChessOrchestrator(() => null);
    // White knight on f3 attacked by Black bishop? No — Black queen on h5 attacks undefended White knight on e2? Use e5 pawn attacked by Nf3!
    const game = new Chess("4k3/8/8/4p3/8/5N2/8/4K3 w - - 0 1");
    const snap = makeSnapshot(game);
    const res = await sys.orchestrator.handle({
      input: "any threats?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(res.ok, true);
    assert.match(res.text, /e5/i);
    assert.match(res.text, /undefended/i);
  });
});

describe("ChessFactVerifier grounding guard", () => {
  it("blocks fabricated/illegal SAN tokens and allows verified ones", () => {
    const verifier = new ChessFactVerifier();
    const game = new Chess();
    const snap = makeSnapshot(game);

    const valid = verifier.verify(
      {
        ok: true,
        agentId: "test",
        intentKind: "eval",
        text: "Consider Nf3.",
        groundedFacts: ["Top move: Nf3."],
        mutatesState: false,
        requiresConfirmation: false,
        stale: false,
        cancelled: false,
      },
      snap
    );
    assert.equal(valid.valid, true);

    const fabricated = verifier.verify(
      {
        ok: true,
        agentId: "test",
        intentKind: "eval",
        text: "You should play Qxd8# right now!",
        groundedFacts: ["Top move: Nf3."],
        mutatesState: false,
        requiresConfirmation: false,
        stale: false,
        cancelled: false,
      },
      snap
    );
    assert.equal(fabricated.valid, false);
    assert.ok(fabricated.issues.length > 0);
  });
});
