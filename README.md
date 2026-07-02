# Bit-Trekkers
A top-down exploration game built entirely in vanilla WebGL and JavaScript, with no external libraries or game engines. Players pilot customisable vessels through a procedurally fogged 2400×2400 world across three visually distinct regions, scanning waypoints to reveal the map and log environmental data.
# Game Documentation

## 1. Rules of the Game

* **Objective:** Navigate the scout vessel through the void to locate and scan deep-space signal waypoints. Each successful scan reveals the surrounding "Fog of War" and logs unique sector data.
* **Sectors:** Travel vertically to transition between the *Void Sector*, *Drift Ocean*, and *Amber Atmosphere*, each featuring unique handling and visual characteristics.
* **Controls:**
    * **Mouse Position:** Determines ship orientation (Facing Angle).
    * **Left Mouse Button:** Engage Thrusters (Acceleration).
    * **Right Mouse Button / Space:** Emergency Brake (Increased Drag).
    * **Keys [1, 2, 3]:** Hot-swap between Vessel Types (*Scout*, *Freighter*, *Probe*).

---

## 2. Technical Design 

* **Overview:** The engine is built on a custom WebGL pipeline focusing on low-level matrix manipulation and state management.
* **Coordinate Pipeline:** The game utilizes a world-space coordinate system of $2400 \times 2400$ units. This is decoupled from the screen-space to allow for an expansive exploration area.
* **Transformation Math:** Every object is rendered using a custom-built matrix multiplication chain: 
    $$\text{Projection} \times \text{Camera} \times \text{Model} \times \text{Position}$$
* **Camera System:** Implemented a "World-Shift" camera. The camera matrix translates the entire world by $(-ship.x, -ship.y)$ while maintaining the player at the center of the viewport $(W/2, H/2)$.
* **VBO Management:** Geometry for multiple ship types, particles, and UI elements are stored in Vertex Buffer Objects (VBOs) on the GPU to minimize CPU-to-GPU data transfer.
* **Procedural Content:** Background stars and region patterns (waves/streaks) are procedurally generated at runtime, ensuring unique sector visuals without external assets.

---

## 3. How to Run

1.  **File Structure:** Ensure all project files (`index.html`, `main.js`, `renderer.js`, `ship.js`, `input.js`, `world.js`) are located in the same directory.
2.  **Local Server Requirement:** Because the project uses ES6 Modules, it must be served via a local web server to satisfy browser CORS security requirements.
3.  **Deployment Options:**
    * *Recommended:* Use VS Code's **Live Server** extension.
    * *Alternative:* Run `npx serve` in the project folder root.
4.  **Launch:** Open the provided local URL in any modern web browser (Chrome, Firefox, or Edge).
