function isStAshareName(name) {
  return /^S?\*?ST/i.test(String(name || "").trim());
}

function isAshareRow(row) {
  return (
    /\.(SH|SZ|BJ)$/.test(row.SECUCODE || "") &&
    row.SECURITY_TYPE !== "三板股" &&
    !isStAshareName(row.SECURITY_NAME_ABBR)
  );
}

module.exports = {
  isStAshareName,
  isAshareRow
};
