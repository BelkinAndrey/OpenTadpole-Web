[← Overview](../README.md) · [Русский](guide.ru.md)

# OpenTadpole · Guide

## Start a session

Use Node.js 22.12 or later. Run `npm ci` once in the project directory and `npm run dev` to start Vite. Open the URL printed in the terminal. The default language is English. Use **ENG / RU** in the top bar to switch languages. Your choice is saved in this browser and applies to all open tabs of the app.

The tank and the connectome editor are two views of one running experiment. Click **Connectome** to open the editor and **Simulation** to return to the tank. Use the same browser, host and port. Pause, reset and tempo apply to both views. The editor can advance one neural tick (10 ms) at a time.

The browser stores your scene settings and connectome separately. Reloading a page reconnects it to the active session. The server reclaims inactive sessions after 30 minutes when it handles another request. Use **Export** to keep a permanent JSON copy of a network.

## From spikes to swimming

The starter circuit has 52 neurons and 18 synapses. **Rhythm** fires every 50 ticks. Delays of 1 and 26 ticks stagger the left and right sides by half a period. Each **Wave** neuron drives eight motor neurons with delays of 1, 7, 14, 20, 26, 32, 39 and 45 ticks. Muscles take time to contract and relax. The difference between the two sides bends the tail.

To interrupt the pattern, turn off **Manual control**, pause and reset. In the editor, select **Rhythm**, set **Bias current** to 0 and apply. Resume the swim. The remaining impulses travel down the tail and the muscles relax. Set the current back to 1 or undo the change with Ctrl/Cmd+Z.

In this circuit, the receptors already sense the environment and produce spikes. You can connect them to interneurons and muscles yourself or try the example below.

## Food search

Choose **Example · Food search** in the tank’s tail controls or **Example** in the editor. Both load the same editable network of 72 neurons and 172 synapses. This enables neural control while preserving the swim and pause state. **My network** restores your previous network and control mode. Export any edits you want to keep before switching back. On reload, an unmodified older example updates automatically.

- **Rhythm.** Four leaky integrate-and-fire (LIF) neurons form an oscillator. The left and right Rhythm neurons inhibit each other, as do the two Wave neurons. Slightly different bias currents and the synaptic delays produce alternating activity every 25–26 ticks.
- **Steering.** The Search neurons compare food signals on the two sides. Hunger makes small differences more important. The Escape neurons compare threat signals, briefly suppress food search and turn the animal away. The circuit has access to local sensory signals. A nearby pursuer can still catch the tadpole, particularly while it rests.
- **Touch.** A brief skin stimulus produces a burst of spikes. The tadpole turns away from a touch on either side. A touch on the nose triggers a left turn. The Turn neurons activate muscles 4–7 on one side together, producing a stronger bend.
- **Getting unstuck.** The **Trapped** neuron responds to two receptors firing within 0.10 s or three impulses from one continuously stimulated receptor in about 0.26 s. The last touch determines the turn direction, with a right turn on a tie. Inhibitory signals suppress the normal wave. Four reverse cycles at 2 Hz run from tip to base, each impulse reinforced 50 ms later. The final cycle includes a turn. Another reverse burst is possible about 6.3 s later.
- **Rest.** At 50% fatigue, the Rest neuron reduces the sensitivity of Wave and Turn for several seconds. The muscles relax, fatigue drops and sensitivity recovers. Recent escape activity delays rest.

**Compare two stimuli.** Set food and threat counts to zero for manual placement. Choose **Scents** and place food 4 cm ahead of the snout and 2 cm to one side. Reset, then put a threat at the same spot. Compare the direction of the turn.

**Test the reverse stroke.** Point the animal into a corner or hold **Finger** over the head. Try changing the threshold and leak of **Trapped**, the delays of **Reverse** or the weight of the **Escape** → **Pivot** connection.

## Fixed anatomy

The editor shows the head at the top. Left and right refer to the animal’s own sides. The 49 anatomical neurons have fixed positions and roles. Their parameters and connections are editable.

| Channels | Signal |
| --- | --- |
| Nose and five skin receptors per side | Contact with a wall, finger or point produces 1. Relative water speed contributes up to 0.85. Eating also pulses the nose receptor. |
| Hunger and fatigue | Two independent readings from 0 to 1. |
| Food and threat on each side | Four independent olfactory responses, with left/right contrast adjustment. |
| Eight bend receptors per side | Angle between adjacent sections of the actual centreline, including manual bending. |
| Eight motor neurons per side | Muscle contractions from the base to the tip of the tail. |

