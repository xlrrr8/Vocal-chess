// Automated tests for Milestone 3.2:
//   - Tactics detector (hanging piece, pin, skewer, fork, discovered attack)
//   - NLP conversational filler-word handling
//   - Vosk grammar coverage sync check
//   - Personalized LearningProfile (versioned, local-first, disable/reset)
//   - Practice exercise generator & answer checking
//   - Bounded agent collaboration & execution traces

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

const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "vocal-chess-m32-"));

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
  "src/learning/learningProfile.ts",
  "src/learning/practiceGenerator.ts",
  "src/agents/core/types.ts",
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

const tactics = require(path.join(outDir, "engine/tactics.js"));
const nlp = require(path.join(outDir, "nlp.js"));
const learning = require(path.join(outDir, "learning/learningProfile.js"));
const practice = require(path.join(outDir, "learning/practiceGenerator.js"));
const { createChessOrchestrator } = require(path.join(outDir, "agents/chess/createChessOrchestrator.js"));
const { AgentRegistry, ToolRegistry } = require(path.join(outDir, "agents/core/registry.js"));
const { SessionMemory } = require(path.join(outDir, "agents/core/memory.js"));
const { AgentOrchestrator } = require(path.join(outDir, "agents/core/orchestrator.js"));

process.on("exit", () => {
  try {
    fs.rmSync(outDir, { recursive: true, force: true });
  } catch {
    // Ignore.
  }
});

function memStorage() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
  };
}

describe("Advanced tactical motif detection", () => {
  it("detects confirmed hanging pieces", () => {
    const res = tactics.detectAllTactics("4k3/8/8/3q4/8/4N3/8/4K3 w - - 0 1");
    assert.ok(res.some((m) => m.kind === "hanging_piece" && m.confidence === "confirmed" && m.targetSquares.includes("d5")));
  });

  it("detects confirmed pins (rook pinning knight to king)", () => {
    const res = tactics.detectAllTactics("4k3/4n3/8/8/8/8/4R3/4K3 w - - 0 1");
    assert.ok(res.some((m) => m.kind === "pin" && m.confidence === "confirmed" && m.targetSquares.includes("e7") && m.targetSquares.includes("e8")));
  });

  it("detects confirmed skewers (rook skewering king to rook)", () => {
    const res = tactics.detectAllTactics("4r3/8/8/4k3/8/8/4R3/4K3 w - - 0 1");
    assert.ok(res.some((m) => m.kind === "skewer" && m.confidence === "confirmed" && m.targetSquares.includes("e5") && m.targetSquares.includes("e8")));
  });

  it("detects knight fork opportunity", () => {
    const res = tactics.detectAllTactics("r3k3/8/8/3N4/8/8/8/4K3 w - - 0 1");
    assert.ok(res.some((m) => m.kind === "fork" && m.confidence === "opportunity" && m.moveSan === "Nc7+"));
  });

  it("detects discovered attack opportunity", () => {
    const res = tactics.detectAllTactics("4k3/8/8/4N3/8/8/4R3/4K3 w - - 0 1");
    assert.ok(res.some((m) => m.kind === "discovered_attack" && m.confidence === "opportunity"));
  });
});

describe("NLP filler words & Vosk grammar sync", () => {
  it("strips conversational fillers without breaking legal moves", () => {
    const g = new Chess();
    assert.equal(nlp.parseVoiceToMove("uh horse to f3", g).parsedMove.san, "Nf3");
    assert.equal(nlp.parseVoiceToMove("okay please um e to e4", g).parsedMove.san, "e4");
  });

  it("keeps voice-server/speech_server.py synced with new agent commands", () => {
    const py = fs.readFileSync(path.join(REPO_ROOT, "voice-server", "speech_server.py"), "utf8");
    for (const phrase of [
      "why",
      "explain that again",
      "explain it more simply",
      "what about my",
      "is there a better move",
      "compare moves",
      "any threats",
      "evaluate position",
      "play as white",
      "play as black",
      "practice",
    ]) {
      assert.ok(py.includes(phrase), `Missing phrase in Vosk grammar: ${phrase}`);
    }
  });
});

