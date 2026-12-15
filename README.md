# Formation Lab

A top-down soccer tactics board written in plain JavaScript, HTML, and CSS (no framework). It uses the Three.js library to draw the pitch and players. Set up your formation, manage your squad, and simulate matches to see which setup actually works best.

![Formation Lab screenshot](screenshot.png)

**Live demo:** https://k-bandit.github.io/formationLab/

## Description

Formation Lab lets you build a team, line them up, and test them against each other.

- **Formations:** pick from 6 preset formations for each team, or drag players around before kickoff to make your own shape.
- **Roster:** each team has starters, a bench, and staff (coaches and a manager). Click a starter, then a bench player, to sub them in. You can do this before the match or while it's running.
- **Player ratings:** every player has 7 attributes (pace, passing, shooting, dribbling, defending, goalkeeping, and more). Their overall rating changes depending on the position they're playing, and there's a penalty for playing someone out of position.
- **Match simulation:** watch a live match play out from a top-down view. Ratings feed straight into the sim, so faster players run faster, better passers miss less, and better keepers make more saves.
- **Test formations:** runs every formation against the other team's current setup and ranks them by points per game. Click a result to apply that formation.

See [Installation](#installation) and [Usage](#usage) to get it running.

## Installation

No install needed. Three.js loads from a CDN through the import map in `index.html`.

1. Clone the repo:
   ```
   git clone https://github.com/k-bandit/formationLab.git
   cd formationLab
   ```
2. Start a local server. The code uses ES modules, so double-clicking `index.html` won't work.

   Windows:
   ```
   py -m http.server 8000
   ```
   Mac/Linux:
   ```
   python3 -m http.server 8000
   ```
3. Open http://localhost:8000 in your browser.

You can also use VS Code's Live Server extension, or just open the live demo link above.

## Usage

- **Play / Pause / Reset** control the match, and the speed slider goes from 1x to 60x.
- **Formation dropdowns** pick a preset for each team. Drag players on the pitch before kickoff to customize.
- **Roster panel:** click a starter, then a bench player, to make a substitution.
- **Test formations:** pick a roster tab and hit the button to rank every formation for that team.

## Files

| File | What it does |
|---|---|
| `index.html` | Page layout and the Three.js import map |
| `style.css` | Styling for the pitch, panels, and controls |
| `js/data.js` | Formations, roles, player attributes, overall rating formula, roster generation |
| `js/sim.js` | The match engine: movement, passing, shooting, tackles, keepers, stats |
| `js/main.js` | Three.js scene (top-down orthographic camera), dragging, roster UI, live loop, formation testing |

## Visuals

### Pitch and formations
![Pitch](screenshot.png)

### Live match
<!-- add a screenshot here -->

### Formation test results
<!-- add a screenshot here -->

## Future Improvements

- Use real player ratings instead of generated ones, so the sim is more accurate.
- Tune the sim (shot rate, save chance, interceptions) so the rankings make more sense.
- Save and load custom formations and rosters.
- More detailed match stats after each game.

## Common problems and solutions

**The page is blank or unstyled.**
Make sure you're running a local server from the folder that has `index.html` in it, not a parent folder. Opening the file directly (`file://`) won't work.

**Three.js doesn't load.**
You need internet the first time since it comes from a CDN. If you're offline, run `npm i three@0.170.0` and change the import map in `index.html` to point at `./node_modules/three/build/three.module.js`.

## Authors and acknowledgment

- **Khalil Lechheb**
- **Rayane Zaki**

Made for CS460 (Computer Graphics) at UMass Boston. Rendering uses the [Three.js](https://threejs.org/) library.