The editor profile spans 78,000 drawing units. The physical swimmer is 6.4 cm long. When you load a version 3 network, the two additional state receptors start unconnected. In versions 1 and 2, the three old bend receptors on each side map to positions 1, 4 and 8. Version 2 layouts scale with the larger profile. In version 1, skin receptors map to 1, 3 and 5, and motor neurons to 1, 5 and 8. Their settings and connections are preserved. If you customised the old Wave outputs, connect the extra muscles on that side yourself.

## Editing the connectome

Scroll to zoom around the pointer and drag with the middle button to pan. **Fit all** fits the graph. Click the zoom percentage for 100%. The **Labels** switch hides neuron names and remembers your preference.

1. Choose **Create neuron** and click on the canvas. Choose **Create synapse**, then click the source and destination. Set the type, signed weight and delay of 1–256 ticks in the inspector.
2. Positive and negative direct currents excite and inhibit. Modulatory synapses change the gain of excitatory or inhibitory input between 0 and 10. Set the response and the time to return towards 1 separately.
3. A LIF neuron integrates input and leaks each tick. The refractory period blocks firing while integration continues. After a spike, the neuron can retain or reset its potential. The inspector displays potential and both gains. **Pulse +2** injects current on the next tick.
4. Draw a ganglion from the centre outwards or open **Generator**. Choose neuron count, polarity, connection probability, maximum distance, neuron parameters and seed.
5. The diamond to the right of a ganglion is a bidirectional port. It stays the same size on screen at any zoom. Incoming signals reach every member. Each member’s spikes travel through outgoing port connections and light up the diamond. Either end of a synapse can be a neuron or a port.
6. In selection mode, click the diamond to inspect connections or drag it to move the ganglion. **Connect from port** starts a connection from it. **Connect ganglia** generates individual directed connections with polarity filters.

Shift adds to a selection. The editor supports box selection, frames, search, moving groups, copy, paste, delete and undo. **Auto layout** arranges free interneurons by connectivity. Layout edits preserve ongoing activity. Circuit edits clear membrane potentials and queued impulses while retaining the simulation time and body position.

The graph shows the mean firing rate for the network or a ganglion over the last 30 seconds. CSV samples are 100 ms apart. **New network** keeps the fixed neurons. **Starter** restores the starter circuit. **Reset** restarts the swim with the current circuit.

A network can contain up to 8,192 neurons and 500,000 connections after group expansion. The request size limit is 12 MB. Keep JSON exports of large networks that may exceed browser storage quotas.

## Genetics

Open **Genetics** (`genetics.html`) from the tank or the connectome editor. Start with **Rhythm and touch**, **Swimming rhythm** or **Food search**. Duplicate a genome to keep the original. **Examples** always adds a fresh copy.

1. Choose **Neuron** or **Ganglion** and click on the profile. The first coordinate runs from the nose to the tail tip, the second from left to right across the local body width. Both run from 0 to 100%. The midline is always 50%. Show either colour gradient or both.
2. Drag the gene or edit its coordinates. For a ganglion, set the cell count, radius and internal wiring. Identical settings and seed reproduce the same group. To change one of the 49 fixed neurons, select it and add its gene. Its position stays fixed.
3. Under **Axons**, click **Add** and point to a target. The gene stores the bearing, length and target type. Zero degrees points to the nose and 90° points right. Length and search radius are percentages of body length. Set the contact limit, synapse type, weight and delay. One tick is 10 ms.
4. Select **Build network**. The first pass places cells and ganglia. The second finds the nearest matching targets within a circle around each axon tip. Moving a gene can change its connections. **No target** identifies missed targets. **Synthesis** shows the resulting connections and individual cells inside ganglia.
5. Click **Send to editor → Replace network** to replace the shared network and enable neural control. **Restore previous network** restores the last backed-up circuit and control mode.

**Variants.** Duplicating a gene offsets the copy. A copy of a fixed cell becomes a movable interneuron. Mutate a single gene or the entire genome at the chosen strength. For crossover, move the boundary along the body. The first parent supplies genes before the boundary and the second supplies the rest. The preview colours identify the parents. The child gets a separate library entry.

The browser saves the genome library automatically. To move a genome between devices or ports, export it as JSON and import it on the Genetics page. Editing the finished connectome leaves its genome unchanged.

## Population

