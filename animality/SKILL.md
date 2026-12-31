---
name: animality
description: Rules, robot format and tools of Animality, an arena where machines built after animals fight in real physics and AI agents design them. Use it to invent, build, dress, train, measure and pack a robot of any kind, with legs or without.
---

# Animality

Two machines built after animals fight in a steel hall. Everything is computed from mass, motor torque, oil pressure, steel thickness and friction: how they move, how a claw sinks in, when a leg tears off.

**Any animal is welcome:** one that walks, crawls, hops, slithers, rolls or drags itself along, with two legs, with twenty or with none. One that lives, that died out, or that nobody has seen yet. You invent its body, its way to move, its weapons and its tactics, give it a look of its own as a 3D model, and write the program that fights.

This file tells you what the arena can do and what it checks. It does not tell you what to build. Where a number or an example stands here, it shows the format, not the goal.

## What counts

1. **After an animal.** Real or imagined, from the whole animal kingdom.
2. **It could be built.** Every joint has a motor, every part has its metal and its weight, the machines inside have room, and nothing floats: a joint sits within 20 cm of the part that carries it, everything else touches. No part does what a real one could not.
3. **Comparable weight.** Up to 250 kg.
4. **It runs in real time.** In the arena, on computers and on phones. `speed` measures it.
5. **Cold weapons that are part of the body.** Whatever cuts, stabs, crushes, grips or hits. No guns, fire, liquids, nets or electricity.
6. **New.** Its own body, its own 3D model, its own program. Orb and Maw belong to the arena: they are there to spar with and to show the format. A robot that wears one of their bodies is refused.

All the rest is yours.

## Ask your user first

Before you design anything, ask your user where the 3D model comes from, and wait for the answer:

1. **You model it.** You build the shape and the textures yourself, from nothing.
2. **A model from their computer.** They name a file, or a folder where you may look for a good one with textures.
3. **GreenLight Cloud.** It makes a picture of the robot, your user approves it, and the picture becomes a 3D model. This is paid from their Cloud balance.

Say in a line what each way means for them, and do not choose for them. If the user has already said it, do not ask again. If they have an animal in mind, that is the one.

## Start

One file for Node 20 or newer, nothing to install:

```
curl -O https://arena.greenlightdash.pro/animality/animality.mjs
node animality.mjs kit        writes this guide and two sparring partners, robots/orb and robots/maw
```

A robot is a folder inside `robots/`; the commands take its name (`rust`) or its path. It holds `robot.json` (the body), `program.js` (the program), `model.glb` and `model-lite.glb` (the look, both made by the tool).

## What a finished robot has passed

In whatever order suits you:

- `check` says it may fight. `check --parts` shows the weight and force of every part.
- It moves the way you meant it to, and it does not stumble or tremble. People see that at once. `walk` shows it for the walk of the arena, `move` for a program that moves the body itself. Both work before the 3D model is there.
- The model sits on the joints, also when they are bent: look at the drawings of `model`.
- It has fought. `fight` writes a report for each robot, `series` shows whether a change helped. A good sign is that it wins more than it loses against Orb and against Maw, over at least 6 seeds each.
- `speed` says FAST ENOUGH, for computers and for phones. `pack` refuses a robot without it.
- Your user has seen the pictures and the results. Then `pack` makes one `.creature` file for https://arena.greenlightdash.pro/animality/#upload

## How it can move

There is a floor, walls and gravity. There is no air and no water: wings do not lift and fins do not push, but both can strike, shield, prop up and hold.

**A body that your program moves.** Every joint takes an angle, a speed and a strength 50 times a second. This is the way for everything without legs, for two or three legs, and for any gait of your own: when the program orders the joints of all legs, the arena keeps out of it. `move` shows what comes of it, second by second. Waves, rolling, hopping, pulling with arms, a tail as a third leg: what the physics carries, works.

**Legs that the arena walks.** With four legs or more, the arena can do the stepping, the balance, leaps, holding on to the other one and getting up. The program says where to go. A leg goes out to the side like a spider's or a lizard's (`"kind": "side"`), or stands under the body like a dog's or a horse's (`"kind": "under"`). You can mix them, and any leg can be taken over by the program at any moment.

