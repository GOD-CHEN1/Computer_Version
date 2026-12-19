import { names } from "./scenery.mjs";

const ideas = {
  calm: ["放松", "湖面开阔，远山的颜色柔和。", "lake", "hills"],
  focus: ["专注", "林间小路有清晰的方向，画面色彩统一。", "forest", "fog"],
  warmth: ["暖意", "暖色的光线，让画面多一点温度。", "room", "sunset"],
  rest: ["休息", "低亮度的夜景，适合想把光线调暗的时候。", "night", "urban"],
};

export function preference(text) {
  if (!text || /不想|不要|别换|不需要|不用|不喜欢|不太想/.test(text)) return null;
  if (/想睡|想休息|想歇|准备睡|暗一点|想看星/.test(text)) return "rest";
  if (/想专注|想集中|想学习|想复习|需要专注/.test(text)) return "focus";
  if (/暖一点|想晒太阳|想要温暖|想看夕阳|想要暖/.test(text)) return "warmth";
  if (/想放松|想静一静|安静一点|想看湖|想平静|想喘口气/.test(text)) return "calm";
  return null;
}

export function bindListening(stage, changePhoto) {
  const suggest = document.querySelector("#scene-suggest");
  const entry = document.createElement("button");
  entry.type = "button";
  entry.className = "mood-entry";
  entry.setAttribute("aria-haspopup", "dialog");
  stage.append(entry);
  const panel = document.createElement("dialog");
  panel.className = "mood-panel";
  panel.setAttribute("aria-labelledby", "mood-title");
  panel.innerHTML = `<div class="mood-photo"><img alt=""><strong></strong></div>
    <div class="mood-body"><h2 id="mood-title">想要怎样的氛围？</h2>
    <div class="mood-options" role="group" aria-label="选择氛围"></div>
    <p></p><div class="mood-footer"><button type="button">暂不更换</button>
    <button type="button">换成这张</button></div></div>`;
  document.body.append(panel);
  let hint, chosen, photo;
  const options = panel.querySelector(".mood-options");
  function choose(key) {
    chosen = key;
    const [, detail, primary, alternate] = ideas[key];
    photo = stage.querySelector(".scenery-layer")?.dataset.kind === primary ? alternate : primary;
    panel.querySelector("img").src = new URL("./photos/" + photo + ".jpg", import.meta.url).href;
    panel.querySelector("strong").textContent = names[photo];
    panel.querySelector("p").textContent = photo === "fog" ? "薄雾淡化了远处的细节，画面更简洁。" :
      photo === "hills" ? "云雾和远山留出了大片空白。" : detail;
    for (const button of options.children) button.setAttribute("aria-pressed", String(button.value === key));
  }
  for (const [key,[label]] of Object.entries(ideas)) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = label;
    button.value = key;
    button.onclick = () => choose(key);
    options.append(button);
  }
  function showHint(key) {
    hint = key;
    entry.textContent = hint ? "推荐 · " + ideas[hint][0] : "环境推荐";
  }
  showHint(null);
  suggest.onchange = () => showHint(null);
  entry.onclick = () => {
    choose(hint || chosen || (stage.dataset.period === "night" ? "rest" : "calm"));
    panel.showModal();
  };
  panel.onclose = () => showHint(null);
  panel.querySelector(".mood-footer button").onclick = () => panel.close();
  panel.querySelector(".mood-footer button:last-child").onclick = () => {
    panel.close();
    changePhoto(photo);
  };

  return {
    update(state) {
      if (state === "closing" && hint) showHint(null);
    },
    input(text) { if (suggest.checked && !panel.open) showHint(preference(text)); },
    reset() { showHint(null); chosen = null; if (panel.open) panel.close(); },
  };
}
