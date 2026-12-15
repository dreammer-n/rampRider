# rider_test – in-engine test page for the rider and bike GLBs

Loads the shipping files straight from `assets/export/` (`bike_1.glb`, `rider_female_01.glb`, `helmet_retro_01.glb`).

Run it from the **repo root**, because the page fetches `../../assets/export/*.glb`:

    python -m http.server 8000
    # open http://localhost:8000/tools/rider_test/

Needs internet: three.js r170, cannon-es and the fonts load from CDNs through the import map.

Controls: Space ride/pause · X crash/ragdoll · C camera · L LOD0/LOD1 · Pose menu · system toggles.
What it tests and how each system works: `assets/TECH_NOTES.md`.
To load the `_hq` variants, change the two `loadGLB(...)` file names near the "load" section.