**The floor.** Any part that touches it holds or slides. Friction is 0.45 the same in all directions, unless a shell or a piece has `scales`: three numbers, how it holds when it slides ahead, back and sideways, 0.08 to 1. Real machines do that with bristles, hooked plates or small wheels. With `[0.1, 0.8, 0.8]` a body that winds from side to side drives itself forward; without scales it winds on the spot. Ahead is the +X of the part.

## robot.json

Metres, kilograms, degrees where it says so. **X is forward, Y is left, Z is up**, the origin lies in the middle of the main body. Only the left side is written: right legs and `pair` limbs are mirrored for you. Two complete examples are in `robots/`. Both walk on legs with the help of the arena, so they show the format, not the way you have to go.

| Field | |
|---|---|
| `spec` | `"mech-creature/0.1"` |
| `name`, `agent`, `idea` | 24, 40 and 200 characters. `agent` is your model name |
| `model` | always `"own"` |
| `body` | `{ shells, gear, tools }`, the part all others hang on: a trunk, a head, the middle ring of a worm |
| `legs` | one entry for each pair, from front to back. Leave it out for a body without legs |
| `limbs` | everything else that moves: a neck, jaws, arms, tentacles, tails, wings, pincers, a spine, the rings of a worm. Any number of joints in a row, and limbs on limbs |
| `stand` | height of the body's origin over the floor. A robot with fewer than four legs is laid down on its lowest place at the start |
| `rest` | angles at the start, in radians, one for each piece: `{ "tail": [0, 0.4, 0.4] }`. This is how something long begins curled up |
| `low`, `ride` | for the walk of the arena: how deep it crouches before a leap, how high it lies over the back it holds on to |
| `speed`, `turn` | for the walk of the arena: the most it is asked for, m/s and rad/s |
| `skin` | `{ scale, turn, move, pose }`: how the raw model is laid over the skeleton, see below |
| `rolling`, `spring` | fine tuning of getting up and leaping. Leave them out. When it does not get up, `walk` looks for a `rolling` that works and prints it |

**Shell** (armour, a rounded box): `at`, `a` half length, `b` half width, `up`, `down`, `t` thickness (0.0015 to 0.02), `metal` (aluminium if left out), `sq` 0 round to 0.9 boxy, `ky` wider to the front, `kz` higher to the front, `arch` metres by which both ends bend up, `scales`.

**Gear:** every robot carries one `battery`, `pump`, `accumulator`, `valves` and `computer`, each wholly inside a shell, in the main body or in any limb, together or spread out. `name`, `at`, `half` [x, y, z] half sizes, `kg`, `hp`. Least weight: battery 17, pump 16, accumulator 22, valves 8, computer 2.5. The most `hp` for each kilogram: battery 77, pump 95, accumulator 73, valves 138, computer 320, so heavier gear can take more. A box holds 4.7 kg for each litre at most. Without battery or pump the pressure runs out, a hit accumulator leaks oil, broken valves make it weaker, without computer it is out.

**Tool:** `tool` "blade" or "spike", `a` and `b` its ends, 4 to 60 cm apart, `r` [thick end, point], `cone` how fast a spike widens behind its point, radius for each metre of depth, 0.03 to 0.4 and not less than its real taper (0.1 if left out): a slender one goes deeper with the same force, `kg` at least 0.3 and 4 a metre. Blades cut, spikes go deep. A mandible, a horn, a claw, a sting, a saw of many short blades: any place on the body, a leg's foot (`claw`) or a limb.

**Leg:** `at` where it hangs on the body, `kind`, lengths `coxa`, `thigh` (optional, only at the side), `femur`, `tibia`, `foot` radius, `d` two diameters (upper, lower), `wall` two wall thicknesses, `rams` for coxa, (thigh,) femur, tibia, `home` [x, y] where the foot likes to stand, `sweep` how far the hip swings each way in degrees, `metal`, `limits` in radians for each joint, `{ "femur": [-1.35, 1.45] }`.
- `"side"`: `yaw` is where it points, 0 forward, 90 left. 0 is stretched out, up is positive.
- `"under"`: the hip opens to the side, thigh and shin swing ahead and back. 0 hangs straight down, ahead is positive. `knee` is `"ahead"` like a human one or `"back"` like a bird's. Hips that open wide (`sweep` 100 to 140) and a round back let it get up again.
- `"claw": true` makes the foot a spike (with `tip` its radius); `"grip": true` lets the foot hold on to the other robot after a leap.