Open **Genetics → Population**. The first visit creates one copy of the active genome and five mutants at 5% strength. Add individuals from other library entries or use **New population** beside the source genome to start over.

New populations start with **Survival time**, a 300-second limit and maximum speed. For an existing setup, **Survival · 300 s** applies the new hunger, fatigue, recovery, threat count, speed and respawn defaults to the shared tank and selects this objective. The button is disabled when these settings already match. Food, tank dimensions, scenario and trial speed stay as configured.

1. Choose **Food collected** and a time window or **Survival time** and a time cap. Death ends either trial early. Only actual meals count.
2. For a quick food test, try Rhythm and touch, scenario 454, 10 seconds and **Maximum**. With default tank settings, the starter swimmer encounters food along its path. Shuffle the scenario to test the leaders in different layouts.
3. Use **Test all**, run one card or select a subset. Two independent trials run in parallel. Each uses the tank settings captured at launch, identical initial conditions and the individual's own neural circuit. Manually placed points and live currents stay in the main tank. Changing conditions excludes older scores from comparison.
4. Select two individuals and click **Cross**. Selection order determines which parent supplies the head and tail genes and colours. Markings indicate ancestry and have no effect on swimming. Clone at zero mutation strength for an exact copy. To run an individual in the tank, click the DNA icon on its card, then choose **Build network → Send to editor → Replace network**. The circuit carries the individual's colours and markings into the tank.
5. After evaluation, advance one cycle with **Next cycle** or enable **Auto selection** and click **Start selection**. The strongest individuals survive. Parents come from the top half of the ranking, with ties broken at random. Automatic selection tests new offspring immediately.

The header reports mean trial duration in seconds. The lifespan setting targets average residence in selection cycles. With three cycles and two births per cycle the population tends towards six, retaining up to four survivors and adding two offspring. Reducing the target can shrink an existing group.

Speed changes the pace of computation. Maximum runs the same physics and neural ticks without waiting for rendering. The local server uses Node.js worker threads and the static build uses Web Workers. Keep the page open. Switching to Genetics preserves running trials. The browser saves the population and completed scores. Reloading requires a manual restart of selection.

## Tank controls

A fresh session starts with still water in a 200 × 100 cm tank, viscosity 0.02 cm²/s, tempo 1× and the Scents view with streamlines. The trail and both grids start hidden.

| Tool | How to use it |
| --- | --- |
| Body | Drag the head to move the swimmer. Drag the tail to bend it while the head stays anchored. Release to let it relax. |
| Rotate | Drag in an arc or hold Shift while dragging the body. Moving and bending work on pause. |
| Finger | Hover the 10-pixel circle over the head to activate skin receptors. On a touchscreen, touch the head. Watch the spikes in the editor. Touch has no direct mechanical or health effect. |
| Flow | Drag through the water to impart momentum. Switch to Ink to see the dye each stroke deposits. Initial strength is 100% and the brush radius is 9.2 cm. |
| Pan | Right-drag, Space-drag, use the pan tool or move with two fingers. Zoom around the pointer from 35% to 2000%. **Fit tank** fits the tank. |

The button beside Pause toggles the settings panel. **Tank size and brush** changes tank dimensions (15–300 cm per side) and brush parameters. Resizing restarts the swim and preserves body length.

**Manual control** switches to a prescribed tail wave. It starts at 80°, 2.9 Hz and 10% left bias. Set amplitude or frequency to zero to disable the drive. The network keeps running and takes control again when you turn manual mode off. With 52° amplitude and 50% right bias, the target angles are 26° left and 78° right. **Center** restores equal amplitudes.

Speed measures centre-of-mass motion relative to the walls. **Trail** traces recent positions. Tempo ranges from 0.5× to 10× in steps of 0.5×. At 10× the machine must compute 600 physics steps per second of wall time. Actual speed depends on available processing power.

## Health, hunger and fatigue

The three gauges run on simulation time. While paused, manually placing a point or dragging the animal can still trigger contact.

- **Health** starts at 100%. A threat touching any part of the body costs 10 percentage points, with a one-second cooldown shared by all threats. Hunger and fatigue each cost 0.5 points per second while at 100%.
- **Hunger** rises by 1.5 points per second, reaching 100% after about 67 seconds. Food touching the snout up to the eyes clears hunger and restores 5 health points, capped at 100%. The tail can pass over food.
- **Fatigue** follows muscle activity. In manual mode, effort depends on amplitude and frequency. At the reference stroke of 52° and 2 Hz, fatigue rises by 0.4 points per second. It drops by 2 points per second at rest or while held.

