export type Box = 'R' | 'L';

export interface PointOutcome {
  gameWon: boolean;
  matchWon: boolean;
}

/** Point-a-rally scoring: every rally scores; the rally winner serves next. */
export class Match {
  scores: [number, number] = [0, 0];
  games: [number, number] = [0, 0];
  server = 0;
  box: [Box, Box] = ['R', 'R'];
  winner = -1;

  constructor(public pointsToWin = 11, public gamesToWin = 1) {}

  pointWon(w: number): PointOutcome {
    const l = 1 - w;
    if (w === this.server) {
      this.box[w] = this.box[w] === 'R' ? 'L' : 'R';
    } else {
      this.server = w;
      this.box[w] = 'R';
    }
    this.scores[w]++;
    if (this.scores[w] >= this.pointsToWin && this.scores[w] - this.scores[l] >= 2) {
      this.games[w]++;
      if (this.games[w] >= this.gamesToWin) {
        this.winner = w;
        return { gameWon: true, matchWon: true };
      }
      this.scores = [0, 0];
      this.server = w;
      this.box[w] = 'R';
      return { gameWon: true, matchWon: false };
    }
    return { gameWon: false, matchWon: false };
  }
}
