# Player Animation v2: Plan

**Status (2026-12-21): all six phases built.** Details per phase in [BACKLOG.md](BACKLOG.md) (ANI-001 to ANI-006). Still to come: a human look at it in the browser, and tuning from that.

Goal: players that move and hit like squash players. Realistic shapes with slightly exaggerated timing (a bigger backswing and follow-through) so strokes read clearly from the camera behind the court. Right- and left-handed players. **Gameplay doesn't change**: the sim decides when and how the ball is hit. This is all in the renderer, apart from a handedness field on the player.

## Why it looks stiff today

`src/render/rig.ts` (procedural rig, two-bone IK, drawn as lines):

1. **Three still poses per shot** (prep, contact, follow), with the hand moved in a straight line between them. Real strokes travel in arcs.
2. **Everything moves at once.** A stroke is a kinetic chain: legs, then hips, then trunk, then shoulder, then elbow, then forearm and wrist, then the racket head. Each part peaks just after the one before.
3. **No wrist or forearm.** The racket points at an `aim` point. There's no cocked wrist, no forearm rotation (pronation on the forehand, supination on the backhand) and no lag-then-release.
4. **The swing doesn't meet the ball.** The contact pose reaches a fixed spot, and the forward swing only starts when the sim fires the hit, so the racket gets there ~60 ms late. The lunge foot doesn't step toward the ball.
5. **The run is a looped cycle.** There's no split-step, shuffle, crossover, lunge or push back to the T, and the feet don't plant.
6. **The skeleton is simple:**
   - a one-piece spine with no side bend;
   - feet are points, with no direction, heel or toe;
   - knee poles are fixed forward;
   - no shoulder girdle;
   - the free arm is a static target;
   - right-handed only.

## Phases

### ANI-001 — Research and reference sheet
Coaching biomechanics for each stroke, written into `ART_BRIEF.md` as a checklist every pose is reviewed against:
- forehand and backhand drive;
- straight and cross-court drop;
- lob;
- boast;
- volley (mid-height and overhead);
- each serve (lob, hard, corner);
- the lunge;
- the T split-step.

For each, the checklist covers:
- **Feet:** stance (closed or open), which foot leads, toe direction.
- **Turn:** shoulder and hip turn.
- **Preparation:** racket up early, with the wrist cocked at about 90° and the racket head above the hand.
- **Swing path:** elbow leading; the forearm rotating through contact; contact point relative to the lead foot.
- **Follow-through:** short and up, so you don't swing through the opponent.
- **Balance:** the free arm counterbalancing; the head still and on the ball.
- **Recovery:** the push off the lunge foot.

Plus where the exaggeration goes: a deeper shoulder turn and a fuller follow-through, but no extra limb length or speed that would look rubbery.

### ANI-002 — Skeleton v2 (done; see the note at the end)
- **Spine:** two segments (lumbar and thoracic) with lean, twist and **side bend**. The hips and shoulders turn independently, so the "X-factor" separation shows.
- **Shoulder girdle:** the shoulder can lift and reach forward.
- **Racket arm by joint angles:**
  - shoulder flexion, abduction and rotation;
  - elbow flexion;
  - forearm pronation or supination;
  - wrist cock (radial and ulnar) and wrist extension.

  Forward kinematics, so interpolating angles gives natural arcs. IK stays as an optional final correction for meeting the ball.
- **Free arm:** joint angles too, with presets for balance (out to the side in a lunge, pointing at the ball in the backswing).
- **Feet:** a direction, plus heel and toe points. Knee poles follow the foot direction, so knees track over toes. Heel lift and toe pivot.
- **Handedness:** `left` mirrors the skeleton and poses, with the racket in the left hand. Forehand and backhand flip by side. Pose data is authored once, for right-handers.
- Joint limits are enforced, and tests check them.