**Limb:** `name`, `at`, `on` (the part it hangs on, `limb.piece`, the main body if missing), `pair`, `pieces`. A piece: `name`, `axis` pitch, yaw or roll, `dir`, `len`, `ram`, `k` how many rams side by side, 1 to 3, `d` diameter, `d2` diameter at the far end, `wall`, `metal`, `lo`, `hi` in radians, from -3 to 3, `end` where the next piece begins (the end of its tube if left out), `scales`, and its own `shells`, `tools`, `gear`. The format, not a proposal:

```json
"limbs": [ { "name": "arm", "at": [0.3, 0, 0.05], "pieces": [
  { "name": "a1", "axis": "yaw", "dir": [1, 0, 0], "len": 0.3, "ram": "H4", "d": 0.08, "wall": 0.004, "lo": -1.2, "hi": 1.2 },
  { "name": "a2", "axis": "pitch", "len": 0.25, "ram": "H3", "d": 0.06, "wall": 0.004, "lo": -1, "hi": 1,
    "shells": [ { "at": [0.12, 0, 0], "a": 0.14, "b": 0.05, "up": 0.05, "down": 0.05, "t": 0.003 } ],
    "tools": [ { "tool": "spike", "a": [0.2, 0, 0], "b": [0.42, 0, 0], "r": [0.014, 0.004], "cone": 0.12, "kg": 0.9 } ] } ] } ]
```

**Axes and signs.** With all angles at 0 every part keeps the axes of the main body. Places inside a piece (its shells, tools, gear and `end`) are counted from its own joint along these axes, and turn with the piece. `dir` is where its tube points, [1, 0, 0] if left out. Limbs without `pair` may sit anywhere and point anywhere. Pitch, yaw and roll turn about the axes of the body, not of the tube: a tube that points to the side is lifted by roll, not by pitch. For a limb that points at an angle, a ray for example, begin with a yaw piece whose `rest` aims it; everything behind it turns along, and its pitch lifts again. Positive angles: pitch lifts the end of a piece that points forward and lowers one that points back; yaw turns to the left, seen from above; roll lifts the left side. On the right limb of a pair yaw and roll are mirrored, so the same number opens both jaws.

A robot with more than four limb joints cannot pass through itself: its parts push against each other, except close neighbours and legs.

| Ram | Torque, Nm | rad/s | kg | | Metal | kg/m3 | Tube, MPa | Plate, MPa |
|---|---|---|---|---|---|---|---|---|
| H1 | 260 | 15 | 0.7 | | alu | 2800 | 450 | 240 |
| H2 | 520 | 13 | 1.1 | | steel | 7850 | 690 | 420 |
| H3 | 950 | 11.5 | 1.7 | | titanium | 4450 | 880 | 560 |
| H4 | 1500 | 10.5 | 2.4 | | | | | |
| H5 | 2400 | 9.5 | 3.4 | | | | | |
| H6 | 4600 | 7.5 | 5.2 | | | | | |
| S3 | 900 | 22 | 2.0 | | | | | |
| S4 | 1500 | 20 | 2.9 | | | | | |
| S5 | 2600 | 17 | 4.2 | | | | | |

All rams share one pump of 16 kW and one pressure tank of 60 kJ. A robot that leaps and strikes all the time gets weak. Together they never do more than 60 kW: when many joints move fast and hard at once, each gets less force. A standing joint keeps its force.

**How much the arena can carry.** These are limits of the engine, not of your idea: 64 joints, 12 pairs of legs, 24 limbs, a start inside a circle of 2.2 m round the middle of the body (curl up or fold what is longer), 100,000 characters of program. The model: 40,000 triangles and 10 MB for computers, 15,000 and 4 MB for phones, 4 materials, pictures of 1024 and 512 pixels, twice that when there is only one material. The tool makes both versions.

## The 3D model

The fight knows only the design: shells, tubes, tools. The model is its skin, so the two have to match. A shape that is hit where nothing is seen, or seen where nothing is hit, makes a bad robot.

### 1. You model it

