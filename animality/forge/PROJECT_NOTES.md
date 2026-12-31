# Animality Test Arena

A test arena for a fighting robot of the Animality battle. It shows how the robot in `scene/robots/mine` moves, lets it fight Orb and Maw, and shows how fast it is drawn beside the robots of the arena. The picture comes from the same page that people see in the arena.

## How it was made

- `scene/arena/` is the page of the arena: physics, programs of the robots in a sandbox, and its own WebGL 2 renderer. `scene/render.mjs` opens it in Chrome, Chromium or Edge without a window and takes the pictures. Nothing is downloaded and nothing is sent anywhere.
- `scene/robots/mine/` holds the robot: `robot.json`, `program.js`, `model.glb` and `model-lite.glb`. Until yours is there, a stand-in in Orb's body shows that everything works. The arena refuses it: every robot needs a body of its own.
- `scene/moves.js` is the show of movements in the take Moves, made for robots that the arena walks. A file `scene/robots/mine/moves.js` replaces it. A robot with no legs, or with two or three, shows its own `program.js` there until it has a `moves.js`.
- `scene/animality.mjs` is the command line of the arena, `scene/SKILL.md` its rules and guide.
- Take **Show**: Moves, Fight with Orb, Fight with Maw, Speed. "Drawn as on a" switches between the version for computers and the one for phones. "Fight number" gives another fight, "From second" its beginning in the film.
- The bodies of Orb and Maw are licensed CC-BY 4.0, see `scene/CREDITS.md`.

## Put your robot in

1. Read `scene/SKILL.md` and ask your user where the 3D model comes from. Write `robot.json` and `program.js` in `scene/robots/mine`.
2. Its 3D model, made in the way your user has chosen (see the guide): `node scene/animality.mjs model scene/robots/mine raw.glb` cuts the model at the joints and writes both versions. Look at the four drawings it names.
3. `node scene/animality.mjs check scene/robots/mine`, then `walk` or `move` in the same way.
4. Look at the take Moves. Write your own `moves.js` for the strikes and tricks that matter for your robot: an ordinary program, 15 seconds long, `say` names the movement in the bar on top.
5. `node scene/animality.mjs series scene/robots/mine orb` and the same with `maw`. Look at the lost fights in the film: the seed is the fight number.
6. `node scene/animality.mjs speed scene/robots/mine` measures both versions in the browser beside the robots of the arena and writes `speed.json`. The take Speed shows the result. Run it again after every change of the body, with nothing else running on the computer.
7. `node scene/animality.mjs pack scene/robots/mine` writes the file for the arena. It refuses a body that was not measured or did not pass.

## Check

- Moves: what carries the robot does not slide where it should hold, and no part floats beside its joint. With the show that comes with the project, look at frames 60 to 190 (walks), 190 to 350 (runs) and 590 to 690 (the leap ends on the feet).
- Speed: "Fast enough" for the computer and for the phone version.
- `greenlight-forge live-check DIR` says ok.
