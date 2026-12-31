import { Chess } from "chess.js";

// Piece values for evaluation
const PIECE_VALUES: Record<string, number> = {
    p: 100,
    n: 320,
    b: 330,
    r: 500,
    q: 900,
    k: 20000,
};

// Piece-square tables for positional evaluation
const PAWN_TABLE = [
    0, 0, 0, 0, 0, 0, 0, 0,
    50, 50, 50, 50, 50, 50, 50, 50,
    10, 10, 20, 30, 30, 20, 10, 10,
    5, 5, 10, 25, 25, 10, 5, 5,
    0, 0, 0, 20, 20, 0, 0, 0,
    5, -5, -10, 0, 0, -10, -5, 5,
    5, 10, 10, -20, -20, 10, 10, 5,
    0, 0, 0, 0, 0, 0, 0, 0,
];

const KNIGHT_TABLE = [
    -50, -40, -30, -30, -30, -30, -40, -50,
    -40, -20, 0, 0, 0, 0, -20, -40,
    -30, 0, 10, 15, 15, 10, 0, -30,
    -30, 5, 15, 20, 20, 15, 5, -30,
    -30, 0, 15, 20, 20, 15, 0, -30,
    -30, 5, 10, 15, 15, 10, 5, -30,
    -40, -20, 0, 5, 5, 0, -20, -40,
    -50, -40, -30, -30, -30, -30, -40, -50,
];

const BISHOP_TABLE = [
    -20, -10, -10, -10, -10, -10, -10, -20,
    -10, 0, 0, 0, 0, 0, 0, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 5, 5, 10, 10, 5, 5, -10,
    -10, 0, 10, 10, 10, 10, 0, -10,
    -10, 10, 10, 10, 10, 10, 10, -10,
    -10, 5, 0, 0, 0, 0, 5, -10,
    -20, -10, -10, -10, -10, -10, -10, -20,
];

const EMPTY_TABLE = new Array<number>(64).fill(0);

function getPST(type: string): number[] {
    switch (type) {
        case "p": return PAWN_TABLE;
        case "n": return KNIGHT_TABLE;
        case "b": return BISHOP_TABLE;
        default: return EMPTY_TABLE;
    }
}

export function evaluate(game: Chess): number {
    let score = 0;
    const board = game.board();

    for (let r = 0; r < 8; r++) {
        for (let f = 0; f < 8; f++) {
            const piece = board[r][f];
            if (!piece) continue;

            const val = PIECE_VALUES[piece.type] || 0;
            const pst = getPST(piece.type);
            const idx = piece.color === "w" ? r * 8 + f : (7 - r) * 8 + f;
            const positional = pst[idx] || 0;

            if (piece.color === "w") {
                score += val + positional;
            } else {
                score -= val + positional;
            }
        }
    }

    return score;
}

const MATE_SCORE = 100000;

export interface DetailedSearchResult {
    bestMove: string | null; // UCI coordinate move (e.g. "e2e4" or "e7e8q")
    scoreCp: number; // White perspective; magnitudes >= 90000 encode mate distances
    mateIn: number | null; // Positive: White mates in N; negative: Black mates in N
    depth: number;
    pv: string[];
}

// Checkmate is terminal, not merely a material advantage.
function minimax(game: Chess, depth: number, alpha: number, beta: number,
    isMaximizing: boolean, deadline: number): number {
    if (Date.now() >= deadline) throw SEARCH_TIMEOUT;
    if (game.isCheckmate()) return game.turn() === "w" ? -MATE_SCORE - depth : MATE_SCORE + depth;
    if (game.isDraw()) return 0;
    if (depth === 0) return evaluate(game);
    let best = isMaximizing ? -Infinity : Infinity;
    const moves = game.moves({ verbose: true });
    // Order captures first to improve alpha-beta pruning cutoffs.
    moves.sort((a, b) => Number(Boolean(b.captured)) - Number(Boolean(a.captured)));
    for (const move of moves) {
        game.move(move);
        let score: number;
        try { score = minimax(game, depth - 1, alpha, beta, !isMaximizing, deadline); }
        finally { game.undo(); }
        if (isMaximizing) {
            best = Math.max(best, score);
            alpha = Math.max(alpha, best);
        } else {
            best = Math.min(best, score);
            beta = Math.min(beta, best);
        }
        if (beta <= alpha) break;
    }
    return best;
}
const SEARCH_TIMEOUT = Symbol("search timeout");

function decodeMateScore(rawScore: number, completedDepth: number): number | null {
    if (Math.abs(rawScore) < MATE_SCORE - 500) return null;
    const pliesRemaining = Math.max(0, MATE_SCORE + completedDepth - Math.abs(rawScore));
    const fullMoves = Math.max(1, Math.ceil(pliesRemaining / 2));
    return rawScore > 0 ? fullMoves : -fullMoves;
}

export function findBestMoveDetailed(
    fen: string,
    depth = 3,
    budgetMs = Infinity
): DetailedSearchResult {
    const game = new Chess(fen);
    if (game.isGameOver()) {
        if (game.isCheckmate()) {
            const mateScore = game.turn() === "w" ? -MATE_SCORE : MATE_SCORE;
            return {
                bestMove: null,
                scoreCp: mateScore,
                mateIn: game.turn() === "w" ? -0 : 0,
                depth: 0,
                pv: [],
            };
        }
        return {
            bestMove: null,
            scoreCp: 0,
            mateIn: null,
            depth: 0,
            pv: [],
        };
    }

    const moves = game.moves({ verbose: true });
    if (!moves.length) {
        return { bestMove: null, scoreCp: 0, mateIn: null, depth: 0, pv: [] };
    }

    const white = game.turn() === "w";
    const deadline = Date.now() + budgetMs;
    const maxDepth = Math.max(1, Math.min(4, depth));
    let best = moves[0];
    let lastCompletedScore = evaluate(game);
    let completedDepth = 0;

    // Iterative deepening retains a complete shallower answer on timeout.
    for (let level = Number.isFinite(budgetMs) ? 1 : maxDepth; level <= maxDepth; level++) {
        let candidate = best;
        let bestScore = white ? -Infinity : Infinity;
        const ordered = [best, ...moves.filter(m => m !== best)];
        try {
            for (const move of ordered) {
                game.move(move);
                let score: number;
                try { score = minimax(game, level - 1, -Infinity, Infinity, !white, deadline); }
                finally { game.undo(); }
                if (white ? score > bestScore : score < bestScore) {
                    bestScore = score;
                    candidate = move;
                }
            }
            best = candidate;
            lastCompletedScore = bestScore;
            completedDepth = level;
        } catch (error) {
            if (error !== SEARCH_TIMEOUT) throw error;
            break;
        }
    }

    const uci = best.from + best.to + (best.promotion || "");
    return {
        bestMove: uci,
        scoreCp: lastCompletedScore,
        mateIn: decodeMateScore(lastCompletedScore, completedDepth),
        depth: completedDepth,
        pv: [uci],
    };
}

export function findBestMove(fen: string, depth = 3, budgetMs = Infinity): string | null {
    const game = new Chess(fen);
    if (game.isGameOver()) return null;
    // Preserve existing coordinate-only return shape (first 4 chars).
    const maxDepth = Math.max(1, Math.min(3, depth));
    const result = findBestMoveDetailed(fen, maxDepth, budgetMs);
    return result.bestMove ? result.bestMove.slice(0, 4) : null;
}