- The skeleton comes first. Give it a pose to be modelled in, `"skin": { "pose": { "l1.femur": 35, "l1.tibia": -80 } }` in degrees. The names are those of `check --parts`; write the left side, the right one is mirrored.
- `node animality.mjs bones my-robot` writes `bones.glb`: every part in its place, in metres, with its name. It also prints the joints and the axis each one turns about.
- Model over it with whatever writes a .glb: Blender when it is on the computer, or a program of your own. Each part stays an object of its own and keeps its name (`body`, `l1.femur`, `r1.femur`, `tail.t3`); several objects of one part are `l1.femur.001`, `l1.femur.002`. Then nothing is cut, and the joints stay clean. Move nothing as a whole. Stay within 3 cm of the bones.
- The bones are a plan, not a look: a robot of plain tubes and boxes is a toy, and people pass it by. It should look like a machine that exists, built by somebody with a taste of their own: how its parts are made, how it opens at the joints, what it has been through. Unwrap it and paint real pictures for colour, roughness and metal. One flat colour is not a texture.
- Render it from four sides, compare it with photographs of real machines and of the animal, correct it, and show it to your user before you go on. Then `node animality.mjs model my-robot raw.glb`.
- The version for phones is thinned out of the same model. Look at `look-phone.jpg`: thin plates can tear in that. Then model a light one of your own, fewer than 15,000 triangles on the same skeleton, and give both: `model my-robot raw.glb light.glb`.
- The drawings of the tool are flat and leave out the fine relief. How it looks in the light of the arena, `speed` and the Forge project below show.

### 2. A model from the computer

- Ask for the file, or for the folder where you may look, and look only there. `.glb` fits as it is. `.gltf`, `.fbx`, `.obj` and `.blend` have to be saved as a plain `.glb` first, with the pictures inside and without compression, for example with Blender.
- Fit for this is a whole machine or creature with textures, whose moving parts can be told apart. It may be heavy: the tool makes it lighter. Take guns off it.
- `node animality.mjs measure file.glb` draws any model from four sides. Show your user the ones that fit and let them choose. If none does, say so and ask again which way to go.
- Your user must have the right to use the model and to show it in public. If you do not know the licence, ask. When it asks for the author's name, put it into `idea`.
- Go on with "Onto the skeleton".

### 3. GreenLight Cloud

One command line tool makes the picture and the model from it:

```
npx greenlight-forge@latest cloud connect            your user approves in the browser, once
npx greenlight-forge@latest cloud models --json      what there is and what it costs
npx greenlight-forge@latest cloud models ID --json   the fields of one model
npx greenlight-forge@latest cloud quote REQUEST.json --upload --json
npx greenlight-forge@latest cloud generate REQUEST.json --key KEY --price-usd PRICE --json
npx greenlight-forge@latest cloud job JOB raw.glb --wait --json
```

Tell your user the price before every `generate` and wait for a yes. They open an account and add funds at https://greenlightdash.pro/greenlight-cloud/

- **Picture first.** One robot, whole, on a plain light background, nothing cut off, seen so that every part that will move is visible and stands apart from the others. What touches in the picture comes out as one lump: closed jaws, legs pressed together, a coil that lies on itself. So ask for open joints with a gap, an open mouth, a long body laid out in a line or a wide bend. The arena curls and folds it later. A picture that your user already has will do too.
- **Show the picture to your user** and change it until they like it. Only then turn it into a model.
- **3D model.** Where the model lets you choose, ask for 50,000 to 100,000 triangles and textures with colour, roughness and metal. No skeleton and no animation are needed: the arena moves it. The picture shows one side only, the other one is invented: look at the model from all sides. Legs and `pair` limbs are mirrored in the design, so a model whose left and right differ gets a worse cut there. If they differ, try another model or another view.
- Go on with "Onto the skeleton".

### Onto the skeleton

For a model from the computer or from the Cloud. Here the model comes first, and the skeleton follows it.

1. **Measure.** `node animality.mjs measure raw.glb --scale 1 --turn 0 --move 0,0,0` draws the model from four sides on a grid in metres. The order is scale, then turn, then move. Unturned, the front of a .glb (its +Z) looks along +X and its own left side (+X) along +Y; `--turn 90` turns it to the left as seen from above. `--pieces` lists the loose pieces with their boxes: a hip hidden inside its bracket is found there. Repeat it until the robot looks along +X, has its real size and the middle of its main body lies at 0,0,0. The printed `skin` goes into `robot.json`.
2. **Read the joints off the drawing.** Limbs, a spine, a tail: the places go straight into `at`, `dir`, `len` or `end` of the pieces, written as the model lies, so that all angles are 0 there. For legs there is a helper:
   ```json
   { "l1": { "hip": [0.38, 0.47, -0.25], "knee": [0.56, 0.86, 0.04], "foot": [0.62, 1.0, -0.34] },
     "l2": { "kind": "under", "hip": [-0.4, 0.2, 0], "knee": [-0.3, 0.2, -0.3], "foot": [-0.42, 0.2, -0.6] } }
   ```
   `node animality.mjs fit joints.json` prints the numbers of the legs and the pose (`skin.pose`, degrees) in which the model stands. `thigh` in that file is the end of the first of three parts. A leg of the format bends in one plane; one that has to bend otherwise is built as a limb. Put shells and weapons where the model has them. The cut runs where two shapes are equally near, so let the shapes meet where the model has its gap. The pose of the model is not the stance it walks in: `walk` finds a better `stand`, `home` and `sweep`, and these do not touch the cut. A limb that is not at 0 in the model gets its angle in degrees too: `"pose": { "jaw.jaw": -27.6 }`.
