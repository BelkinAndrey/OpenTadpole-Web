// Adapted from spiking-bug/packages/ui/editor.ts for the fixed tadpole anatomy.
import { fixed, noseY, profileLength } from "../neural/anatomy.js";
import { drawProfile } from "./profile.js";
import { t, displayName } from "../i18n.js";
import { Connection, escape, handle, toast, uid } from "./api";
import { Viewport, circle, type Point } from "./canvas";
import { field, input, select, onForm } from "./forms";
import {
  labels,
  neuronDefaults,
  type Neuron,
  type Synapse,
  type Ganglion,
  type Topology,
} from "./types";

type Frame = Topology["groups"][number];
type FrameHandle = "nw" | "n" | "ne" | "e" | "se" | "s" | "sw" | "w";
const frameHandles: [FrameHandle, number, number][] = [
  ["nw", 0, 0],
  ["n", 0.5, 0],
  ["ne", 1, 0],
  ["e", 1, 0.5],
  ["se", 1, 1],
  ["s", 0.5, 1],
  ["sw", 0, 1],
  ["w", 0, 0.5],
];
const frameCursors: Record<FrameHandle, string> = {
  nw: "nwse-resize",
  n: "ns-resize",
  ne: "nesw-resize",
  e: "ew-resize",
  se: "nwse-resize",
  s: "ns-resize",
  sw: "nesw-resize",
  w: "ew-resize",
};

// Ganglion ports are screen-space handles on a world-space circle.
const portRadius = 9;
const portOffset = 24;
const portHitRadius = 13;

