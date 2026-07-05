function emitProgress(progress, stage, message, detail = {}) {
  if (typeof progress === "function") progress({ stage, message, detail });
}

module.exports = {
  emitProgress
};
