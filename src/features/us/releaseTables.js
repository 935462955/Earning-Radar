const { textFromHtmlFragment } = require("../../core/htmlText");

function rowNumberTokenToValue(token, scale = 1) {
  const raw = String(token || "").trim();
  if (!raw || raw === "--" || raw === "—") return null;
  const negative = raw.startsWith("(") && raw.endsWith(")");
  const number = Number(raw.replace(/[,$()%]/g, ""));
  if (!Number.isFinite(number)) return null;
  return (negative ? -number : number) * scale;
}

function numericValuesFromCellText(cellText) {
  const values = [];
  const pattern = /\(?\$?\d[\d,]*(?:\.\d+)?\)?/g;
  let match;
  while ((match = pattern.exec(cellText)) && values.length < 12) {
    const value = rowNumberTokenToValue(match[0]);
    if (value == null) continue;
    values.push(value);
  }
  return values;
}

function numericValuesFromCells(cells = []) {
  const labelIndex = cells.findIndex((cell) => /[A-Za-z]/.test(cell));
  const valueCells = cells.slice(labelIndex >= 0 ? labelIndex + 1 : 0);
  return valueCells.flatMap(numericValuesFromCellText).slice(0, 12);
}

function numericValuesFromRow(row) {
  if (Array.isArray(row?.cells) && row.cells.length > 1) {
    return numericValuesFromCells(row.cells);
  }
  return numericValuesFromCellText(typeof row === "string" ? row : row?.text || "");
}

function numericValuesAfterLabel(text, labelPattern, limit = 4) {
  const source = String(text || "");
  const flags = labelPattern.flags.replaceAll("g", "");
  const pattern = new RegExp(labelPattern.source, flags);
  const match = pattern.exec(source);
  if (!match) return [];
  let tail = source.slice(match.index + match[0].length);
  const values = [];
  const tokenPattern = /^\s*(\(?-?\d[\d,]*(?:\.\d+)?\)?\s*%?)/;
  while (values.length < limit) {
    const token = tail.match(tokenPattern);
    if (!token) break;
    const value = rowNumberTokenToValue(token[1]);
    if (value == null) break;
    values.push(value);
    tail = tail.slice(token[0].length);
  }
  return values;
}

function htmlTableRows(html) {
  return [...String(html || "").matchAll(/<tr[\s\S]*?<\/tr>/gi)]
    .map((match) => {
      const cells = [...match[0].matchAll(/<t[dh]\b[\s\S]*?<\/t[dh]>/gi)]
        .map((cell) => textFromHtmlFragment(cell[0]).replace(/\s+/g, " ").trim())
        .filter(Boolean);
      const text = (cells.length ? cells.join(" ") : textFromHtmlFragment(match[0]))
        .replace(/\s+/g, " ")
        .trim();
      return { text, cells };
    })
    .filter((row) => row.text);
}

function findFinancialRow(rows, labelPattern) {
  return rows.find((row) => labelPattern.test(row.text || row)) || "";
}

module.exports = {
  rowNumberTokenToValue,
  numericValuesFromCellText,
  numericValuesFromCells,
  numericValuesFromRow,
  numericValuesAfterLabel,
  htmlTableRows,
  findFinancialRow
};