describe("Personalized learning profile & practice generator", () => {
  it("persists real data, supports disable/reset, and generates mistake revision drills", () => {
    const storage = memStorage();
    let p = learning.createEmptyLearningProfile();
    assert.equal(p.gamesPlayed, 0);
    assert.equal(p.completedExercises.length, 0);

    p = learning.recordGamePlayed(p, {
      mode: "beginner",
      difficulty: "medium",
      playerFirstMoveSan: "e4",
      playerColor: "w",
      mistakePositions: [
        {
          beforeFen: "rnbqkbnr/pppp1ppp/8/4p3/6P1/5P2/PPPPP2P/RNBQKBNR b KQkq - 0 2",
          playedSan: "e5",
          bestMoveSan: "Qh4#",
          centipawnLoss: 9900,
          classification: "blunder",
          weaknessTag: "missed_mate",
        },
      ],
    });
    learning.saveLearningProfile(p, storage);
    const loaded = learning.loadLearningProfile(storage);
    assert.equal(loaded.gamesPlayed, 1);
    assert.equal(loaded.openingHabits.e4, 1);
    assert.equal(loaded.savedMistakes.length, 1);

    // Practice generator includes user's actual mistake first!
    const exercises = practice.buildPracticeExercises(loaded);
    assert.equal(exercises[0].category, "mistake_revision");
    assert.equal(practice.checkExerciseAnswer(exercises[0], "Qh4#"), true);
    assert.equal(practice.checkExerciseAnswer(exercises[0], "d8h4"), true);
    assert.equal(practice.checkExerciseAnswer(exercises[0], "a6"), false);

    // Complete & disable tracking
    const solved = learning.recordExerciseCompleted(loaded, exercises[0].id);
    assert.equal(solved.completedExercises.length, 1);
    const disabled = { ...solved, enabled: false };
    assert.equal(learning.recordExerciseCompleted(disabled, "tactic-knight-fork").completedExercises.length, 1);

    // Reset clears cleanly
    const reset = learning.resetLearningProfile(storage);
    assert.equal(reset.gamesPlayed, 0);
    assert.equal(learning.loadLearningProfile(storage).gamesPlayed, 0);
  });
});

describe("Bounded agent collaboration & recursion guard", () => {
  it("records coaching-agent -> analysis-agent delegation in trace", async () => {
    const sys = createChessOrchestrator(() => null);
    const g = new Chess();
    g.move("e4");
    g.move("e5");
    const snap = {
      fen: g.fen(),
      history: g.history({ verbose: true }),
      mode: "beginner",
      playerColor: "w",
      isAiMode: false,
      difficulty: "easy",
      hintsEnabled: true,
      paused: false,
    };
    const res = await sys.orchestrator.handle({
      input: "Why?",
      state: snap,
      getCurrentState: () => snap,
    });
    assert.equal(res.ok, true);
    assert.equal(res.agentId, "coaching-agent");
    assert.ok(res.trace.delegatedAgents.includes("analysis-agent"));
  });

  it("prevents recursive self-delegation loops", async () => {
    const agents = new AgentRegistry();
    agents.register({
      id: "loop-agent",
      role: "loop",
      description: "loop",
      supportedIntents: ["go"],
      canHandle: () => true,
      async run(req) {
        const sub = await req.collaborate("loop-agent", { kind: "go" });
        return {
          ok: true,
          agentId: "loop-agent",
          intentKind: "go",
          text: sub.error || "done",
          groundedFacts: [],
          mutatesState: false,
          requiresConfirmation: false,
          stale: false,
          cancelled: false,
        };
      },
    });
    const orch = new AgentOrchestrator({
      agents,
      tools: new ToolRegistry(),
      router: { route: () => ({ kind: "go" }) },
      memory: new SessionMemory(5),
      getFingerprint: () => "x",
    });
    const res = await orch.handle({ input: "go", state: {}, getCurrentState: () => ({}) });
    assert.equal(res.text, "COLLABORATION_LIMIT");
  });
});
