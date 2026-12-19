# Player Art & Animation Brief

**Purpose:** replace the placeholder stick-figure rig with real player art, so that **opponents can read which shot is coming from the player's body before the ball is hit**. Telegraphing is core gameplay, not decoration.

The game already contains a working reference for every pose and timing: the **Pose Lab** (title screen → `L`). Everything below matches what it shows. Pose data lives in `src/render/rig.ts` (`SHOT_POSES`).

---

## 1. What the art has to do (readability rules)

1. **Each shot family has its own preparation silhouette**, readable at **85 px** tall (a player at the front of the court):

   | Family | Preparation (the telegraph) | Contact | Follow-through |
   |---|---|---|---|
   | **Drive** | Racket high and back, shoulders turned to the side wall | Racket flat, face square to front wall, waist height | Racket finishes high across the body |
   | **Cross-court drive** | *Almost identical to the drive*, stance slightly more open | Contact a little further in front, face angled across | Finishes further round |
   | **Boast** | Ball let past the body, racket swung back toward the camera, chest to the side wall | Racket face toward the side wall | Short swing toward the side wall |
   | **Drop** | Short, compact backswing, open face, deep lunge | Face open (tilted up), soft | Short punch toward the front wall |
   | **Cross drop** | As the drop, slightly more open | Face angled across | Short |
   | **Lob** | Racket dropped right under the ball, very open face | Low contact, face up | Finishes high above the head |
   | **Cross lob** | As the lob, more open | Angled across | High |
   | **Lob serve** | Upright, racket dropped low, open face | Waist height | Finishes high |
   | **Hard serve** | Racket right up behind the head, weight back | Flat, waist height | Short, toward the front wall |
   | **Corner serve** | *Same as the hard serve* (disguise), stance more open | Face angled across | Finishes across the body |

2. **Cross-court shots are meant to look like their straight version.** This is disguise and it's intentional. The difference should be subtle (stance and contact point), not a different silhouette.
3. **The racket face must be readable**: a ring seen face-on (open) versus edge-on (closed) is a strong cue. Keep the strings light and the frame dark.
4. **The player's colour comes from the shirt** (blue P1, orange P2/CPU), so supply it as a separate tintable layer or material.
5. Right-handed only. On a backhand the racket arm reaches **across** the body; it is not a mirror image.

## 2. Animation list & timing

All timing is set by the game. The art must hit these beats. Authoring at **60 fps** is assumed.

| Animation | Length | Notes |
|---|---|---|
| `ready` | loop, ~1 s | Knees bent, racket up in front. Subtle bounce. |
| `run` | loop, 2 steps | Racket held up. Needs every facing direction (see §3). |
| `split_step` | 0.15 s | Little hop on the T as the opponent hits (optional; the game currently shows a green ring burst). |
| `<shot>_prep` | blend in **0.15 s**, then hold up to 0.4 s | **The telegraph.** Must be readable within the first 0.15 s. Holds until the ball arrives. |
| `<shot>_swing` | **0.44 s** total | Contact at **0.06 s** (frame 4 at 60 fps); follow-through peak at **0.24 s** (frame 14); recovery to `ready` by 0.44 s (frame 26). |

Here `<shot>` is each of `drive, crossDrive, boast, drop, crossDrop, lob, crossLob, lobServe, hardServe, cornerServe`, and each needs a **forehand** and a **backhand** version. That makes 10 × 2 × 2 = **40 shot clips**, plus ready, run and `dive` (launch, slide, get up: about 1 s).

The contact height varies in play (ball at knee height up to overhead), and the game shifts the arm to meet the ball. If using sprites, supply contact frames at **low / mid / high** (0.4 m, 0.95 m, 1.8 m ball height).

## 3. Camera facts

Fixed broadcast camera behind and above the back wall, looking at the front wall.

| Player position | On-screen height | Camera elevation (looking down at the player) |
|---|---|---|
| Front court (z = 1 m) | **85 px** | 15° |
| Mid / T (z = 5.5 m) | 118 px | 22° |
| Back court (z = 9.4 m) | **178 px** | **36°** |

- During shots, players square up to the **front wall**, so the camera sees them **from behind**. Shot clips only need that one facing direction.
- While running, players turn up to ±100° toward where they're running (side-on, and slightly toward the camera when running back), so run clips need several facings.
- The 15–36° elevation range is the main reason for the recommendation below.

## 4. Two delivery routes (pick one)

### Route A: 3D model in the game (recommended)
Make the character in Blender and export a **glTF (.glb)** with all animations. The game draws it in real 3D (three.js) through the same camera as the court.
- ✅ Correct angle and size everywhere on court, every facing, with no sprite baking.
- ✅ One file to update, and the animations blend smoothly.
- ⚠️ Adds three.js to the game (about 150 KB gzipped) and a model of about 1–3 MB. Fine on Cloudflare.

