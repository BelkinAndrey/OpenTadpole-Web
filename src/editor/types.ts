export interface Neuron {
  rgb?: [number, number, number];
  id: string;
  label: string;
  kind: "sensor" | "motor" | "inter";
  x: number;
  y: number;
  threshold: number;
  leak: number;
  v_min: number;
  v_reset: number;
  refractory: number;
  noise_std: number;
  bias: number;
  reset_mode: "retain" | "reset";
  mod_tau_exc: number;
  mod_tau_inh: number;
  mod_gain_exc: number;
  mod_gain_inh: number;
  polarity: "mixed" | "exc" | "inh";
}
export interface Synapse {
  id: string;
  source: string;
  target: string;
  weight: number;
  delay: number;
  kind: "direct" | "mod_exc" | "mod_inh";
}
export interface Ganglion {
  rgb?: [number, number, number];
  connector_rgb?: [number, number, number];
  id: string;
  label: string;
  x: number;
  y: number;
  radius: number;
  members: string[];
}
export interface Topology {
  format_version: number;
  look?: { hue: number; accent: number; pattern: number };
  example?: "forager";
  task: string;
  neurons: Neuron[];
  synapses: Synapse[];
  ganglia: Ganglion[];
  groups: {
    id: string;
    label: string;
    x: number;
    y: number;
    w: number;
    h: number;
    color: string;
    comment: string;
  }[];
}
export { neuronDefaults, labels } from "../neural/anatomy.js"
