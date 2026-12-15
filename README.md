<p align="center"><b>English</b> · <a href="README.ru.md">Русский</a></p>

![OpenTadpole Fluid Lab — a tadpole swimming through swirling ink](docs/media/ink.webp)

# OpenTadpole · Fluid Lab

**[Run the simulation](https://belkinandrey.github.io/OpenTadpole-Web/)** · [Open the connectome editor](https://belkinandrey.github.io/OpenTadpole-Web/connectome.html) · [Genetics](https://belkinandrey.github.io/OpenTadpole-Web/genetics.html) · [Population](https://belkinandrey.github.io/OpenTadpole-Web/genetics.html#population)

**How does a tadpole find food using only the signals from its body?** OpenTadpole lets you wire a circuit, watch it bend a flexible tail and see how the resulting current changes the signals that reach the animal.

This is the web edition of [OPENTadpole](https://github.com/BelkinAndrey/OPENTadpole). The interface opens in English. Use **ENG / RU** in the top bar to switch languages. See the [English guide](docs/guide.md) for a walkthrough.

[Quick start](#quick-start) · [First experiment](#first-experiment) · [Connectome editor](docs/guide.md#editing-the-connectome) · [Physics](docs/guide.md#model) · [Hosting](docs/guide.md#hosting)

| 🟢 Following a scent | 🟣 Inside the connectome |
| :---: | :---: |
| ![The tadpole turns towards a green food source and eats it](docs/media/scent.gif) | ![Sensory neurons and interneurons firing during the same swim](docs/media/connectome.gif) |

Both views show the same **Food search** experiment. Green and red clouds trace the scents of food and threats. Watch the green dot disappear when the snout reaches it. On the right, each flash marks a neuron firing.

## Quick start

Install **Node.js 22.12+** and run

```sh
git clone https://github.com/BelkinAndrey/OpenTadpole-Web.git
cd OpenTadpole-Web
npm ci
npm run dev
```

Open the URL printed by Vite. Choose **Connectome** to open the editor. Keep both tabs on the same host and port to share pause, reset and simulation speed.

Open [**Genetics**](docs/guide.md#genetics) to grow a connectome from genes. Start with **Rhythm and touch**, move a ganglion on the body map and see which connections survive. The tank keeps its current circuit until you confirm the transfer.

Switch to [**Population**](docs/guide.md#population) to compare a genome with its mutants in accelerated trials, cross two individuals or run automatic selection.

## First experiment

1. **Start with a steady swim.** The starter circuit has 52 neurons and 18 synapses. Open the editor and set **Bias current** on the **Rhythm** neuron to zero. Once the last impulses reach the muscles, the tail settles. Undo with Ctrl/Cmd+Z.
2. **Give the swimmer a goal.** Choose **Example** in the editor to load the 72-neuron, 172-synapse foraging circuit. Switch to **Scents** in the tank. Place food a little to one side of the snout.
3. **Test a reflex.** Hold **Finger** over the head. Sustained contact triggers a burst of reverse strokes and a turn. In the editor, pause and advance one 10 ms tick at a time to trace the response.

## Can a tadpole survive 300 seconds?

Open [Population](https://belkinandrey.github.io/OpenTadpole-Web/genetics.html#population) and choose **Test all**. Your first group contains the original swimmer and five mutants. Fitness is the number of seconds survived. Each trial ends at zero health or at the time limit.

> Already have saved settings? Choose **Fitness → Survival · 300 s** to apply the new conditions to the shared tank. A disabled button means the settings already match.

Without food, hunger reaches its limit in about 67 seconds. Another 200 seconds at that limit costs all 100 health points, even at rest. Each meal clears hunger and restores 5 health points. Four threats pursue the swimmer at 3.5 cm/s. Sustained muscle activity can add fatigue damage to hunger damage.

![Six completed trials with two parents selected for crossover](docs/media/population-en.png)

The fastest death in this run came at **106.7 s**. The longest survivor reached **226.6 s**. All six faced the same food and threat layout. Shuffle the scenario and retest the leaders to see whether their advantage holds.

- Select two cards and choose **Cross**. The first parent supplies the head color and the second supplies the tail color.
- Click the DNA icon on a card, then choose **Build network → Send to editor → Replace network** to swim with that individual's circuit and markings.
- [How automatic selection works](docs/guide.md#population)

## Interface tour

### Tank

![Scent plumes, vital signs and swimming controls](docs/media/tank-en.png)

In **Scents**, green shows food and red shows threats. Choose **Food** below the tank and place a point beside the head. Compare the left and right readings under the tank. Drag with **Flow** to shift the plume. [Tank controls and zoom](docs/guide.md#tank-controls)

### Connectome

![The Food search circuit with a rhythm neuron selected and the activity chart visible](docs/media/editor-en.png)

Load **Example**, open **Neurons**, search for “Rhythm” and select a neuron. The inspector shows its potential and settings. The chart below tracks firing rate. Pause and advance one 10 ms tick to follow the signal. [Synapses, ganglia and ports](docs/guide.md#editing-the-connectome)

### Genetics

![Rhythm and touch genome overlaid on two coordinate gradients](docs/media/genetics-en.png)

Select a gene on the left, move it on the body map and set the target type and search radius on the right. **Plan** shows growth directions. **Synthesis** shows which connections formed. The tank keeps its circuit until you confirm the replacement. [Mutation and crossover](docs/guide.md#genetics)

## Inside the simulation

| Component | What you can change |
| --- | --- |
| [Spiking network](src/neural/network.js) · 100 Hz | Wire excitatory, inhibitory and modulatory synapses. Group neurons into ganglia and connect them through diamond-shaped ports. |
| [Flexible body](src/sim/tadpole.js) · 6.4 cm | Drive eight muscle pairs through the network or set the tail frequency, amplitude and left/right balance by hand. |
| [Stable Fluids](src/sim/fluid.js) · 60 Hz | Adjust viscosity and scent diffusion. Add a current, then switch between water, ink, speed, vorticity, pressure and scent. |
| [Habitat](src/sim/habitat.js) | Set food replenishment, pursuit speed and recovery rates. Track health, hunger and fatigue. |

The browser saves your settings and connectome locally. Use **Export** to keep a JSON copy before experimenting.

## Build and run

```sh
npm test
npm run build
npm start
```

Open the [tank](http://127.0.0.1:4173/) or [editor](http://127.0.0.1:4173/connectome.html). Node.js runs the physics and neural network. React displays the controls, and WebGL 2 or Canvas 2D renders the water.

[Read the full guide →](docs/guide.md)