### ANI-003 — Strokes as timelines with a kinetic chain
- Each stroke becomes a clip of 6–8 keys:
  1. ready;
  2. unit turn;
  3. top of backswing;
  4. drop into the slot;
  5. contact;
  6. extension;
  7. follow-through;
  8. recovery.
- Keys hold joint angles plus foot plants.
- **Each body part runs slightly behind the one before** (legs, then hips, chest, shoulder, elbow, wrist), so each part reaches the forward swing a few tens of milliseconds after the previous one. That gives the whip, with the wrist lagging, then releasing at contact.
- Easing per channel, plus the slight exaggeration.
- Clips for every shot kind and side, the dive, and the three serves.
- Disguise still works: the drive and drop backswings share the early keys, and the shot shown (`ShotAnim.shown`) drives the preparation.

### ANI-004 — Swings that meet the ball
- The renderer predicts time to contact from the ball's flight (the same forecast code as the CPU) and starts the forward swing early, so the racket strings reach the ball **at** the sim's hit.
  - If the prediction is wrong (a whiff, a late switch), the clip falls back to the current behaviour.
- A final IK correction pulls the racket head onto the actual ball position over the last ~80 ms.
- The contact lunge places the lead foot toward the ball, at a stride sized by distance:
  - the knee over the toe;
  - the back leg long, with the back foot turned out and the toe dragging;
  - the trunk fairly upright, with the head still.

### ANI-005 — Footwork v2
- **Planted feet:** a foot stays put until a step is triggered, then swings to its target on an arc. This replaces the run cycle: no skating, at any speed.
- **Step patterns:**
  - a **split-step** as the opponent hits (already a game event);
  - **side shuffles** for short moves;
  - **crossovers** for longer ones;
  - a **backpedal** that keeps facing the front wall;
  - a **lunge**;
  - a **push-back** from the lunge foot toward the T.
- The racket is carried up and in front while moving, the free arm swings with the steps, and there's a slight vertical bob.
- The dive gets the same treatment: a plant, then a launch, a slide and getting up.

### ANI-006 — Pose Lab v2 and automated checks
- **Pose Lab:**
  - scrub a clip frame by frame;
  - slow motion, 0.1× to 1×;
  - onion skin (ghosts of past frames);
  - a ghost ball at the contact point;
  - side, top and behind views;
  - handedness toggle;
  - a footwork demo course.
- **Tests:**
  - every joint stays within human limits (elbow and knee never bend backwards, wrist within range);
  - a planted foot never slides;
  - the racket head is within 10 cm of the ball at contact;
  - kinetic-chain order: peak angular speed goes hips, then shoulders, then elbow, then wrist, in that order;
  - the racket-head path through contact is an arc, not a line;
  - left-handers mirror right-handers exactly.

## Order and review
Do 1–4 first, since that's where most of the realism comes from; then 5, then 6. Each phase is its own commit.

The automated checks catch broken poses, but **not whether it looks right**. Each phase ends with screenshots in Chrome (with the extension connected), plus a pass in the Pose Lab (`L` on the title screen) for Keith to judge.

## Notes from building it
- **ANI-002:** the racket arm kept its target form (hand position, racket aim, face direction) instead of becoming fully joint-angle driven. Arcs round the shoulder, slerped racket and face directions, an elbow swing and the left-handed mirror give most of the benefit, and poses stay easy to author and check in the renders. The wrist cock and the wrist lag and release are done in ANI-003, with a test on the forearm-to-shaft angle.
- **Review tool:** `RENDER=1 npx vitest run tests/render.test.ts` draws every shot at five moments, from behind, the side and above, into `renders/` (a small software canvas in `tests/tools/raster.ts`). It's used for every phase alongside Chrome.

## Risks
- **Draw cost:** more joints and more line segments to draw each frame. It should stay well within budget at 60 fps, and I'll check it.
- **Prediction mismatch at contact:** handled by the fallback in ANI-004.
- **Exaggeration:** too much reads as cartoonish. Keep it to the backswing and follow-through amplitude, not limb lengths.