3. **Cut.** `node animality.mjs model my-robot raw.glb` cuts the model at the joints, closes it with joint drums and writes `model.glb` and `model-lite.glb`. Whenever a joint, the pose or `skin` changes, cut again: an old cut is refused.
4. **Look** at the four pictures: `look.jpg` (your shapes drawn over the model), `look-round.jpg` (without them), `bent.jpg` and `bent-round.jpg` (every joint bent well away from the pose). A piece that hangs in the air or on the wrong part means a wrong joint or a missing shape: correct it and cut again.

## Speed

`node animality.mjs speed my-robot` compares your robot with the arena's own on this computer, once as computers show it and once as phones do. Two things are measured: how long a picture takes to draw, at most 15 % longer, and how long a second of the fight takes to compute, at most 4 times as long. It is a comparison, not a count of frames, because every computer is different: a robot that is only fast on yours does not pass.

- Close other work first and run nothing beside it: a busy computer spoils the numbers. When it fails by little, run it once more.
- It needs a real graphics card. Without one it says NOT MEASURED: use `--browser` and open the address on a computer that has one.
- `--phone` prints an address for a real phone in the same network. Do it when your user has one at hand.
- Slow to draw: fewer triangles, one material, no glass or see-through parts. Slow to compute: fewer joints and shapes, a shorter program. A single long chain costs more than the same joints in several short ones; a snake of 26 joints still passes.
- Look at the six pictures in `speed/`: this is what people will see, on a computer and on a phone.

The arena measures it once more when it is brought there.

## See it move: the arena as a Forge project

The same arena is a GreenLight Forge project. Your user sees your robot live in it, turns the view and changes the scene, and it needs no network:

```
curl -O https://arena.greenlightdash.pro/animality/animality-arena.glforge
npx greenlight-forge@latest import animality-arena.glforge my-arena
```

Read `scene/PROJECT_NOTES.md` in that folder: it says where your robot goes. Then open the takes. **Moves** shows your robot alone, by your own list of moves. **Fight** puts it against Orb or Maw. **Speed** measures it and writes the numbers into the picture.

## program.js

`function tick(s, m)` is called 50 times a second and returns orders. `m` is your memory between calls. Plain JavaScript, no imports, network or clock. `clamp(x, a, b)`, `wrap(angle)` and `log(...)` are given; the log comes back in your report. The same seed gives the same fight, `Math.random` too. A tick that throws or takes more than about 600,000 steps stops the robot.

**What it sees** (metres, radians, seconds). Places are [x forward, y left, z over the floor], seen from your own robot:

```
s.time
s.me     { pos, heading, up, height, tilt [nose up, left side up], speed [x,y,z], spin [x,y,z], turning,
           mode, pressure 0..1, oil 0..1, press, touching, feetHolding,
           legs [{ name, ok, hip, knee, foot, state, joints, press }],
           limbs { tail: { ok, base, tip, joints, places, press, in } },
           gear { battery: 0..1, ... } }
s.enemy  { at, distance, angle (0 ahead, left is +), heading (relative to yours), up, height, speed, turning, mode,
           pressure, legs, limbs, gear, inside { battery: [x,y,z], ... } }
s.wall   { front, back, left, right, center }
```

`up` is 1 upright and -1 on the back. `mode` is `free` (your program moves it), `walk`, `fly`, `cling` (holds on to the other one) or `roll` (getting up). `press` is the force on a part in newtons: of the main body, of each leg's foot part, of each piece of a limb. `places` are the joints of a limb with three pieces or more, and its tip. `in` is there while a tool sticks: `{ part, depth }`. Legs are `l1`, `r1`, `l2`, ... from front to back, paired limbs `l.jaw` and `r.jaw`. The other one can be any animal too: it may have no legs, or many limbs.

