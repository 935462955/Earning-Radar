async function mapLimit(items, limit, iteratee) {
  const output = new Array(items.length);
  let cursor = 0;

  async function worker() {
    while (cursor < items.length) {
      const index = cursor;
      cursor += 1;
      try {
        output[index] = await iteratee(items[index], index);
      } catch (error) {
        output[index] = { error: error.message, item: items[index] };
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return output;
}

module.exports = {
  mapLimit
};
