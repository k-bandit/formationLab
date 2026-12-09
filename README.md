# Formation Lab — CS460 Final Project

Khalil Lechheb · Rayane Zaki

Top-down soccer tactics board built with Three.js. You can set formations, manage the roster and subs, and simulate matches to see which setup works best.

## Run

ES modules need a server (they won't load over `file://`):

```
python3 -m http.server 8000
```

Open http://localhost:8000. It also runs on GitHub Pages as-is. Three.js loads from unpkg through the import map in `index.html`.

## Files

| File | What it does |
|---|---|
| `js/data.js` | Formations, roles, player attributes, OVR formula, roster generation, auto-assign XI |
| `js/sim.js` | Headless match engine: movement, passing, shooting, tackles, keepers, stats |
| `js/main.js` | Three.js scene (orthographic top-down camera), picking/dragging, roster UI, live loop, batch testing |

## Controls

- **Play / Pause / Reset**, plus a speed slider (1–60×)
- **Formations:** pick a preset for each team. Before kickoff you can drag players to make a custom shape.
- **Roster:** click a starter, then click a bench player to sub them in. This works before or during a match.
- **Test formations:** runs every formation for the selected roster tab against the other team's current setup and ranks them by points per game. Click a row to apply that formation.

## How ratings feed the sim

Each player has 7 attributes. A player's OVR in a slot is the role-weighted sum × a fit factor (out-of-position penalty). The sim uses those effective attributes:

- pace → top speed
- passing → pass accuracy
- shooting → shot frequency and accuracy
- dribbling → resists tackles
- defending → tackles and interceptions
- goalkeeping → save chance

Tuning constants are inline in `sim.js` (shot rate, save formula, intercept odds).
