const STORAGE_KEY = 'dig-dug-high-scores-v1';
const validScore = value => Number.isSafeInteger(value) && value >= 0;

export function loadHighScores() {
    try {
        const saved = JSON.parse(localStorage.getItem(STORAGE_KEY));
        const scores = (Array.isArray(saved?.scores) ? saved.scores : [])
            .filter(entry => validScore(entry?.score) && Number.isSafeInteger(entry.round) && entry.round > 0)
            .sort((a, b) => b.score - a.score || b.round - a.round).slice(0, 5);
        return { best: Math.max(10000, validScore(saved?.best) ? saved.best : 0,
            ...scores.map(entry => entry.score)), scores };
    } catch {
        return { best: 10000, scores: [] };
    }
}

export function saveHighScores(registry) {
    try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify({
            best: registry.get('highScore'), scores: registry.get('highScores') ?? []
        }));
    } catch {
        // Keep session records working when browser storage is unavailable.
    }
}

export function recordFinishedGame(registry, score, round) {
    const scores = [...(registry.get('highScores') ?? []), { score, round }]
        .sort((a, b) => b.score - a.score || b.round - a.round).slice(0, 5);
    registry.set('highScores', scores);
    saveHighScores(registry);
    return scores;
}