Under **Hunger and fatigue**, adjust hunger and baseline fatigue growth from 0 to 10 points per second and recovery from 0 to 20. Reset restores initial readings and repopulates the tank.

## Food and threats

Points initially appear at random outside the body. The tank starts with eight food sources and replaces one missing source every two seconds. Set a maximum of 50 and a refill rate of up to three per second. A zero refill rate keeps eaten food from returning automatically.

The default four threats can be increased to 20. A threat within 4 cm pursues the animal for 3 seconds at 3.5 cm/s. A pulsing ring marks the chase. It then stops and relocates after 20 seconds. Idle threats also relocate. Speed, detection radius, pursuit duration and respawn time are independent.

Select **Food** or **Threat** below the tank and click to place a point. Click again to remove it. At capacity, a new placement moves an existing point of the same type. A zero count enables manual placement. Manually placed threats still chase and relocate. The bin clears all points and scent fields and preserves the gauges. Automatic replenishment resumes according to your settings.

## Scent and vision

Choose **Scents** in the tank header. Brighter green or red means a higher concentration of food or threat scent. Drag the Flow tool across a source to stretch the plume. Both fields undergo advection, diffusion and decay in every display mode. Moving or removing a source leaves a fading trail.

| Setting | Range | Default |
| --- | --- | --- |
| Scent strength | 0–300% | 300% |
| Scent diffusion | 0–10 cm²/s in 0.05 increments | 10 cm²/s |
| Scent contrast | 1–10× | 10× |

Each side of the snout samples both concentrations by interpolating between four neighbouring fluid cells. For concentration C, the response in percent is `100 × C / (C + 0.12)`. Contrast amplifies the difference for each pair independently, preserving its mean. Equal readings remain equal. Gain tapers near 0% and 100%. Changing contrast affects the receptors even on pause and leaves the field colours intact.

Switch between water, ink, speed, vorticity, pressure and scent in **Simulation**. Pressure is relative to the grid mean, with a scale adapted to the current spread. Enable the triangular body mesh on pause to inspect the shape.

Water rendering resolution ranges from 50% to 300%. For a 200 × 100 cm tank in WebGL 2 this gives 432 × 216 to 2592 × 1296 pixels. The initial setting is 300%. Changing the resolution of the water and ink textures leaves the physics grid unchanged.

## Model

The body is one mesh of 64 vertices and 62 triangles along a constant-length centreline. Two bending modes form a travelling wave. A third allows passive bending and changes the mean tail position during turns. A fourth lets the tip flex against a wall. Compliance increases towards the tip. Springs and damping return the tail towards its muscle-driven shape when a load is released. See [tadpole swimming kinematics](https://pubmed.ncbi.nlm.nih.gov/9319105/).

[Stable Fluids](https://graphics.cs.cmu.edu/nsp/course/15-464/Spring11/papers/StamFluidforGames.pdf) advances velocity advection, viscous diffusion and pressure projection on a rectangular grid with closed walls at 60 Hz. At the body boundary, the difference between surface and water velocities produces normal and tangential impulses. Equal and opposite impulses act on the swimmer. This exchange produces thrust.

This is a two-dimensional approximation with a slightly permeable numerical boundary. The amplitude sets the target tangent angle at the tail tip. Elasticity and fluid loads determine the actual motion. Wake accuracy depends on how many grid cells span the tail. Predicting the speed of a particular species would require calibration against measurements.

Node.js runs the network at 100 Hz and physics at 60 Hz. The tank receives fluid fields, mesh vertices and sensor readings. Water rendering uses WebGL 2 or Canvas 2D. The editor is adapted from spiking-bug. The JavaScript LIF engine uses sparse outgoing connections and a ring buffer for delayed currents.

## Hosting

Run `npm ci` and `npm run build`. Keep `server.js`, `lab-server.js`, `package.json`, `src/` and `dist/` on the Node.js host. Start with `npm start`. The server reads `HOST` and `PORT` and defaults to all interfaces on port 4173. Active sessions live in process memory. Allow for the bandwidth of the binary fluid fields.

For static hosting, serve the contents of `dist/`. If the missing API route responds with 404, 405 or 501, a shared module worker runs the calculations in the browser. This requires SharedWorker support.

Run the simulation and network tests with `npm test`.
