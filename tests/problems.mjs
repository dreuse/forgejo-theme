export function findProblems() {
  const problems = new Set();
  const root = document.documentElement;
  if (root.scrollWidth > root.clientWidth + 1) {
    const widest = [...document.querySelectorAll("body *")].filter((node) => node.getBoundingClientRect().right > root.clientWidth + 1).slice(-4);
    problems.add(`page is ${root.scrollWidth - root.clientWidth}px too wide: ${widest.map((node) => `${node.tagName.toLowerCase()}.${node.className}`).join(" > ")}`);
  }
  const canvas = Object.assign(document.createElement("canvas"), { width: 1, height: 1 }).getContext("2d", { willReadFrequently: true });
  const pixel = (...layers) => {
    canvas.clearRect(0, 0, 1, 1);
    for (const layer of layers) {
      canvas.fillStyle = layer;
      canvas.fillRect(0, 0, 1, 1);
    }
    return canvas.getImageData(0, 0, 1, 1).data;
  };
  const light = (rgb) => [0.2126, 0.7152, 0.0722].reduce((sum, weight, i) => {
    const part = rgb[i] / 255;
    return sum + weight * (part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4);
  }, 0);
  const layersOf = (node) => {
    const layers = [];
    for (let at = node; at; at = at.parentElement) {
      const { backgroundColor, backgroundImage } = getComputedStyle(at);
      const cover = backgroundImage.match(/^linear-gradient\((rgba?\([^)]*\)|color\([^)]*\))/)?.[1];
      layers.unshift(backgroundColor, ...(cover ? [cover] : []));
    }
    return layers;
  };
  for (const node of document.querySelectorAll("body *")) {
    const box = node.getBoundingClientRect();
    const text = [...node.childNodes].filter((child) => child.nodeType === 3).map((child) => child.textContent.trim()).join(" ").trim();
    if (!text || box.width < 2 || box.height < 2 || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (node.closest("[disabled], .disabled, .chroma, .CodeMirror, .cm-editor, script, style, option")) continue;
    const style = getComputedStyle(node);
    if (style.fontSize === "0px") continue;
    const layers = layersOf(node);
    const [back, front] = [light(pixel(...layers)), light(pixel(...layers, style.webkitTextFillColor))];
    const ratio = (Math.max(back, front) + 0.05) / (Math.min(back, front) + 0.05);
    if (ratio < 4.5) problems.add(`contrast ${ratio.toFixed(2)}: ${node.tagName.toLowerCase()}.${String(node.className).split(" ").join(".")} "${text.slice(0, 30)}"`);
  }
  const clipsAt = (node, box, axis) => {
    const [from, to, scroll, client, overflow] = axis === "x" ? ["left", "right", "scrollWidth", "clientWidth", "overflowX"] : ["top", "bottom", "scrollHeight", "clientHeight", "overflowY"];
    for (let at = node.parentElement; at && at !== root; at = at.parentElement) {
      const style = getComputedStyle(at);
      if (/auto|scroll/.test(style[overflow])) return false;
      const edge = at.getBoundingClientRect();
      if (/hidden|clip/.test(style[overflow]) && (box[to] > edge[to] + 2 || box[from] < edge[from] - 2)) return at;
      if (style.position === "fixed") return false;
    }
    return false;
  };
  const scrollersOf = (node) => {
    const found = [];
    for (let at = node.parentElement; at && at !== root && at !== document.body; at = at.parentElement) {
      const { overflowX, overflowY } = getComputedStyle(at);
      if (/auto|scroll/.test(overflowX + overflowY)) found.push(at.getBoundingClientRect());
    }
    return found;
  };
  const nameOf = (node) => `${node.tagName.toLowerCase()}.${String(node.className?.baseVal ?? node.className).trim().split(/\s+/).join(".")}`;
  for (const node of document.querySelectorAll("h1, h2, h3, h4, h5, .header, legend")) {
    if (!node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    for (const child of node.childNodes) {
      if (child.nodeType !== 3 || !child.textContent.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(child);
      for (const { left, right, top, bottom, width } of range.getClientRects()) {
        for (const x of [left + 3, left + width / 2, right - 3]) {
          const y = (top + bottom) / 2;
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
          const over = document.elementFromPoint(x, y);
          if (over && over !== node && !over.contains(node)) problems.add(`text covered by ${nameOf(over)}: "${child.textContent.trim().slice(0, 30)}"`);
        }
      }
    }
  }
  for (const node of document.querySelectorAll("a, button, input:not([type=hidden]), textarea, select, .ui.dropdown, .ui.message, h1, h2, h3, h4, label")) {
    const box = node.getBoundingClientRect();
    if (box.width < 4 || box.height < 4 || !node.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
    if (node.closest(".tippy-box, .CodeMirror, .cm-editor, .sr-only, .anchor, [aria-hidden=true]")) continue;
    const what = `${nameOf(node)} "${(node.innerText || node.placeholder || node.name || "").trim().slice(0, 30)}"`;
    const style = getComputedStyle(node);
    const clip = clipsAt(node, box, "x") || clipsAt(node, box, "y");
    if (clip && getComputedStyle(clip).textOverflow !== "ellipsis" && getComputedStyle(clip).webkitLineClamp === "none") problems.add(`cut off by ${nameOf(clip)}: ${what}`);
    if (node.matches("a, button, input, textarea, select") && style.pointerEvents !== "none" && !node.disabled) {
      const row = [...node.getClientRects()].find((rect) => rect.width > 4) ?? box;
      const right = clip ? Math.min(row.right, clip.getBoundingClientRect().right) : row.right;
      if (right - row.left < 6) continue;
      const y = row.top + row.height / 2;
      const views = scrollersOf(node);
      for (const x of [row.left + 3, (row.left + right) / 2, right - 3]) {
        if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
        if (views.some((view) => x < view.left + 2 || x > view.right - 2 || y < view.top + 2 || y > view.bottom - 2)) continue;
        const top = document.elementFromPoint(x, y);
        if (top && top !== clip && !node.contains(top) && !top.closest("label")?.contains(node) && !node.closest("label")?.contains(top)) {
          problems.add(`covered by ${nameOf(top)}: ${what}`);
          break;
        }
      }
    }
  }
  for (const card of document.querySelectorAll(".ui.card")) {
    const edge = card.getBoundingClientRect();
    for (const node of card.querySelectorAll("a, button, span, img")) {
      const { left, right, width } = node.getBoundingClientRect();
      if (width && node.checkVisibility({ visibilityProperty: true }) && (left < edge.left - 1 || right > edge.right + 1)) problems.add(`sticks out of its card: ${nameOf(node)}`);
    }
  }
  return [...problems];
}
