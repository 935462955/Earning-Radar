function sourceSet(...sources) {
  return [...new Set(sources.filter(Boolean))];
}

module.exports = {
  sourceSet
};
