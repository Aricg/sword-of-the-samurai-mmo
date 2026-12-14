import { defaults, type EnemyTuning } from "./tuning.ts";

const controls: Record<keyof EnemyTuning, [string, number, number, string]> = {
  minIsolation: ["Isolation threshold", 0, 35, "How isolated a blue rank must be to request support. A lone rank scores 35."],
  minPressure: ["Enemy pressure", 0, 30, "Minimum pressure from nearby and surrounding red ranks."],
  maxMarch: ["Max support march", 10, 80, "Farthest a helper can move in one order."],
  spacing: ["Support spacing", 20, 80, "How far the helper should stop from its ally."],
  minGain: ["Min exposure gain", 0, 25, "Required drop in the isolated ally’s exposure."],
  minNet: ["Min net benefit", 0, 25, "Required gain after subtracting exposure increases elsewhere in blue’s army."],
  exposed: ["Target exposure", 20, 80, "Minimum exposure of a red rank to invite a charge."],
  margin: ["Charge advantage", 0, 30, "How much less exposed the blue charger must be than its target."],
  reach: ["Charge reach", 30, 150, "Farthest red target blue will charge."],
};
const storageKey = "opensamurai.enemyTuning";

export function tuningPanel(panel: HTMLElement) {
  const tuning = { ...defaults };
  const resets: (() => void)[] = [];
  let saved: Partial<EnemyTuning> = {};
  try {
    saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "{}") ?? {};
  } catch { /* Storage may be unavailable. The controls still work in memory. */ }

  const save = () => {
    try { sessionStorage.setItem(storageKey, JSON.stringify(tuning)); } catch { /* In memory only. */ }
  };
  for (const key of Object.keys(controls) as (keyof EnemyTuning)[]) {
    const [name, min, max, hint] = controls[key];
    const unit = key === "maxMarch" || key === "spacing" || key === "reach" ? " px" : "";
    const row = document.createElement("div");
    const label = document.createElement("label"), output = document.createElement("output");
    const input = document.createElement("input");
    row.title = hint;
    input.type = "range";
    input.id = label.htmlFor = "ai-" + key;
    input.name = key;
    input.min = String(min);
    input.max = String(max);
    input.defaultValue = String(defaults[key]);
    const value = saved[key];
    if (typeof value === "number" && Number.isInteger(value) && value >= min && value <= max) input.valueAsNumber = value;
    label.textContent = name;
    output.htmlFor.add(input.id);
    const update = () => {
      tuning[key] = input.valueAsNumber;
      output.value = input.value + unit;
      input.setAttribute("aria-valuetext", output.value);
      input.style.setProperty("--fill", (tuning[key] - min) * 100 / (max - min) + "%");
      output.classList.toggle("changed", tuning[key] !== defaults[key]);
    };
    update();
    input.oninput = () => {
      update();
      save();
    };
    resets.push(() => {
      input.value = input.defaultValue;
      update();
    });
    row.append(label, output, input);
    panel.querySelector(key === "exposed" || key === "margin" || key === "reach" ? "#charge" : "#support")!.append(row);
  }
  panel.querySelector<HTMLButtonElement>("#reset-tuning")!.onclick = () => {
    for (const reset of resets) reset();
    save();
  };
  panel.querySelector<HTMLButtonElement>("#export-tuning")!.onclick = () => {
    const link = document.createElement("a");
    link.download = "enemy-tuning.json";
    link.href = "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(tuning, null, 2));
    link.click();
  };
  // Let the browser handle slider keys without cycling or mirroring deployment.
  const localKey = (e: KeyboardEvent) => {
    if (e.key.startsWith("Arrow") || ["Home", "End", "PageUp", "PageDown", "Tab", " "].includes(e.key) ||
        (e.key === "Enter" && e.target instanceof HTMLButtonElement)) e.stopPropagation();
  };
  panel.addEventListener("keydown", localKey);
  panel.addEventListener("keyup", localKey);
  return tuning;
}
