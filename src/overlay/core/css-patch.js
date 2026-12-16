export function buildCssPatch(pin) {
  if (!pin || typeof pin !== "object") return "";
  const selector = pin.selector || pin.targetSelector || "/* element */";
  const lines = [];

  if (Array.isArray(pin.changes) && pin.changes.length) {
    for (const ch of pin.changes) {
      const prop = ch.prop || ch.property;
      const val = ch.after ?? ch.to ?? ch.value;
      if (prop && val != null && String(val).trim() !== "") {
        lines.push(`  ${prop}: ${String(val).trim()};`);
      }
    }
  } else if (pin.edits && typeof pin.edits === "object") {
    for (const [prop, val] of Object.entries(pin.edits)) {
      if (prop === "__text__") continue;
      if (val != null && String(val).trim() !== "") {
        lines.push(`  ${prop}: ${String(val).trim()};`);
      }
    }
  }

  if (!lines.length) return "";
  const pseudo = pin.pseudo ? pin.pseudo : "";
  return `${selector}${pseudo} {\n${lines.join("\n")}\n}`;
}
