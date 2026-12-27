export type Box = 'R' | 'L';

/**
 * Point-a-rally (PAR, today's game): every rally scores, games to 11, win by 2.
 * English (traditional "hand-in, hand-out"): only the server scores; the
 * receiver winning a rally just takes the serve. Games to 9, and at 8-all
 * the game goes to 10.
 * King (King of the Court): endless. Whoever's just come on serves to the King,
 * whose score is how many they've won in a row (`king.ts`).
 */
export type Scoring = 'par' | 'english' | 'king';

export interface PointOutcome {
  gameWon: boolean;
  matchWon: boolean;
  /** English scoring: the receiver won the rally, so the serve changed hands and nobody scored. */
  handOut?: boolean;
}

export class Match {
  scores: [number, number] = [0, 0];
  games: [number, number] = [0, 0];
  /** Final score of each finished game, in order. */
  gameScores: [number, number][] = [];
  server = 0;
  box: [Box, Box] = ['R', 'R'];
  winner = -1;

  constructor(
    public gamesToWin = 1,
    public scoring: Scoring = 'par',
  ) {}

  /** Points needed to win the current game. */
  get pointsToWin(): number {
    if (this.scoring === 'par') return 11;
    if (this.scoring === 'king') return Infinity;
    // At 8-all the game is played to 10 (the old "set two").
    return this.setTwo ? 10 : 9;
  }

  private setTwo = false;

  /** Would winning the next point win this player the game? */
  gameBall(p: number): boolean {
    if (this.scoring !== 'par') return p === this.server && this.scores[p] + 1 >= this.pointsToWin;
    return this.scores[p] + 1 >= this.pointsToWin && this.scores[p] > this.scores[1 - p];
  }

  pointWon(w: number): PointOutcome {
    const l = 1 - w;
    if (this.scoring === 'king') {
      // The server is the challenger: win, and you're the King. Either way the loser's seat goes to someone new, who serves.
      const handOut = w === this.server;
      this.server = l;
      this.scores[w] = handOut ? 0 : this.scores[w] + 1;
      this.scores[l] = 0;
      return { gameWon: false, matchWon: false, handOut };
    }
    if (w !== this.server) {
      // The receiver won: the serve changes hands, from the right box.
      this.server = w;
      this.box[w] = 'R';
      if (this.scoring === 'english') return { gameWon: false, matchWon: false, handOut: true };
    } else {
      this.box[w] = this.box[w] === 'R' ? 'L' : 'R';
    }
    this.scores[w]++;
    if (this.scoring === 'english' && this.scores[0] === 8 && this.scores[1] === 8) this.setTwo = true;
    const won = this.scoring === 'par'
      ? this.scores[w] >= this.pointsToWin && this.scores[w] - this.scores[l] >= 2
      : this.scores[w] >= this.pointsToWin;
    if (!won) return { gameWon: false, matchWon: false };

    this.games[w]++;
    this.gameScores.push([...this.scores]);
    if (this.games[w] >= this.gamesToWin) {
      this.winner = w;
      return { gameWon: true, matchWon: true };
    }
    this.scores = [0, 0];
    this.setTwo = false;
    this.server = w;
    this.box[w] = 'R';
    return { gameWon: true, matchWon: false };
  }
}
