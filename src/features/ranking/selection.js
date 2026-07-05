function defaultItemKey(item) {
  return String(item?.symbol || "");
}

function defaultForced(item) {
  return Boolean(item?.forced);
}

function normalizedLimit(limit) {
  const value = Number(limit);
  return Number.isFinite(value) && value > 0 ? value : 0;
}

function selectLimitedItems(items = [], options = {}) {
  const limit = normalizedLimit(options.limit);
  const keyFn = options.keyFn || defaultItemKey;
  const forcedFn = options.forcedFn || defaultForced;
  const selected = [];
  const selectedKeys = new Set();
  for (const item of items) {
    const key = keyFn(item);
    if (!key || selectedKeys.has(key)) continue;
    if (selected.length < limit || forcedFn(item)) {
      selected.push(item);
      selectedKeys.add(key);
    }
  }
  const skipped = items.filter((item) => {
    const key = keyFn(item);
    return key && !selectedKeys.has(key) && !forcedFn(item);
  });
  return { selected, selectedKeys, skipped };
}

function selectDisplayRowsWithForced(rows = [], options = {}) {
  const limit = normalizedLimit(options.limit);
  const keyFn = options.keyFn || defaultItemKey;
  const forcedFn = options.forcedFn || defaultForced;
  const displayFn = options.displayFn || (() => true);
  const sortFn = options.sortFn || ((items) => items);
  const displayRows = rows.filter(displayFn);
  const selectedMap = new Map();
  for (const row of displayRows.slice(0, limit)) {
    const key = keyFn(row);
    if (key) selectedMap.set(key, row);
  }
  for (const row of rows.filter(forcedFn)) {
    const key = keyFn(row);
    if (key) selectedMap.set(key, row);
  }
  return {
    selected: sortFn([...selectedMap.values()]),
    selectedMap,
    displayRows
  };
}

module.exports = {
  selectLimitedItems,
  selectDisplayRowsWithForced
};
