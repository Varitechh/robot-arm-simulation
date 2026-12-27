# Robot arm simulation

A small robot arm on a desk that you can move yourself. Turn its joints, or click the desk and let the arm work out the angles. Then find out how hard it has to squeeze a glass of water before it can lift it.

It is the simulation from my video about building a robot arm like Dum-E. I made it with Claude, which wrote the code.

Try it in your browser: https://varitechh.github.io/robot-arm-simulation/

## Run it

You need [Node.js](https://nodejs.org). There is nothing to install.

```
node serve.mjs
```

Then open http://localhost:8080. A small server is needed because browsers do not load JavaScript modules from a file on disk.

The page is static and uses relative paths only, so any web host works too, also in a subfolder.

## Controls

| | |
| --- | --- |
| Click the desk | the hand goes there |
| Drag the glass | puts it somewhere else, the arm follows |
| Drag anywhere else, scroll or pinch | turn the view, zoom |
| Sliders | joint angles and how hard each finger presses |
| Tab, arrow keys | everything in the panel; with the picture focused, arrows and + - move the view |

## Where the math is

| File | What it does |
| --- | --- |
| `src/arm-core.js` | joint angles to hand position, position back to angles (the triangle), and the grip model |
| `src/planner.js` | a way to the target that touches nothing if it can, or else gently nudges things aside, but never the glass |
| `src/world.js` | joint limits, contact with the desk, things that get pushed |
| `src/simulation.js` | puts it together: moving, grabbing, slipping, spilling |

These files draw nothing and run without a browser. Test them with `node --test`.

The numbers are assumptions, not measurements of a real arm: 20 cm links, a half-kilo glass, a friction coefficient of 0.5. The fall and the puddle are drawn to look right, not calculated. The arm also knows exactly where the glass is, has no play in its gears and never gets tired, which a real one would.

Graphics use [three.js](https://threejs.org), included in `vendor/three` with its own license.
