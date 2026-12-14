<p align="center"><b>English</b> · <a href="README.ru.md">Русский</a></p>

![OpenTadpole Fluid Lab — a tadpole swimming through swirling ink](docs/media/ink.webp)

# OpenTadpole · Fluid Lab

**[Run the simulation](https://belkinandrey.github.io/OpenTadpole-Web/)** · [Open the connectome editor](https://belkinandrey.github.io/OpenTadpole-Web/connectome.html)

**How does a tadpole find food using only the signals from its body?** OpenTadpole lets you wire a circuit, watch it bend a flexible tail and see how the resulting current changes the signals that reach the animal.

This is the web edition of [OPENTadpole](https://github.com/BelkinAndrey/OPENTadpole). The interface is in Russian. The [English guide](docs/guide.md) includes the names you’ll see on screen.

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

Open the URL printed by Vite. Choose **Коннектом** to open the editor. Keep both tabs on the same host and port to share pause, reset and simulation speed.

## First experiment

1. **Start with a steady swim.** The starter circuit has 52 neurons and 18 synapses. Open the editor and set the constant current of **Ритм** (Rhythm) to zero. Once the last impulses reach the muscles, the tail settles. Undo with Ctrl/Cmd+Z.
2. **Give the swimmer a goal.** Choose **Пример** (Example) in the editor to load the 72-neuron, 172-synapse foraging circuit. Switch to **Запахи** (Scents) in the tank. Place food a little to one side of the snout.
3. **Test a reflex.** Hold **Палец** (Finger) over the head. Sustained contact triggers a burst of reverse strokes and a turn. In the editor, pause and advance one 10 ms tick at a time to trace the response.

## Inside the simulation

| Component | What you can change |
| --- | --- |
| [Spiking network](src/neural/network.js) · 100 Hz | Wire excitatory, inhibitory and modulatory synapses. Group neurons into ganglia and connect them through diamond-shaped ports. |
| [Flexible body](src/sim/tadpole.js) · 6.4 cm | Drive eight muscle pairs through the network or set the tail frequency, amplitude and left/right balance by hand. |
| [Stable Fluids](src/sim/fluid.js) · 60 Hz | Adjust viscosity and scent diffusion. Add a current, then switch between water, ink, speed, vorticity, pressure and scent. |
| [Habitat](src/sim/habitat.js) | Set food replenishment, pursuit speed and recovery rates. Track health, hunger and fatigue. |

The browser saves your settings and connectome locally. Use **Экспорт** to keep a JSON copy before experimenting.

## Build and run

```sh
npm test
npm run build
npm start
```

Open the [tank](http://127.0.0.1:4173/) or [editor](http://127.0.0.1:4173/connectome.html). Node.js runs the physics and neural network. React displays the controls, and WebGL 2 or Canvas 2D renders the water.

[Read the full guide →](docs/guide.md)
