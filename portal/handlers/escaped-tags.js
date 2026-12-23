const restoreEscapedTags = (value) => {
  if (typeof value !== "string" || !value.includes("&lt;")) {
    return value;
  }
  return value
    .replace(/&lt;b&gt;/gi, "<b>")
    .replace(/&lt;\/b&gt;/gi, "</b>")
    .replace(/&lt;br\s*\/?&gt;/gi, "<br/>");
};

module.exports = { restoreEscapedTags };