export class EditorView {
  tool = "select";
  showLabels = true;
  tab = "inspect";
  selected = new Set<string>();
  selectedEdge?: string;
  selectedGanglion?: string;
  selectedFrame?: string;
  source?: string;
  private draft?: Synapse;
  private cursor?: Point;
  private frameColor?: { id: string; color: string };
  private projectionSource?: string;
  private projectionTarget?: string;
  nodes = new Map<string, Neuron>();
  private lanes = new Map<string, number>();
  groups = new Map<string, Ganglion>();
  private drag?: {
    start: Point;
    last: Point;
    pan: boolean;
    positions: Map<string, Point>;
    moved: boolean;
    group?: { id: string; x: number; y: number };
    frame?: { original: Frame; handle?: FrameHandle; revision: number };
    ganglia?: Map<string, Point>;
  };
  private clipboard?: { neurons: Neuron[]; synapses: Synapse[] };
  private undo: Topology[] = [];
  private flashes = new Map<string, number>();
  private counts = new Map<string, number>();
  private anchorLabels: { id: string; left: number; right: number; y: number }[] = [];
  private frameSession = 0;
  constructor(
    public api: Connection,
    public view: Viewport,
    public side: HTMLElement,
  ) {
    view.canvas.addEventListener("pointerdown", (e) => this.down(e));
    view.canvas.addEventListener("pointermove", (e) => this.move(e));
    view.canvas.addEventListener("pointerleave", () => { this.cursor = undefined; });
    view.canvas.addEventListener("pointerup", () => this.up());
    view.canvas.addEventListener("pointercancel", () => {
      this.cancelFrameDrag();
      this.drag = undefined;
      this.view.canvas.style.cursor = "default";
      handle(api.refresh());
    });
    document.addEventListener("keydown", (e) => {
      if ((e.target as HTMLElement).closest("input,select,textarea,dialog"))
        return;
      if ((e.metaKey || e.ctrlKey) && e.key === "c") {
        this.copy();
        e.preventDefault();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "v") {
        this.paste();
        e.preventDefault();
      }
      if ((e.metaKey || e.ctrlKey) && e.key === "z") {
        this.restore();
        e.preventDefault();
      }
      if (e.key === "Delete" || e.key === "Backspace") {
        this.remove();
        e.preventDefault();
      }
      if (e.key === "Escape") {
        this.cancelFrameDrag();
        this.source = undefined;
        this.selected.clear();
        this.selectedEdge = undefined;
        this.selectedGanglion = undefined;
        this.selectedFrame = undefined;
        this.setTool("select");
        this.renderSide();
      }
    });
  }
  resetDocument() {
    this.selected.clear();
    this.selectedEdge = undefined;
    this.selectedGanglion = undefined;
    this.selectedFrame = undefined;
    this.drag = undefined;
    this.clipboard = undefined;
    this.undo = [];
    this.flashes.clear();
    this.counts.clear();
    this.tab = "inspect";
    this.setTool("select");
    this.fit();
  }
  rebuild() {
    if (
      this.drag?.frame &&
      this.drag.frame.revision !== this.api.project.revision
    ) {
      this.drag = undefined;
      this.view.canvas.style.cursor = "default";
    }
    this.nodes = new Map(
      this.api.project.topology.neurons.map((n) => [n.id, n]),
    );
    this.groups = new Map(
      this.api.project.topology.ganglia.map((g) => [g.id, g]),
    );
    // Offset reciprocal and parallel synapses so both halves of an
    // inhibitory pair can be selected. Keep the dense graph sampling path.
    const edges = this.api.project.topology.synapses;
    this.lanes.clear();
    if (edges.length <= 15000) {
      const pairs = new Map<string, Synapse[]>();
      for (const edge of edges) {
        const { source: a, target: b } = edge;
        const key = a < b ? a + ">" + b : b + ">" + a;
        if (!pairs.has(key)) pairs.set(key, []);
        pairs.get(key)!.push(edge);
      }
      for (const pair of pairs.values()) {
        if (pair.length < 2) continue;
        pair.forEach((s, i) => this.lanes.set(s.id,
          (s.source < s.target ? 1 : -1) * (i - (pair.length - 1) / 2)));
      }
    }
    for (const id of this.selected)
      if (!this.nodes.has(id)) this.selected.delete(id);
  }
  region: "head" | "all" = "head";
  fit(region: "head" | "all" = "all") {
    this.region = region;
    if (region === "head") {
      const half = .13 * profileLength;
      this.view.fit(-half, noseY - .018 * profileLength, half * 2, .351 * profileLength);
      return;
    }
    const ns = this.api.project.topology.neurons;
    if (!ns.length) {
      this.view.fit(0, 0, 1000, 700);
      return;
    }
    let left = Infinity,
      top = Infinity,
      right = -Infinity,
      bottom = -Infinity;
    for (const n of ns) {
      left = Math.min(left, n.x);
      top = Math.min(top, n.y);
      right = Math.max(right, n.x);
      bottom = Math.max(bottom, n.y);
    }
    for (const g of this.groups.values()) {
      left = Math.min(left, g.x - g.radius);
      top = Math.min(top, g.y - g.radius);
      right = Math.max(right, g.x + g.radius);
      bottom = Math.max(bottom, g.y + g.radius);
    }
    top = Math.min(noseY, top);
    bottom = Math.max(noseY + profileLength, bottom);
    this.view.fit(left - 1000, top - 1800, right - left + 2000, bottom - top + 2900);
  }
  toolbar() {
    return [
      ["select", "↖", t("Выбрать / переместить")],
      ["pan", "↔", t("Панорама")],
      ["neuron", "⊕", t("Создать нейрон")],
      ["connect", "↗", t("Создать синапс")],
      ["ganglion", "◉", t("Нарисовать ганглий")],
      ["projection", "⇢", t("Связать ганглии")],
      ["box", "▣", t("Выделить область")],
      ["frame", "▱", t("Создать рамку")],
    ];
  }
  private updateToolHint() {
    document.getElementById("stage-hint")!.textContent = (
      {
        select: t(
          "Перетаскивание — переместить · Shift — добавить к выбору · ⌘C / ⌘V",
        ),
        pan: t("Перетаскивание — панорама · колесо — масштаб"),
        neuron: t("Щёлкните по полю, чтобы создать нейрон"),
        connect: t("Выберите источник и получателя · нейрон или порт ◇ справа от ганглия"),
        ganglion: t("От центра потяните до края будущего ганглия"),
        box: t("Выделите прямоугольную область"),
        frame: t("Нарисуйте рамку вокруг функциональной группы"),
        projection: t("Выберите ганглий-источник, затем ганглий-получатель"),
      } as Record<string, string>
    )[this.tool];
  }
  refreshLanguage() {
    this.updateToolHint();
    const scroll = this.side.scrollTop;
    // Keep unsaved inspector values when the user switches in another tab.
    const fields = this.side.querySelectorAll<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(
      "input, select, textarea",
    );
    this.renderSide();
    for (const field of fields) {
      if (field instanceof HTMLInputElement && field.dataset.original !== undefined &&
          field.value === field.defaultValue) continue;
      const key = field.name ? `[name="${field.name}"]` : field.id ? "#"+field.id : "";
      if (!key) continue;
      const next = this.side.querySelector<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>(key);
      if (next && next.value !== field.value) {
        next.value = field.value;
        next.dispatchEvent(new Event("input", { bubbles: true }));
      }
    }
    this.side.scrollTop = scroll;
  }
  setTool(tool: string) {
    this.tool = tool;
    this.source = undefined;
    this.draft = undefined;
    this.projectionSource = undefined;
    this.projectionTarget = undefined;
    document
      .querySelectorAll<HTMLElement>("[data-tool]")
      .forEach((b) => b.classList.toggle("active", b.dataset.tool === tool));
    this.view.canvas.style.cursor =
      tool === "pan" ? "grab" : tool === "select" ? "default" : "crosshair";
    this.updateToolHint();
    if (tool === "projection") this.tab = "inspect";
    if (this.api.project) this.renderSide();
  }
  async commit(
    topology: Topology,
    previous = structuredClone(this.api.project.topology),
  ) {
    await this.api.command("topology", topology);
    this.undo.push(previous);
    if (this.undo.length > 20) this.undo.shift();
  }
  async arrange() {
    const previous = structuredClone(this.api.project.topology);
    await this.api.command("layout");
    this.undo.push(previous);
    if (this.undo.length > 20) this.undo.shift();
    this.rebuild();
    this.fit();
    toast(t("Интернейроны разложены по связям"));
  }
  restore() {
    const topology = this.undo.pop();
    if (topology)
      handle(
        this.api
          .command("topology", topology)
          .then(() => toast(t("Предыдущее изменение восстановлено"))),
      );
  }
  copy() {
    const net = this.api.project.topology;
    this.clipboard = {
      neurons: structuredClone(
        net.neurons.filter((n) => this.selected.has(n.id) && !fixed.has(n.id)),
      ),
      synapses: structuredClone(
        net.synapses.filter(
          (s) => this.selected.has(s.source) && this.selected.has(s.target) && !fixed.has(s.source) && !fixed.has(s.target),
        ),
      ),
    };
    toast(t("Скопировано нейронов: {0}", this.clipboard.neurons.length));
  }
  paste() {
    if (!this.clipboard?.neurons.length) return;
    const net = structuredClone(this.api.project.topology),
      mapping = new Map(this.clipboard.neurons.map((n) => [n.id, uid("n")]));
    const ns = this.clipboard.neurons.map((n) => ({
      ...n,
      id: mapping.get(n.id)!,
      x: n.x + 50,
      y: n.y + 50,
    }));
    net.neurons.push(...ns);
    net.synapses.push(
      ...this.clipboard.synapses.map((s) => ({
        ...s,
        id: uid("s"),
        source: mapping.get(s.source)!,
        target: mapping.get(s.target)!,
      })),
    );
    this.selected = new Set(ns.map((n) => n.id));
    handle(this.commit(net));
  }
  remove() {
    if (!this.selectedEdge && !this.selectedGanglion && !this.selectedFrame) {
      if (!this.selected.size) return;
      if ([...this.selected].every(id => fixed.has(id))) {
        toast(t("Рецепторы и мотонейроны закреплены"));
        return;
      }
      for (const id of this.selected) if (fixed.has(id)) this.selected.delete(id);
    }
    const net = structuredClone(this.api.project.topology);
    if (this.selectedFrame) {
      net.groups = net.groups.filter((f) => f.id !== this.selectedFrame);
      this.selectedFrame = undefined;
      handle(this.commit(net));
      return;
    }
    if (this.selectedEdge) {
      net.synapses = net.synapses.filter((s) => s.id !== this.selectedEdge);
      this.selectedEdge = undefined;
      handle(this.commit(net));
      return;
    } else if (this.selectedGanglion) {
      const g = this.groups.get(this.selectedGanglion);
      if (g) for (const n of g.members) this.selected.add(n);
      net.ganglia = net.ganglia.filter((g) => g.id !== this.selectedGanglion);
    }
    net.neurons = net.neurons.filter((n) => !this.selected.has(n.id));
    net.ganglia = net.ganglia
      .map((g) => ({
        ...g,
        members: g.members.filter((n) => !this.selected.has(n)),
      }))
      .filter((g) => g.members.length);
    const ids = new Set([
      ...net.neurons.map((n) => n.id),
      ...net.ganglia.map((g) => g.id),
    ]);
    net.synapses = net.synapses.filter(
      (s) => ids.has(s.source) && ids.has(s.target),
    );
    this.selected.clear();
    this.selectedEdge = undefined;
    this.selectedGanglion = undefined;
    this.selectedFrame = undefined;
    handle(this.commit(net));
  }
  renderSide() {
    this.view.canvas.dataset.revision = String(this.api.project.revision);
    this.frameColor = undefined;
    this.side.scrollTop = 0;
    this.rebuild();
    this.side.innerHTML = `<div class="side-tabs">${[
      ["inspect", t("Инспектор")],
      ["build", t("Генератор")],
      ["list", t("Нейроны")],
    ]
      .map(
        ([id, t]) =>
          `<button data-tab="${id}" class="${this.tab === id ? "active" : ""}">${t}</button>`,
      )
      .join("")}</div><div id="side-content"></div>`;
    this.side.querySelectorAll<HTMLElement>("[data-tab]").forEach(
      (b) =>
        (b.onclick = () => {
          this.tab = b.dataset.tab!;
          if (this.tool === "projection" || this.draft) this.setTool("select");
          else this.renderSide();
        }),
    );
    const content = this.side.querySelector<HTMLElement>("#side-content")!;
    if (this.tool === "projection") {
      this.projectionForm(content);
      return;
    }
    if (this.draft && this.tool === "connect") {
      if (this.target(this.draft.source) && this.target(this.draft.target)) {
        this.synapseForm(content, this.draft, true);
        return;
      }
      this.draft = undefined;
      this.source = undefined;
    }
    if (this.tab === "build") {
      this.generator(content);
      return;
    }
    if (this.tab === "list") {
      content.innerHTML = `<div class="section"><h3>${t("Нервная система")}</h3><input id="neuron-search" class="search" placeholder="${t("Поиск по ID или имени")}" aria-label="${t("Поиск нейронов")}"><div class="list" id="neuron-list"></div><p class="help">${t("Показаны первые 200 совпадений. Выбор нейрона открывает параметры и центрирует поле.")}</p></div>`;
      const render = (q = "") => {
        const ns = this.api.project.topology.neurons
          .filter((n) =>
            (n.id + " " + n.label + " " + displayName(n.label)).toLowerCase().includes(q.toLowerCase()),
          )
          .slice(0, 200);
        content.querySelector("#neuron-list")!.innerHTML = ns
          .map(
            (n) =>
              `<button data-id="${escape(n.id)}"><span class="dot" style="background:${this.color(n)}"></span>${escape(displayName(n.label))}<small>${escape(n.id)}</small></button>`,
          )
          .join("");
        content.querySelectorAll<HTMLElement>("[data-id]").forEach(
          (b) =>
            (b.onclick = () => {
              this.selected = new Set([b.dataset.id!]);
              this.selectedEdge = undefined;
              this.selectedGanglion = undefined;
              this.selectedFrame = undefined;
              this.tab = "inspect";
              const n = this.nodes.get(b.dataset.id!)!;
              this.view.x = this.view.width / 2 - n.x * this.view.zoom;
              this.view.y = this.view.height / 2 - n.y * this.view.zoom;
              this.view.save();
              this.renderSide();
            }),
        );
      };
      render();
      content.querySelector<HTMLInputElement>("#neuron-search")!.oninput = (
        e,
      ) => render((e.target as HTMLInputElement).value);
      return;
    }
    const frame = this.api.project.topology.groups.find(
      (f) => f.id === this.selectedFrame,
    );
    if (frame) {
      const palette = [
        ["#657586", t("Серый")],
        ["#84bcca", t("Голубой")],
        ["#82a8ed", t("Синий")],
        ["#bba8ed", t("Фиолетовый")],
        ["#dc94b5", t("Розовый")],
        ["#e69586", t("Коралловый")],
        ["#e3ba7e", t("Золотой")],
        ["#bad881", t("Зелёный")],
      ];
      // Canvas accepts legacy CSS colors; normalize them for the native color input.
      const probe = document.createElement("canvas").getContext("2d")!;
      probe.fillStyle = "#657586";
      probe.fillStyle = frame.color;
      const pickerColor = /^#[0-9a-f]{6}$/i.test(probe.fillStyle)
        ? probe.fillStyle
        : "#657586";
      content.innerHTML = `<form id="frame-form" class="section"><h3>${t("Визуальная рамка")}</h3><div class="fields">${input("label", t("Название"), frame.label, true)}<div class="full frame-colors"><label>${t("Цвет")}<input name="color" type="color" value="${escape(pickerColor)}"></label><div class="frame-palette" role="group" aria-label="${t("Палитра")}">${palette.map(([color, label]) => `<button type="button" class="frame-swatch" data-color="${color}" style="--swatch:${color}" aria-label="${label}" title="${label}" aria-pressed="${color === pickerColor}"></button>`).join("")}</div></div><label class="full">${t("Комментарий")}<textarea name="comment">${escape(frame.comment)}</textarea></label></div><button class="primary wide">${t("Сохранить рамку")}</button><button type="button" class="wide danger" id="delete-frame">${t("Удалить только рамку")}</button><p class="help">${t("Тяните заголовок или границу, чтобы переместить рамку вместе с нейронами внутри. Ручки по краям меняют только размер рамки.")}</p></form>`;
      const colorInput = content.querySelector<HTMLInputElement>(
        'input[name="color"]',
      )!;
      const updateColor = () => {
        this.frameColor = { id: frame.id, color: colorInput.value };
        content
          .querySelectorAll<HTMLButtonElement>("[data-color]")
          .forEach((button) => {
            button.setAttribute(
              "aria-pressed",
              String(button.dataset.color === colorInput.value),
            );
          });
      };
      colorInput.oninput = updateColor;
      content
        .querySelectorAll<HTMLButtonElement>("[data-color]")
        .forEach((button) => {
          button.onclick = () => {
            colorInput.value = button.dataset.color!;
            updateColor();
          };
        });
      onForm(content, "frame-form", (v) => {
        if (!this.frameColor) v.color = frame.color;
        const net = structuredClone(this.api.project.topology);
        net.groups = net.groups.map((f) =>
          f.id === frame.id ? { ...f, ...v } : f,
        );
        handle(this.commit(net));
      });
      content.querySelector<HTMLElement>("#delete-frame")!.onclick = () =>
        this.remove();
      return;
    }
    const n = this.nodes.get([...this.selected][0]);
    const s = this.api.project.topology.synapses.find(
      (s) => s.id === this.selectedEdge,
    );
    const g = this.groups.get(this.selectedGanglion!);
    if (s) {
      this.synapseForm(content, s);
      return;
    }
    if (g) {
      content.innerHTML = `<div class="section"><h3>${t("Ганглий")}</h3><h2>${escape(displayName(g.label))}</h2><p class="mono subtle">${escape(g.id)}</p><div class="live-values">${g.members.length} ${t("нейронов · r =")} ${g.radius.toFixed(0)}</div><p class="help">${t("Ромб справа — порт ганглия. Входящий сигнал получают все участники. На выход поступают спайки каждого нейрона.")}</p><button class="wide primary" id="connect-port">◇ ${t("Создать связь от порта")}</button><button class="wide" id="select-members">${t("Выделить все нейроны")}</button><button class="wide" id="rename-group">${t("Переименовать")}</button><button class="wide danger" id="delete">${t("Удалить ганглий и его нейроны")}</button></div>`;
      this.connectionList(content, new Set([g.id]));
      content.insertAdjacentHTML(
        "beforeend",
        `<form id="ganglion-rgb" class="section"><h3>${t("Координаты развития")}</h3><p class="help">${t("RGB ганглия и порта принадлежат разным пространствам. Перемещение на холсте их не меняет.")}</p><div class="fields">${["rgb", "connector_rgb"].map((key) => ["R", "G", "B"].map((label, i) => field(key + "_" + i, (key === "rgb" ? t("Ганглий") : t("Порт")) + " · " + label, (key === "rgb" ? g.rgb : g.connector_rgb)?.[i] ?? 0, "any", 0, 1)).join("")).join("")}</div><button class="primary wide">${t("Сохранить координаты")}</button></form>`,
      );
      onForm(content, "ganglion-rgb", (v) => {
        const net = structuredClone(this.api.project.topology);
        const group = net.ganglia.find((item) => item.id === g.id)!;
        group.rgb = [v.rgb_0, v.rgb_1, v.rgb_2];
        group.connector_rgb = [
          v.connector_rgb_0,
          v.connector_rgb_1,
          v.connector_rgb_2,
        ];
        handle(this.commit(net));
      });
      content.querySelector<HTMLElement>("#connect-port")!.onclick = () => {
        this.setTool("connect");
        this.source = g.id;
        toast(t("Выберите нейрон или порт получателя"));
      };
      content.querySelector<HTMLElement>("#select-members")!.onclick = () => {
        this.selected = new Set(g.members);
        this.selectedGanglion = undefined;
        this.selectedFrame = undefined;
        this.renderSide();
      };
      content.querySelector<HTMLElement>("#rename-group")!.onclick = () => {
        const label = prompt(t("Название ганглия"), displayName(g.label));
        if (label && label !== displayName(g.label)) {
          const net = structuredClone(this.api.project.topology);
          net.ganglia.find((x) => x.id === g.id)!.label = label;
          handle(this.commit(net));
        }
      };
      content.querySelector<HTMLElement>("#delete")!.onclick = () =>
        this.remove();
      return;
    }
    if (n) {
      const bound = Object.entries(this.api.project.bindings).filter(([, id]) =>
        this.selected.has(id),
      );
      content.innerHTML = `<form id="neuron-form"><div class="section"><div class="row spread"><h3>${this.selected.size > 1 ? t("{0} нейронов", this.selected.size) : t("Нейрон")}</h3><span class="pill">LIF</span></div><p class="mono small subtle">${escape(n.id)}</p><div id="channel-live"></div><div class="live-values" id="neuron-live">V — · E — · I —</div><div class="fields">${this.selected.size === 1 ? input("label", t("Название"), n.label, true) : ""}${field("threshold", t("Порог"), n.threshold, 0.05, -10000, 10000)}${field("leak", t("Утечка / такт"), n.leak, 0.01, 0, 1)}${field("refractory", t("Рефрактерность, такты"), n.refractory, 1, 0, 10000)}${field("bias", t("Постоянный ток"), n.bias, 0.01, -100, 100)}${field("noise_std", t("Шум · σ / такт"), n.noise_std, 0.01, 0, 100)}${field("v_min", t("Нижняя граница V"), n.v_min, 0.1, -10000, 0)}${select("reset_mode", t("После спайка"), n.reset_mode, { retain: t("Сохранить потенциал"), reset: t("Сбросить потенциал в 0") }, true)}${select("polarity", t("Полярность исходящих связей"), n.polarity, { mixed: t("Любой знак"), exc: t("Только возбуждающие"), inh: t("Только тормозящие") }, true)}</div><p class="help">${t("Утечка и входящие токи действуют постоянно. Рефрактерный период запрещает только спайк. 1 такт = 10 мс.")}</p></div><div class="section"><h3>${t("Модуляция чувствительности")}</h3><div class="fields">${field("mod_tau_exc", t("Возврат E · τ, с"), n.mod_tau_exc, 0.1, 0.01, 3600)}${field("mod_tau_inh", t("Возврат I · τ, с"), n.mod_tau_inh, 0.1, 0.01, 3600)}${field("mod_gain_exc", t("Отклик E"), n.mod_gain_exc, 0.1, 0, 100)}${field("mod_gain_inh", t("Отклик I"), n.mod_gain_inh, 0.1, 0, 100)}</div><p class="help">${t("E — возбуждение, I — торможение. Коэффициенты возвращаются к 1 экспоненциально и ограничены диапазоном 0…10.")}</p><button class="primary wide">${this.selected.size > 1 ? t("Применить ко всем выбранным") : t("Применить параметры")}</button></div></form><div class="section"><h3>${t("Связь с окружением")}</h3>${bound.length ? bound.map(([c, id]) => `<p class="help">${displayName(labels[c])} → <span class="mono">${escape(id)}</span></p>`).join("") : `<p class="help">${t("Интернейрон. Получает ток через синапсы.")}</p>`}<div class="button-row"><button id="inject">${t("Импульс +2")}</button><button id="connect">${t("Связать ↗")}</button></div><div class="button-row"><button id="copy">${t("Копировать")}</button><button class="danger" id="delete">${t("Удалить")}</button></div></div>`;
      if (bound.length === this.selected.size) {
        content.querySelector<HTMLElement>("#copy")!.hidden = true;
        content.querySelector<HTMLElement>("#delete")!.hidden = true;
        content.querySelector(".pill")!.textContent = t("Закреплён · LIF");
      }
      this.connectionList(content, this.selected);
      onForm(content, "neuron-form", (v) => {
        const net = structuredClone(this.api.project.topology);
        net.neurons = net.neurons.map((n) =>
          this.selected.has(n.id) ? { ...n, ...v } : n,
        );
        handle(this.commit(net));
      });
      content.querySelector<HTMLElement>("#inject")!.onclick = () =>
        handle(
          this.api
            .command("inject", { id: n.id, current: 2 }, false)
            .then(() => toast(t("Импульс подан на следующий такт"))),
        );
      content.querySelector<HTMLElement>("#connect")!.onclick = () => {
        this.setTool("connect");
        this.source = n.id;
        toast(t("Выберите нейрон или порт получателя"));
      };
      content.querySelector<HTMLElement>("#copy")!.onclick = () => this.copy();
      content.querySelector<HTMLElement>("#delete")!.onclick = () =>
        this.remove();
      return;
    }
    content.innerHTML = `<div class="section"><h3>${t("Инспектор")}</h3><p class="empty">${t("Выберите нейрон, синапс или ганглий, чтобы увидеть параметры.")}</p><div class="button-row"><button id="new-neuron">${t("＋ Нейрон")}</button><button id="new-ganglion">${t("◉ Ганглий")}</button></div></div><div class="section"><h3>${t("Три вида связей")}</h3><p class="help"><span style="color:#bad881">━━</span> ${t("Прямая: положительный вес возбуждает, отрицательный тормозит.")}</p><p class="help"><span style="color:#bba8ed">┄┄</span> ${t("Модуляция E: изменяет чувствительность к возбуждению.")}</p><p class="help"><span style="color:#82bfd0">┄┄</span> ${t("Модуляция I: изменяет чувствительность к торможению.")}</p></div><div class="section"><h3>${t("Быстрые действия")}</h3><p class="help">${t("⌘ / Ctrl + C, V — копировать и вставить")}<br>${t("⌘ / Ctrl + Z — отменить изменение сети")}<br>${t("Delete — удалить выбранное")}<br>${t("Shift + щелчок — множественный выбор")}<br>${t("Средняя кнопка — панорама")}<br>${t("Колесо — масштаб под курсором")}</p><button class="wide" id="undo">${t("Отменить изменение сети")}</button></div>`;
    content.querySelector<HTMLElement>("#new-neuron")!.onclick = () =>
      this.setTool("neuron");
    content.querySelector<HTMLElement>("#new-ganglion")!.onclick = () => {
      this.tab = "build";
      this.renderSide();
    };
    content.querySelector<HTMLElement>("#undo")!.onclick = () => this.restore();
  }
  private endpointLabel(id: string) {
    const group = this.groups.get(id);
    return group ? `◇ ${displayName(group.label) || id}` : displayName(this.nodes.get(id)?.label) || id;
  }
  private connectionList(content: HTMLElement, endpoints: Set<string>) {
    const related = this.api.project.topology.synapses.filter(
      (s) => endpoints.has(s.source) || endpoints.has(s.target),
    );
    content.insertAdjacentHTML(
      "beforeend",
      `<div class="section"><h3>${t("Связи ·")} ${related.length}</h3><div class="list">${related
        .slice(0, 200)
        .map(
          (s) =>
            `<button data-edge="${escape(s.id)}" title="${escape(s.source)} → ${escape(s.target)}"><span>${escape(this.endpointLabel(s.source))} → ${escape(this.endpointLabel(s.target))}<br><small>${s.kind} · w ${s.weight} · ${s.delay * 10} ms</small></span></button>`,
        )
        .join(
          "",
        )}</div>${related.length > 200 ? `<p class="help">${t("Показаны первые 200 связей.")}</p>` : ""}</div>`,
    );
    content.querySelectorAll<HTMLElement>("[data-edge]").forEach(
      (b) =>
        (b.onclick = () => {
          this.selectedEdge = b.dataset.edge;
          this.source = undefined;
          this.selected.clear();
          this.selectedGanglion = undefined;
          this.renderSide();
        }),
    );
  }
  generator(content: HTMLElement, center?: Point, radius = 180) {
    const p =
      center ??
      this.view.world({ x: this.view.width / 2, y: this.view.height / 2 });
    content.innerHTML = `<form id="ganglion-form"><div class="section"><h3>${t("Создать ганглий")}</h3><div class="fields">${input("label", t("Название"), "Ганглий", true)}${field("count", t("Число нейронов"), 40, 1, 1, 8192)}${field("radius", t("Радиус области"), Math.round(radius), 1, 30, 250000)}${field("x", t("Центр X"), Math.round(p.x))}${field("y", t("Центр Y"), Math.round(p.y))}${field("density", t("Вероятность связи"), 0.08, 0.01, 0, 1)}${field("max_distance", t("Макс. расстояние · 0 = без лимита"), 0, "any", 0, 1500000)}${field("excitatory", t("Доля возбуждающих"), 0.8, 0.05, 0, 1)}${select("mode", t("Как распределить знаки"), "neurons", { neurons: t("Возбуждающие / тормозящие нейроны"), synapses: t("Случайный знак каждой связи") }, true)}${field("weight", t("Модуль веса"), 0.5, 0.05, 0, 100)}${field("delay", t("Задержка, такты"), 2, 1, 1, 256)}${field("seed", t("Seed генерации"), 42, 1, 0, 2147483647)}</div><p class="help">${t("Нейроны равномерно распределены по площади круга. Плотность — вероятность связи среди пар в пределах максимального расстояния; самосвязи исключены. 0 — без ограничения дальности. Лимит сети — 500 000 связей; до 8192 нейронов в сети.")}</p></div><div class="section"><h3>${t("Параметры новых нейронов")}</h3><div class="fields">${field("threshold", t("Порог"), 1, 0.05, 0.001, 10000)}${field("leak", t("Утечка / такт"), 0.08, 0.01, 0, 1)}${field("refractory", t("Рефрактерность"), 2, 1, 0, 10000)}${field("bias", t("Постоянный ток"), 0, 0.01, -100, 100)}${select("reset_mode", t("После спайка"), "retain", { retain: t("Сохранить потенциал"), reset: t("Сбросить в 0") }, true)}</div><button class="primary wide">${t("Сгенерировать ганглий")}</button><p class="help">${t("Ромб справа от круга — общий порт для входящих и исходящих синапсов.")}</p></div></form>`;
    onForm(content, "ganglion-form", (v) => {
      const { threshold, leak, refractory, bias, reset_mode, ...params } = v;
      const previous = structuredClone(this.api.project.topology);
      handle(
        this.api
          .command("ganglion", {
            ...params,
            id: uid("g"),
            neuron: { threshold, leak, refractory, bias, reset_mode },
          })
          .then(() => {
            this.undo.push(previous);
            this.tab = "inspect";
            this.selected.clear();
            this.selectedEdge = this.selectedFrame = undefined;
            this.selectedGanglion =
              this.api.project.topology.ganglia.at(-1)?.id;
            this.setTool("select");
            toast(t("Ганглий создан"));
          }),
      );
    });
  }
  synapseForm(content: HTMLElement, s: Synapse, isNew = false) {
    if (isNew) this.draft = s;
    content.innerHTML = `<form id="synapse-form" class="section"><h3>${isNew ? t("Новая связь") : t("Синапс")}</h3><div class="fields">${select("source", t("От нейрона / порта"), s.source, { ...Object.fromEntries([...this.nodes].map(([id, n]) => [id, `${displayName(n.label)} · ${id}`])), ...Object.fromEntries([...this.groups].map(([id, g]) => [id, `◇ ${displayName(g.label)} · ${id}`])) }, true)}${select("target", t("К нейрону / порту"), s.target, { ...Object.fromEntries([...this.nodes].map(([id, n]) => [id, `${displayName(n.label)} · ${id}`])), ...Object.fromEntries([...this.groups].map(([id, g]) => [id, t("◇ {0} · все {1}", displayName(g.label), g.members.length)])) }, true)}${select("kind", t("Действие"), s.kind, { direct: t("Прямое воздействие"), mod_exc: t("Модуляция возбуждения · E"), mod_inh: t("Модуляция торможения · I") }, true)}${field("weight", t("Вес со знаком"), s.weight, 0.05, -10000, 10000)}${field("delay", t("Задержка, такты"), s.delay, 1, 1, 256)}</div><p class="help">${t("Для модулирующей связи + увеличивает чувствительность, − уменьшает. Мембранный потенциал напрямую не меняется.")}</p><button class="primary wide">${isNew ? t("Создать связь") : t("Сохранить связь")}</button>${!isNew ? `<button type="button" class="wide danger" id="delete-edge">${t("Удалить связь")}</button>` : ""}</form>`;
    if (isNew)
      content
        .querySelector<HTMLFormElement>("#synapse-form")!
        .addEventListener("input", () => {
          const data = new FormData(
            content.querySelector<HTMLFormElement>("#synapse-form")!,
          );
          this.draft = {
            ...s,
            source: String(data.get("source")),
            target: String(data.get("target")),
            kind: data.get("kind") as Synapse["kind"],
            weight: Number(data.get("weight")),
            delay: Number(data.get("delay")),
          };
          this.source = this.draft.source;
        });
    onForm(content, "synapse-form", (v) => {
      const net = structuredClone(this.api.project.topology);
      const edge = { ...s, ...v };
      if (isNew) net.synapses.push(edge);
      else net.synapses = net.synapses.map((x) => (x.id === s.id ? edge : x));
      this.selectedEdge = s.id;
      handle(
        this.commit(net).then(() => {
          this.source = undefined;
          this.draft = undefined;
          if (isNew) this.setTool("connect");
          else this.renderSide();
        }),
      );
    });
    content
      .querySelector<HTMLElement>("#delete-edge")
      ?.addEventListener("click", () => this.remove());
  }
  ganglionAt(p: Point, boundaryOnly = false) {
    return (
      this.connector(p) ??
      [...this.groups.values()].reverse().find((g) => {
        const d = Math.hypot(g.x - p.x, g.y - p.y);
        const header =
          p.x >= g.x - g.radius &&
          p.x <= g.x + g.radius &&
          p.y >= g.y - g.radius - 28 / this.view.zoom &&
          p.y <= g.y - g.radius;
        return (
          header ||
          (boundaryOnly
            ? Math.abs(d - g.radius) < 10 / this.view.zoom
            : d <= g.radius)
        );
      })
    );
  }
  projectionForm(content: HTMLElement) {
    const options = {
      "": t("Выберите ганглий"),
      ...Object.fromEntries(
        [...this.groups.values()].map((g) => [
          g.id,
          t("{0} · {1} нейронов", displayName(g.label), g.members.length),
        ]),
      ),
    };
    content.innerHTML = `<form id="projection-form" class="section"><h3>${t("Связи между ганглиями")}</h3><div class="fields">${select("source", t("Источник"), this.projectionSource ?? "", options, true)}${select("source_polarity", t("Нейроны-источники"), "any", { any: t("Любые"), exc: t("Только возбуждающие"), inh: t("Только тормозящие") }, true)}${select("target", t("Получатель"), this.projectionTarget ?? "", options, true)}${select("target_polarity", t("Целевые нейроны"), "any", { any: t("Любые"), exc: t("Только возбуждающие"), inh: t("Только тормозящие") }, true)}${select("kind", t("Тип связей"), "direct", { direct: t("Прямые · знак по полярности"), mod_exc: t("Модуляция возбуждения · E"), mod_inh: t("Модуляция торможения · I") }, true)}${field("density", t("Вероятность связи"), 0.1, "any", 0, 1)}${field("weight", t("Вес"), 0.5, "any", -10000, 10000)}${field("delay", t("Задержка, такты"), 1, 1, 1, 256)}${field("seed", "Seed", 42, 1, 0, 2147483647)}${field("max_distance", t("Макс. расстояние · 0 = без лимита"), 0, "any", 0, 1500000)}</div><p class="help">${t("Связи направлены от выбранного типа нейронов первого ганглия к выбранному типу нейронов второго. Фильтры источников и получателей независимы. Нейроны со смешанной полярностью входят только в «Любые». Для прямых связей знак определяется полярностью источника, для mixed — знаком веса. Модуляция использует указанный знак. Существующие пары того же типа пропускаются.")}</p><button class="primary wide" ${this.groups.size < 2 ? "disabled" : ""}>${t("Сгенерировать связи")}</button><p class="help">${t("Выберите два круга на поле или укажите их здесь.")} ${this.groups.size < 2 ? t("Сначала создайте минимум два ганглия.") : ""}</p></form>`;
    for (const key of ["source", "target"])
      content.querySelector<HTMLSelectElement>(`[name="${key}"]`)!.onchange = (
        e,
      ) => {
        const value = (e.target as HTMLSelectElement).value;
        if (key === "source") this.projectionSource = value;
        else this.projectionTarget = value;
      };
    onForm(content, "projection-form", (v) => {
      const previous = structuredClone(this.api.project.topology);
      handle(
        this.api
          .command("connect_ganglia", { ...v, id: uid("projection") })
          .then((result) => {
            if (result.added_synapses) {
              this.undo.push(previous);
              if (this.undo.length > 20) this.undo.shift();
            }
            toast(t("Создано связей: {0}", result.added_synapses));
          }),
      );
    });
  }
  private get neuronRadius() {
    const z = this.view.zoom;
    return Math.max(12, Math.min(6.5, 2.5 + 240 * z) / z);
  }
  private displayNode(n: Neuron) {
    // At low zoom keep left and right selectable without shrinking either
    // circle or moving the anatomical positions stored in the network.
    if (n.kind !== "motor" && !(n.kind === "sensor" && n.id.startsWith("bend"))) return n;
    const gap = this.neuronRadius + 2 / this.view.zoom;
    return Math.abs(n.x) < gap ? { ...n, x: Math.sign(n.x) * gap } : n;
  }
  hit(p: Point) {
    let best = Math.max(13, 11 / this.view.zoom);
    let closest: Neuron | undefined;
    for (const n of this.nodes.values()) {
      const point = this.displayNode(n);
      const d = Math.hypot(point.x - p.x, point.y - p.y);
      if (d <= best) { best = d; closest = n; }
    }
    if (closest || !this.showLabels) return closest;
    // At overview scale the two sides of the tail can be just pixels apart.
    const label = this.anchorLabels.find(b =>
      p.x >= b.left && p.x <= b.right && Math.abs(p.y - b.y) <= 7 / this.view.zoom,
    );
    return label && this.nodes.get(label.id);
  }
  private port(g: Ganglion): Point {
    return { x: g.x + g.radius + portOffset / this.view.zoom, y: g.y };
  }
  connector(p: Point) {
    let best = portHitRadius / this.view.zoom;
    let closest: Ganglion | undefined;
    for (const g of this.groups.values()) {
      const port = this.port(g);
      const distance = Math.hypot(port.x - p.x, port.y - p.y);
      if (distance <= best) { best = distance; closest = g; }
    }
    return closest;
  }
  private segment(s: Synapse) {
    const a = this.target(s.source), b = this.target(s.target);
    if (!a || !b) return;
    const lane = this.lanes.get(s.id);
    if (!lane || s.source === s.target) return { a, b };
    const factor = lane * Math.min(this.neuronRadius, 7 / this.view.zoom) /
      Math.max(1, Math.hypot(b.x - a.x, b.y - a.y));
    const x = factor * (a.y - b.y), y = factor * (b.x - a.x);
    return { a: { x: a.x + x, y: a.y + y }, b: { x: b.x + x, y: b.y + y } };
  }
  edgeHit(p: Point) {
    let best = 7 / this.view.zoom, closest: Synapse | undefined;
    for (const s of this.api.project.topology.synapses) {
      const line = this.segment(s);
      if (!line) continue;
      const { a, b } = line;
      const dx = b.x - a.x,
        dy = b.y - a.y,
        l = dx * dx + dy * dy;
      const t = l && Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / l));
      const loop = Math.max(18, 8 / this.view.zoom);
      const d = s.source === s.target
        ? Math.abs(Math.hypot(p.x - a.x, p.y - a.y + loop) - loop)
        : Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
      if (d < best) { best = d; closest = s; }
    }
    return closest;
  }
  target(id: string): Point | undefined {
    const g = this.groups.get(id);
    if (g) return this.port(g);
    const n = this.nodes.get(id);
    return n && this.displayNode(n);
  }
  cancelFrameDrag() {
    const d = this.drag;
    if (!d?.frame) return;
    if (d.frame.revision === this.api.project.revision) {
      const frame = this.api.project.topology.groups.find(
        (f) => f.id === d.frame!.original.id,
      );
      if (frame) Object.assign(frame, d.frame.original);
      for (const [id, p] of d.positions) Object.assign(this.nodes.get(id)!, p);
      for (const [id, p] of d.ganglia ?? [])
        Object.assign(this.groups.get(id)!, p);
    }
    this.drag = undefined;
    this.view.canvas.style.cursor = "default";
  }
  frameHandleAt(p: Point) {
    const frame = this.api.project.topology.groups.find(
      (f) => f.id === this.selectedFrame,
    );
    if (!frame) return;
    const handle = frameHandles.find(
      ([, x, y]) =>
        Math.abs(p.x - frame.x - x * frame.w) <= 8 / this.view.zoom &&
        Math.abs(p.y - frame.y - y * frame.h) <= 8 / this.view.zoom,
    );
    if (handle) return { frame, handle: handle[0] };
  }
  frameAt(p: Point) {
    const margin = 6 / this.view.zoom;
    return [...this.api.project.topology.groups]
      .reverse()
      .find(
        (f) =>
          p.x >= f.x - margin &&
          p.x <= f.x + f.w + margin &&
          p.y >= f.y - margin &&
          p.y <= f.y + f.h + margin &&
          (p.y <= f.y + Math.min(f.h, 28 / this.view.zoom) ||
            p.y >= f.y + f.h - margin ||
            p.x <= f.x + margin ||
            p.x >= f.x + f.w - margin),
      );
  }
  beginFrameDrag(frame: Frame, handle?: FrameHandle) {
    const d = this.drag!;
    this.selected.clear();
    this.selectedEdge = undefined;
    this.selectedGanglion = undefined;
    this.selectedFrame = frame.id;
    d.frame = {
      original: { ...frame },
      handle,
      revision: this.api.project.revision,
    };
    if (!handle) {
      for (const n of this.nodes.values()) {
        if (
          !fixed.has(n.id) && n.x >= frame.x &&
          n.x <= frame.x + frame.w &&
          n.y >= frame.y &&
          n.y <= frame.y + frame.h
        )
          d.positions.set(n.id, { x: n.x, y: n.y });
      }
      // Keep a ganglion's circle and connector aligned when every member moves.
      d.ganglia = new Map();
      for (const g of this.groups.values()) {
        if (g.members.length && g.members.every((id) => d.positions.has(id)))
          d.ganglia.set(g.id, { x: g.x, y: g.y });
      }
    }
    this.view.canvas.style.cursor = handle ? frameCursors[handle] : "grabbing";
    this.tab = "inspect";
    this.renderSide();
  }
  down(e: PointerEvent) {
    if (e.button !== 0 && e.button !== 1) return;
    this.view.canvas.setPointerCapture(e.pointerId);
    const p = this.view.point(e),
      hit = this.hit(p),
      connector = this.connector(p);
    this.drag = {
      start: p,
      last: p,
      pan: this.tool === "pan" || e.button === 1,
      positions: new Map(),
      moved: false,
    };
    if (this.drag.pan) return;
    if (this.tool === "projection") {
      this.drag = undefined;
      const g = this.ganglionAt(p);
      if (g) {
        if (!this.projectionSource || this.projectionTarget) {
          this.projectionSource = g.id;
          this.projectionTarget = undefined;
        } else if (g.id !== this.projectionSource) this.projectionTarget = g.id;
        else toast(t("Выберите другой ганглий"));
        this.renderSide();
      }
      return;
    }
    if (this.tool === "neuron") {
      const net = structuredClone(this.api.project.topology),
        n = { ...neuronDefaults, ...p, id: uid("n") };
      net.neurons.push(n);
      this.selected = new Set([n.id]);
      this.selectedEdge = undefined;
      this.selectedGanglion = undefined;
      this.selectedFrame = undefined;
      this.tab = "inspect";
      handle(this.commit(net));
      this.drag = undefined;
      return;
    }
    if (this.tool === "connect") {
      this.drag = undefined;
      if (!this.source) {
        if (connector || hit) {
          const endpoint = connector ?? hit!;
          this.source = endpoint.id;
          toast(t("Источник: {0}. Выберите получателя.", displayName(endpoint.label)));
        }
        return;
      }
      const target = connector?.id ?? hit?.id;
      if (target) {
        this.draft = undefined;
        this.tab = "inspect";
        this.selected.clear();
        this.selectedEdge = undefined;
        this.selectedGanglion = undefined;
        this.selectedFrame = undefined;
        this.renderSide();
        this.synapseForm(
          this.side.querySelector("#side-content")!,
          {
            id: uid("s"),
            source: this.source,
            target,
            kind: "direct",
            weight: this.nodes.get(this.source)?.polarity === "inh" ? -1 : 1,
            delay: 1,
          },
          true,
        );
      }
      return;
    }
    if (this.tool === "select") {
      const resize = this.frameHandleAt(p);
      const frame = resize?.frame ?? this.frameAt(p);
      if (frame && !connector) {
        this.beginFrameDrag(frame, resize?.handle);
        return;
      }
      this.selectedEdge = undefined;
      this.selectedGanglion = undefined;
      this.selectedFrame = undefined;
      const groupHandle = this.ganglionAt(p, true);
      if (hit && !groupHandle) {
        if (e.shiftKey) {
          if (this.selected.has(hit.id)) this.selected.delete(hit.id);
          else this.selected.add(hit.id);
        } else if (!this.selected.has(hit.id))
          this.selected = new Set([hit.id]);
        for (const id of this.selected) {
          if (fixed.has(id)) continue;
          const n = this.nodes.get(id)!;
          this.drag.positions.set(id, { x: n.x, y: n.y });
        }
      } else {
        this.selected.clear();
        const edge = this.edgeHit(p);
        if (groupHandle) this.selectedGanglion = groupHandle.id;
        else if (edge) this.selectedEdge = edge.id;
        else {
          const g = [...this.groups.values()].find(
            (g) => Math.hypot(g.x - p.x, g.y - p.y) < g.radius,
          );
          if (g) this.selectedGanglion = g.id;
          else {
            this.drag.pan = true;
          }
        }
      }
      if (this.selectedGanglion) {
        const g = this.groups.get(this.selectedGanglion)!;
        this.drag.group = { id: g.id, x: g.x, y: g.y };
        for (const id of g.members) {
          const n = this.nodes.get(id)!;
          this.drag.positions.set(id, { x: n.x, y: n.y });
        }
      }
      this.tab = "inspect";
      this.renderSide();
    }
  }
  move(e: PointerEvent) {
    this.cursor = this.view.point(e);
    if (!this.drag) {
      if (this.tool === "connect") {
        this.view.canvas.style.cursor = this.connector(this.cursor) ? "pointer" : "crosshair";
      }
      if (this.tool === "select") {
        const resize = this.frameHandleAt(this.cursor);
        this.view.canvas.style.cursor = resize
          ? frameCursors[resize.handle]
          : this.connector(this.cursor) || this.frameAt(this.cursor)
            ? "grab"
            : "default";
      }
      return;
    }
    const d = this.drag;
    if (
      !d.moved &&
      Math.hypot(this.cursor.x - d.start.x, this.cursor.y - d.start.y) *
        this.view.zoom <
        3
    )
      return;
    d.moved = true;
    if (d.pan) {
      this.view.x += e.movementX;
      this.view.y += e.movementY;
      return;
    }
    d.last = this.view.point(e);
    if (d.frame) {
      const f = this.api.project.topology.groups.find(
        (f) => f.id === d.frame!.original.id,
      )!;
      const original = d.frame.original;
      const dx = d.last.x - d.start.x,
        dy = d.last.y - d.start.y;
      const h = d.frame.handle;
      if (h) {
        // Anchor the opposite side and clamp rather than invert the rectangle.
        const min = 10;
        if (h.includes("w")) {
          f.w = Math.max(min, Math.min(1000000, original.w - dx));
          f.x = original.x + original.w - f.w;
        }
        if (h.includes("e"))
          f.w = Math.max(min, Math.min(1000000, original.w + dx));
        if (h.includes("n")) {
          f.h = Math.max(min, Math.min(1000000, original.h - dy));
          f.y = original.y + original.h - f.h;
        }
        if (h.includes("s"))
          f.h = Math.max(min, Math.min(1000000, original.h + dy));
      } else {
        f.x = original.x + dx;
        f.y = original.y + dy;
        for (const [id, p] of d.ganglia!) {
          const g = this.groups.get(id)!;
          g.x = p.x + dx;
          g.y = p.y + dy;
        }
      }
    }
    if (d.group) {
      const g = this.groups.get(d.group.id)!;
      g.x = d.group.x + d.last.x - d.start.x;
      g.y = d.group.y + d.last.y - d.start.y;
    }
    for (const [id, p] of d.positions) {
      const n = this.nodes.get(id)!;
      n.x = p.x + d.last.x - d.start.x;
      n.y = p.y + d.last.y - d.start.y;
    }
  }
  up() {
    const d = this.drag;
    this.drag = undefined;
    if (!d) return;
    if (d.frame) {
      this.view.canvas.style.cursor = "grab";
      if (!d.moved) return;
      const net = structuredClone(this.api.project.topology);
      const previous = structuredClone(net);
      previous.groups = previous.groups.map((f) =>
        f.id === d.frame!.original.id ? d.frame!.original : f,
      );
      for (const n of previous.neurons) {
        const p = d.positions.get(n.id);
        if (p) Object.assign(n, p);
      }
      for (const g of previous.ganglia) {
        const p = d.ganglia?.get(g.id);
        if (p) Object.assign(g, p);
      }
      handle(
        this.commit(net, previous).catch(async (error) => {
          await this.api.refresh();
          throw error;
        }),
      );
      return;
    }
    if (d.pan) {
      this.view.save();
      return;
    }
    if (this.tool === "ganglion") {
      this.tab = "build";
      this.renderSide();
      this.generator(
        this.side.querySelector("#side-content")!,
        d.start,
        Math.max(30, Math.hypot(d.last.x - d.start.x, d.last.y - d.start.y)),
      );
    }
    if (this.tool === "box") {
      this.selected = new Set(
        [...this.nodes.values()]
          .map(n => this.displayNode(n))
          .filter(
            (n) =>
              n.x >= Math.min(d.start.x, d.last.x) &&
              n.x <= Math.max(d.start.x, d.last.x) &&
              n.y >= Math.min(d.start.y, d.last.y) &&
              n.y <= Math.max(d.start.y, d.last.y),
          )
          .map((n) => n.id),
      );
      this.selectedEdge = undefined;
      this.selectedGanglion = undefined;
      this.selectedFrame = undefined;
      this.tab = "inspect";
      this.renderSide();
    }
    if (this.tool === "frame" && d.moved) {
      const net = structuredClone(this.api.project.topology);
      const frameId = uid("frame");
      net.groups.push({
        id: frameId,
        label: "Функциональная группа",
        comment: "",
        color: "#657586",
        x: Math.min(d.start.x, d.last.x),
        y: Math.min(d.start.y, d.last.y),
        w: Math.max(10, Math.abs(d.start.x - d.last.x)),
        h: Math.max(10, Math.abs(d.start.y - d.last.y)),
      });
      this.selectedFrame = frameId;
      this.selected.clear();
      this.selectedEdge = undefined;
      this.selectedGanglion = undefined;
      this.tab = "inspect";
      this.setTool("select");
      handle(this.commit(net));
    }
    if (d.positions.size && d.moved) {
      const net = this.api.project.topology;
      const previous = structuredClone(net);
      for (const n of previous.neurons) {
        const p = d.positions.get(n.id);
        if (p) Object.assign(n, p);
      }
      if (d.group) {
        const g = previous.ganglia.find(g => g.id === d.group!.id)!;
        Object.assign(g, d.group);
      }
      handle(this.commit(net, previous));
    }
  }
  color(n: Neuron) {
    if (n.id === "hunger" || n.id === "fatigue") return "#f09bc7";
    if (n.id.startsWith("food_")) return "#6ddd91";
    if (n.id.startsWith("threat_")) return "#ff7780";
    if (n.id.startsWith("bend")) return "#b09ff5";
    return n.kind === "sensor"
      ? "#84bcca"
      : n.kind === "motor"
        ? "#e3ba7e"
        : n.polarity === "inh"
          ? "#d88a85"
          : "#c5d995";
  }
  updateActivity() {
    const s = this.api.state;
    if (!s) return;
    if (s.version !== this.frameSession) {
      this.counts.clear();
      this.flashes.clear();
      this.frameSession = s.version;
    }
    const now = performance.now();
    s.activity.ids.forEach((id, i) => {
      const count = s.activity.counts[i];
      if (count > (this.counts.get(id) ?? count)) this.flashes.set(id, now);
      this.counts.set(id, count);
    });
    for (const g of this.groups.values()) {
      if (g.members.some(id => this.flashes.get(id) === now)) this.flashes.set(g.id, now);
    }
    const live = document.getElementById("neuron-live");
    if (live) {
      const id = [...this.selected][0];
      const i = s.activity.ids.indexOf(id);
      const signal = s.inputs[id] ?? Math.min(1, s.tension[id] * 2.5);
      const channel = document.getElementById("channel-live");
      if (channel) channel.textContent = Number.isFinite(signal) ?
        (s.inputs[id] !== undefined ? t("Сигнал") : t("Сокращение")) + " " + (signal * 100).toFixed(1) + "%" : "";
      live.textContent =
        i >= 0
          ? `V ${s.activity.v[i].toFixed(3)} · E ${s.activity.exc[i].toFixed(2)} · I ${s.activity.inh[i].toFixed(2)}`
          : t("Нейрон вне выборки телеметрии");
    }
  }
  private drawPorts(now: number) {
    const { ctx: c, zoom } = this.view;
    const hover = this.cursor && !this.drag && ["select", "connect", "projection"].includes(this.tool)
      ? this.connector(this.cursor) : undefined;
    const r = portRadius / zoom;
    c.save();
    for (const g of this.groups.values()) {
      const { x, y } = this.port(g);
      if (!this.view.visible({ x, y })) continue;
      const pending = this.source === g.id || this.draft?.target === g.id;
      const focus = hover === g || this.selectedGanglion === g.id;
      const active = now - (this.flashes.get(g.id) ?? -1000) < 170;
      const color = pending ? "#f1d18a" : focus ? "#efffd9" : "#bade91";
      c.strokeStyle = color;
      c.lineWidth = (focus || pending ? 2 : 1.5) / zoom;
      c.beginPath();
      c.moveTo(g.x + g.radius, y);
      c.lineTo(x - r, y);
      c.stroke();
      c.beginPath();
      c.moveTo(x, y - r);
      c.lineTo(x + r, y);
      c.lineTo(x, y + r);
      c.lineTo(x - r, y);
      c.closePath();
      c.fillStyle = active ? "#bade91" : focus ? "#435d3b" : "#1c3229";
      c.fill();
      c.stroke();
      circle(c, x, y, 2.5 / zoom, active ? "#1c3229" : color);
    }
    if (hover) {
      const { x, y } = this.port(hover);
      const label = t("Порт · {0}", displayName(hover.label));
      c.font = `500 ${11 / zoom}px system-ui, sans-serif`;
      c.lineWidth = 4 / zoom;
      c.strokeStyle = "#10171b";
      c.fillStyle = "#e5f5ce";
      c.strokeText(label, x + 12 / zoom, y - 10 / zoom);
      c.fillText(label, x + 12 / zoom, y - 10 / zoom);
    }
    c.restore();
  }
  private drawPreview(a: Point, b: Point) {
    const c = this.view.ctx,
      z = this.view.zoom;
    c.save();
    c.strokeStyle = "#f1d18a";
    c.fillStyle = "#f1d18a";
    c.lineWidth = 2 / z;
    c.setLineDash([8 / z, 5 / z]);
    c.beginPath();
    const loop = Math.max(18, 8 / z);
    if (a.x === b.x && a.y === b.y) c.arc(a.x, a.y - loop, loop, 0, Math.PI * 2);
    else {
      c.moveTo(a.x, a.y);
      c.lineTo(b.x, b.y);
    }
    c.stroke();
    c.setLineDash([]);
    const angle = Math.atan2(b.y - a.y, b.x - a.x),
      offset = Math.max(17, 10 / z),
      x = b.x - Math.cos(angle) * offset,
      y = b.y - Math.sin(angle) * offset;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(
      x - (Math.cos(angle - 0.5) * 10) / z,
      y - (Math.sin(angle - 0.5) * 10) / z,
    );
    c.lineTo(
      x - (Math.cos(angle + 0.5) * 10) / z,
      y - (Math.sin(angle + 0.5) * 10) / z,
    );
    c.closePath();
    c.fill();
    c.restore();
  }
  draw() {
    const v = this.view,
      c = v.ctx,
      net = this.api.project.topology;
    v.begin();
    v.grid();
    drawProfile(c, v.zoom);
    const now = performance.now();
    for (const f of net.groups) {
      const color =
        this.frameColor?.id === f.id ? this.frameColor.color : f.color;
      c.fillStyle = color;
      c.globalAlpha = 0.06;
      c.fillRect(f.x, f.y, f.w, f.h);
      c.globalAlpha = 1;
      c.strokeStyle = color;
      c.strokeRect(f.x, f.y, f.w, f.h);
      c.fillStyle = color;
      c.font = `${11 / v.zoom}px system-ui, sans-serif`;
      c.fillText(displayName(f.label), f.x + 10, f.y + 20 / v.zoom);
    }
    for (const g of net.ganglia) {
      c.beginPath();
      c.arc(g.x, g.y, g.radius, 0, Math.PI * 2);
      c.fillStyle = this.selectedGanglion === g.id ? "#c3d88913" : "#c3d88907";
      c.fill();
      c.strokeStyle = this.selectedGanglion === g.id ? "#d0e998" : "#657c5770";
      c.setLineDash([7 / v.zoom, 5 / v.zoom]);
      c.stroke();
      c.setLineDash([]);
      c.fillStyle = "#b9cda2";
      c.font = `${11 / v.zoom}px system-ui, sans-serif`;
      c.fillText(
        `${displayName(g.label)} / ${g.members.length}`,
        g.x - g.radius * 0.65,
        g.y - g.radius - 12 / v.zoom,
      );
    }
    const edges = net.synapses;
    const stride = edges.length > 15000 ? Math.ceil(edges.length / 15000) : 1;
    const lower = v.world({x: -30, y: -30}), upper = v.world({x:v.width + 30, y:v.height + 30});
    for (let i = 0; i < edges.length; i += stride) {
      const s = edges[i], line = this.segment(s);
      if (!line) continue;
      const { a, b } = line;
      if (Math.max(a.x,b.x) < lower.x || Math.min(a.x,b.x) > upper.x ||
          Math.max(a.y,b.y) < lower.y || Math.min(a.y,b.y) > upper.y) continue;
      const active = now - (this.flashes.get(s.source) ?? -1000) < 170;
      const selected = s.id === this.selectedEdge;
      const color =
        s.kind === "mod_exc"
          ? "#bba8ed"
          : s.kind === "mod_inh"
            ? "#82bfd0"
            : s.weight < 0
              ? "#cf817c"
              : "#91ac73";
      c.strokeStyle = selected ? "#f0edc3" : color;
      c.globalAlpha = selected
        ? 1
        : active
          ? 0.8
          : net.synapses.length > 1500
            ? 0.13
            : 0.65;
      c.lineWidth = (selected ? 2 : 1) / v.zoom;
      c.setLineDash(s.kind === "direct" ? [] : [5 / v.zoom, 5 / v.zoom]);
      c.beginPath();
      c.moveTo(a.x, a.y);
      const loop = Math.max(18, 8 / v.zoom);
      if (s.source === s.target) c.arc(a.x, a.y - loop, loop, Math.PI / 2, 2.5 * Math.PI);
      else c.lineTo(b.x, b.y);
      c.stroke();
      c.setLineDash([]);
      if (s.source !== s.target && (v.zoom > 0.08 || selected || this.groups.has(s.target) || this.groups.has(s.source) || (this.lanes.has(s.id) && v.zoom > .012))) {
        const angle = Math.atan2(b.y - a.y, b.x - a.x),
          offset = this.groups.has(s.target) ? (portRadius + 1) / v.zoom : Math.max(17, 8 / v.zoom),
          x = b.x - Math.cos(angle) * offset,
          y = b.y - Math.sin(angle) * offset;
        c.beginPath();
        c.moveTo(x, y);
        c.lineTo(
          x - (Math.cos(angle - 0.5) * 7) / v.zoom,
          y - (Math.sin(angle - 0.5) * 7) / v.zoom,
        );
        c.lineTo(
          x - (Math.cos(angle + 0.5) * 7) / v.zoom,
          y - (Math.sin(angle + 0.5) * 7) / v.zoom,
        );
        c.closePath();
        c.fillStyle = color;
        c.fill();
      }
    }
    c.globalAlpha = 1;
    c.lineWidth = 1.2 / v.zoom;
    this.anchorLabels.length = 0;
    const r = this.neuronRadius;
    for (const cell of net.neurons) {
      const n = this.displayNode(cell);
      if (!v.visible(n)) continue;
      const selected = this.selected.has(n.id);
      const active = now - (this.flashes.get(n.id) ?? -1000) < 140;
      const color = this.color(n);
      const anchored = fixed.has(n.id);
      if (selected) circle(c, n.x, n.y, r + 4 / v.zoom, "#d9eba219", "#e4f0be");
      if (active) circle(c, n.x, n.y, r + 5 / v.zoom, "#d8edaa28");
      circle(
        c,
        n.x,
        n.y,
        r,
        active ? color : "#1b2924",
        color,
      );
      if (n.polarity === "inh") {
        c.strokeStyle = color;
        c.beginPath();
        c.moveTo(n.x - r * .5, n.y);
        c.lineTo(n.x + r * .5, n.y);
        c.stroke();
      } else if (n.kind === "motor") {
        circle(c, n.x, n.y, r * .38, color);
      } else if (n.kind === "sensor") {
        circle(c, n.x, n.y, r * .28, color);
      }
      const showLabel = anchored
        ? v.zoom >= .0028
        : v.zoom > .25 || (v.zoom >= .012 && net.neurons.length < 80);
      if (this.showLabels && (selected || showLabel)) {
        const dir = n.x < 0 ? -1 : 1;
        const beside = anchored && n.id !== 'skin_nose';
        // Stagger alternating rows when fitting the whole tail on small screens.
        const compact = v.zoom < .0058;
        const outer = compact && beside && (n.kind === 'motor' || n.id.startsWith('skin'));
        const tx = beside ? n.x + dir * (r + (outer ? 60 : 6) / v.zoom) : n.x;
        let ty = beside ? n.y + 3.5 / v.zoom : n.y + r + 13 / v.zoom;
        if (n.id === 'skin_nose') ty = n.y - r - 6 / v.zoom;
        if (n.id.startsWith('threat_') && v.zoom < .016) ty += (compact ? 5 : 7) / v.zoom;
        if (outer) {
          c.strokeStyle = '#50616b';
          c.beginPath();
          c.moveTo(n.x + dir * (r + 2 / v.zoom), n.y);
          c.lineTo(tx - dir * 4 / v.zoom, n.y);
          c.stroke();
        }
        c.fillStyle = selected ? "#fff" : "#c0d0d5";
        c.font = `500 ${(v.zoom > .52 ? 11 : 10) / v.zoom}px "Inter Variable", sans-serif`;
        c.textAlign = beside ? (dir > 0 ? 'left' : 'right') : 'center';
        c.strokeStyle = '#0c141c';
        c.lineWidth = 4 / v.zoom;
        const label = displayName(n.label);
        c.strokeText(label, tx, ty);
        c.fillText(label, tx, ty);
        if (anchored) {
          const width = c.measureText(label).width;
          const left = tx - (beside ? (dir > 0 ? 0 : width) : width / 2);
          this.anchorLabels.push({ id: n.id, left, right: left + width, y: ty - 3.5 / v.zoom });
        }
        c.lineWidth = 1.2 / v.zoom;
        c.textAlign = "left";
      }
    }
    if (this.tool === "connect" && this.source) {
      const a = this.target(this.draft?.source ?? this.source);
      const b = this.draft ? this.target(this.draft.target) : this.cursor;
      if (a && b) {
        this.drawPreview(a, b);
        if (this.draft) circle(c, b.x, b.y, this.groups.has(this.draft.target) ? portHitRadius / v.zoom : Math.max(19, 10 / v.zoom), "transparent", "#f1d18a");
      }
      document.getElementById("stage-hint")!.textContent = this.draft
        ? t(
            "Намечена связь: {0} → {1} · нажмите «Создать связь»",
            this.endpointLabel(this.draft.source),
            this.endpointLabel(this.draft.target),
          )
        : t("Выберите получателя связи");
      this.view.canvas.dataset.pendingTarget = this.draft?.target ?? "";
    } else this.view.canvas.dataset.pendingTarget = "";
    if (this.tool === "projection") {
      const a = this.groups.get(this.projectionSource ?? ""),
        b = this.groups.get(this.projectionTarget ?? "");
      if (a) circle(c, a.x, a.y, a.radius + 5, "transparent", "#f1d18a");
      if (b) circle(c, b.x, b.y, b.radius + 5, "transparent", "#f1d18a");
      if (a && (b || this.cursor)) this.drawPreview(a, b ?? this.cursor!);
    }
    this.drawPorts(now);
    if (this.source) {
      const n = this.target(this.source);
      if (n) circle(c, n.x, n.y, this.groups.has(this.source) ? portHitRadius / v.zoom : Math.max(23, 10 / v.zoom), "transparent", "#eee4ac");
    }
    if (this.drag && ["ganglion", "box", "frame"].includes(this.tool)) {
      const d = this.drag;
      c.strokeStyle = "#d6ed91";
      c.fillStyle = "#d6ed9112";
      if (this.tool === "ganglion") {
        c.beginPath();
        c.arc(
          d.start.x,
          d.start.y,
          Math.hypot(d.last.x - d.start.x, d.last.y - d.start.y),
          0,
          Math.PI * 2,
        );
        c.fill();
        c.stroke();
      } else {
        c.fillRect(
          d.start.x,
          d.start.y,
          d.last.x - d.start.x,
          d.last.y - d.start.y,
        );
        c.strokeRect(
          d.start.x,
          d.start.y,
          d.last.x - d.start.x,
          d.last.y - d.start.y,
        );
      }
    }
    // Draw handles above neurons and edges so every resize target stays visible.
    if (this.tool === "select") {
      const f = net.groups.find((f) => f.id === this.selectedFrame);
      if (f) {
        c.strokeStyle = "#d6ed91";
        c.setLineDash([4 / v.zoom, 4 / v.zoom]);
        c.strokeRect(
          f.x - 3 / v.zoom,
          f.y - 3 / v.zoom,
          f.w + 6 / v.zoom,
          f.h + 6 / v.zoom,
        );
        c.setLineDash([]);
        for (const [, x, y] of frameHandles)
          circle(
            c,
            f.x + x * f.w,
            f.y + y * f.h,
            4.5 / v.zoom,
            "#15221d",
            "#d6ed91",
          );
      }
    }
    document.getElementById("sampling")!.textContent =
      stride > 1
        ? t("Показана 1 из {0} связей", stride)
        : this.api.state?.activity.sampled
          ? t("Активность: первые 2 000 нейронов")
          : "";
  }
}