### Route B: pre-rendered sprites
Render the Blender animations to PNG sprite sheets.
- ✅ The game stays pure 2D canvas.
- ⚠️ To look right you need **3 elevations (18°, 26°, 34°) × run facings (8)** plus the shot clips × fore/back × contact heights. That's many frames, and every art change means re-rendering them all.
- Frame size **256×256**, feet anchor at **(128, 240)**, player about 220 px tall in the frame, transparent PNG, packed as a sprite sheet + JSON atlas (Aseprite or TexturePacker "JSON Hash" format). Shirt on a separate mask layer for tinting. Include per-frame **racket head position** in the JSON.

Both routes use the **same Blender work** up to the export step, so the decision can wait until the animations exist.

## 5. Blender walkthrough (free tools only)

**Software (all free):**
- **Blender** (blender.org): open source (GPL), no paid tier, OK for commercial games.
- **Mixamo** (mixamo.com): free with an Adobe account. Auto-rigs a character and provides run, idle and lunge animations.
- **Quaternius** (quaternius.com): free CC0 low-poly characters; credit is optional.

### Step 1: Get a character
1. Download a low-poly humanoid from Quaternius (for example the "Ultimate Modular Characters" pack) as FBX. Pick a sporty-looking one.
2. Go to mixamo.com → **Upload Character** → drop the FBX in → place the markers (chin, wrists, elbows, knees, groin) → let it auto-rig.
3. Still in Mixamo, download these animations, each as **FBX, "With Skin"** for the first and **"Without Skin"** for the rest, at 60 fps:
   - `Idle` (search "tennis idle" or "fighting idle")
   - `Running` and `Running Backward`
   - `Strafe Left` / `Strafe Right`
   - `Lunge` (useful starting point for drops)

### Step 2: Set up Blender
1. Open Blender → **File → New → General**, then delete the default cube (`X`).
2. **File → Import → FBX** for the skinned character, then each animation FBX.
3. Make the racket: add a cylinder (handle, 0.68 m long overall) and a torus/ring (head, about 0.27 × 0.21 m). Join them (`Ctrl+J`). Then **parent the racket to the right-hand bone**: select the racket, shift-select the armature, enter Pose Mode, select the `RightHand` bone, `Ctrl+P → Bone`.
4. **Set the game camera** so previews match the game exactly. Blender is Z-up; map game `(x, y, z)` → Blender `(x, z, y)`, with the court's front-left floor corner at the origin.
   - Camera location: **X 3.2, Y 14.5, Z 4.8**
   - Camera rotation: **X 74.5°, Y 0°, Z 180°**
   - Lens: **19.3 mm** (sensor 36 mm, fit Horizontal), Shift Y **−0.038**
   - Output resolution: **1280 × 720**

   Put the character at **X 1.7, Y 7.4** to compare with the Pose Lab's near-left figure. A screenshot of the Pose Lab should line up with your render.

### Step 3: Key the shot animations
1. Select the armature → switch to **Pose Mode** → open the **Action Editor** (Dope Sheet → Action Editor) → **New** action, named for example `drive_fore_prep`.
2. Use the Pose Lab as reference: on the title screen press `L`, pick the shot with ←→, then `1` (prep), `2` (contact) or `3` (follow) to freeze a pose, and `S` for slow-motion.
3. Pose the bones (`R` rotate, `G` move), select all bones (`A`), press `I` → **Location & Rotation** to set a keyframe. Use the frame numbers from §2: prep at frame 0 (hold to ~frame 9), contact at frame 4 and follow at frame 14 of the swing clip, back to ready by frame 26.
4. Repeat for each shot, forehand and backhand. Tip: get **drive, drop, lob, boast** (forehand) looking great first, then derive the cross-court and backhand versions.
5. Check each prep pose from the game camera at a small size: can you tell drive, drop, lob and boast apart in under a second?

### Step 4: Export
- **Route A (glTF):** File → Export → **glTF 2.0 (.glb)**. Under *Animation*, set the mode to **Actions**, so every action you made exports as its own named clip. Give each action a **fake user** (the shield icon in the Action Editor) so Blender doesn't discard unused ones.
- **Route B (sprites):** set the background to transparent (Render Properties → Film → **Transparent**), use an orthographic camera at each of the 3 elevations, render each animation as a PNG sequence, then pack the frames into a sheet with TexturePacker or Aseprite.

## 6. Acceptance checklist
- [ ] Drive, drop, lob and boast preparations are distinguishable at 85 px within 0.15 s.
- [ ] Cross-court versions look *almost* the same as straight.
- [ ] Racket face open vs closed is visible.
- [ ] Contact lands on frame 4 of the swing; recovery is complete by frame 26.
- [ ] Shirt can be tinted blue and orange.
- [ ] Right-handed; backhands reach across the body.
- [ ] Runs look right at side-on and three-quarter facings.
