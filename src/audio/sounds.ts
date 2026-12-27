/**
 * Every sound the game plays. This is the recording list: drop files named
 * `<id>.ogg` (or `<id>-2.ogg`, `<id>-3.ogg`… for variations) into
 * `src/audio/sfx/` and they replace the synthesised placeholder for that id.
 * See SOUND_BRIEF.md.
 */
export const SOUNDS = {
  // Racket contact
  racket_hard: { group: 'Racket', what: 'Hard hit: drive, boast, hard serve. A sharp "crack".', takes: 8 },
  racket_soft: { group: 'Racket', what: 'Soft touch: drop shot. A short, muted "tock".', takes: 6 },
  racket_lob: { group: 'Racket', what: 'Open-faced lift: lob, lob serve. A brushed "pock".', takes: 6 },
  racket_volley: { group: 'Racket', what: 'High overhead volley, punched.', takes: 4 },
  racket_whiff: { group: 'Racket', what: 'Swing and miss: a racket swish through air, no ball.', takes: 4 },
  power_ready: { group: 'Racket', what: 'Power kill fully charged: a quick rising shimmer.', takes: 1 },
  power_hit: { group: 'Racket', what: 'Power kill: a deep thump under the racket crack.', takes: 3 },
  // The club
  coin: { group: 'Club', what: 'A coin dropping into the light meter, and the dial being turned.', takes: 2 },
  lights_clunk: { group: 'Club', what: 'The lights going off: the relay in the meter, a heavy clunk.', takes: 2 },
  knock_glass: { group: 'Club', what: 'Three raps of a knuckle on the glass, from outside the court.', takes: 2 },
  // Ball on the court
  wall_front: { group: 'Ball', what: 'Ball into the front wall: hollow "thock" with court echo.', takes: 8 },
  wall_side: { group: 'Ball', what: 'Ball off a side wall, glancing.', takes: 6 },
  wall_glass: { group: 'Ball', what: 'Ball into the glass back wall: duller, slightly ringing.', takes: 4 },
  floor_bounce: { group: 'Ball', what: 'Ball bouncing on the wooden floor.', takes: 8 },
  tin: { group: 'Ball', what: 'Ball hitting the tin: loud metallic clang/rattle.', takes: 4 },
  nick: { group: 'Ball', what: 'Ball dying in the nick: a dead "thup" where wall meets floor, then a short roll.', takes: 3 },
  // Feet and body
  shoe_squeak: { group: 'Feet', what: 'Shoe squeak on a sharp stop or change of direction.', takes: 8 },
  shoe_burst: { group: 'Feet', what: 'Split-step push-off: a quick double-tap of the feet, with a light scuff.', takes: 4 },
  shoe_lunge: { group: 'Feet', what: 'Big lunge: heel plant and a long skid.', takes: 4 },
  dive_thud: { group: 'Feet', what: 'Body landing on the floor in a dive (knees/hip on wood).', takes: 3 },
  // Referee
  call_tin: { group: 'Referee', what: 'Referee: "Tin."', takes: 1 },
  call_down: { group: 'Referee', what: 'Referee: "Down."', takes: 1 },
  call_out: { group: 'Referee', what: 'Referee: "Out."', takes: 1 },
  call_not_up: { group: 'Referee', what: 'Referee: "Not up."', takes: 1 },
  call_fault: { group: 'Referee', what: 'Referee: "Fault."', takes: 1 },
  call_let: { group: 'Referee', what: 'Referee: "Yes let."', takes: 1 },
  call_stroke: { group: 'Referee', what: 'Referee: "Stroke."', takes: 1 },
  call_no_let: { group: 'Referee', what: 'Referee: "No let."', takes: 1 },
  // Crowd and game
  applause: { group: 'Crowd', what: 'Small club crowd applauding a long rally (2–3 s).', takes: 3 },
  point_won: { group: 'Game', what: 'Short positive sting when a point ends.', takes: 1 },
  match_won: { group: 'Game', what: 'Longer win sting / cheer at the end of the match.', takes: 1 },
  ui_move: { group: 'Menu', what: 'Menu cursor move: soft tick.', takes: 1 },
  ui_select: { group: 'Menu', what: 'Menu confirm: brighter click.', takes: 1 },
  ui_back: { group: 'Menu', what: 'Menu back: lower click.', takes: 1 },
} as const;

export type SoundId = keyof typeof SOUNDS;

export const SOUND_IDS = Object.keys(SOUNDS) as SoundId[];

/** Spoken text for referee calls while there is no recording. */
export const CALL_SPEECH: Partial<Record<SoundId, string>> = {
  call_tin: 'Tin',
  call_down: 'Down',
  call_out: 'Out',
  call_not_up: 'Not up',
  call_fault: 'Fault',
  call_let: 'Yes let',
  call_stroke: 'Stroke',
  call_no_let: 'No let',
};