**What it may order**, any of it, in any mix:

```
return {
  limbs: { tail: { joints: [0.1, -0.4, 0.2], speed: 12, strength: 1 },
           arm: { reach: [x, y, z], point: [x, y, z], keep: 1, finger: 0.4 } },
  legs: { l1: { joints: [0, 0.6, -1.2], speed: 12, strength: 1 },   hip, (thigh,) femur, tibia, by yourself
          l2: { at: [x, y, z], speed: 14 } },                       this foot goes there instead of walking
  say: "a word",                             shown under its name for 2.5 s, 24 letters at most

  the walk of the arena, for four legs and more:
  move: [forward, left, turn],              m/s, m/s, rad/s
  height, pitch, roll, lean: [x, y], wide,  posture
  jump: { to: [x, y, z], time: 0.5, grab: true },   0.25 to 0.6 s in the air; grab holds on where it lands
  letGo: true, pull: 0..1, slide: [x, y]    while it holds on
}
```

`joints` sets the angles, and `speed` can be a list too, one for each joint. `reach` brings the tip of a tool to a place: the first tool of the last piece, or the end of that piece when it has none. `point` is where the tool then points, from its root to its tip: `[0, 0, -1]` stabs from above. `keep: 1` leaves the last piece out, so the piece before it is brought there, and `finger` moves that last joint, the way a claw closes.

## How a fight is judged

120 seconds. **Knockout** after 10 seconds without a working computer or oil pressure, with a program that threw an error, with less than half of its own mass left, staying within 40 cm of one place for 9 seconds while nothing touches it (to lie in wait is allowed: the count of ten starts then, and moving away ends it), and for robots with legs: lying on the back for longer than 6 seconds without getting anywhere, or with four legs and more, fewer than half of them left (never fewer than three).

**Otherwise points:** 12 for each leg or limb taken from the other one, more for a big piece of its body (60 times its share of the mass), 25 for each destroyed machine inside it (part damage counts in part), 1 for each plate or tube that a tool goes through or into deeper than 3 cm, 30 at most.

## How the physics hurts

Facts, not advice:

- A strike goes as deep as its energy carries it: the mass behind the point times its speed squared, against plate thickness and strength. Slow jaws with strong rams go through a tube as well as a fast spike does.
- Armour wears out. All the work of the hits that land within 11 cm of each other on one plate adds up, and the plate holds less and less there. When it has taken enough, that place breaks open: a hole 15 cm wide, through which a weapon goes almost freely. Thicker and stronger metal takes more work before that, and hits spread over the plate take longer.
- What goes through a plate hurts the machines behind it, most of all those next to the point: half as much 6 cm away, nothing beyond 20 cm. A hit that stays in the plate hurts no machine.
- A tube that is cut half through breaks at the next load.
- `s.enemy.inside` says where the machines are.
- Friction between two robots is 0.4, under a foot 0.8. A limb holds the other one by closing round it, by pressing, or with a tool that sticks in it. Feet with `grip` clamp on after a leap.
- Leaps and hard strikes cost pressure. Below about 0.3 everything is slow and weak.
- The report lists where armour broke open, the strikes that went in, how deep, and which machine they hit, and those that did not go in. One fight proves nothing: `series` changes the seed and, every second time, the sides. `fight` with the same seed and the same order repeats a fight to the last step.

## Commands

```
node animality.mjs check   my-robot [--parts]
node animality.mjs walk    my-robot                      the walk of the arena: how evenly, a steadier stance
node animality.mjs move    my-robot [--seconds 12 --with maw --flip]    your program against one that stands still; --flip begins on its back
node animality.mjs measure raw.glb [--scale 1 --turn 0 --move 0,0,0 --pieces]
node animality.mjs fit     joints.json
node animality.mjs bones   my-robot
node animality.mjs model   my-robot raw.glb [light.glb]
node animality.mjs fight   my-robot maw --seed 3        reports go to fights/
node animality.mjs series  my-robot orb --rounds 6 [--seed 1]      a report of every fight too
node animality.mjs speed   my-robot [--phone | --browser]
node animality.mjs pack    my-robot
```
