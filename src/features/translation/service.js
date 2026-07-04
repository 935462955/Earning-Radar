const { TRANSLATION_TTL } = require("../../config/serviceSettings");
const { hashKey, readCache, writeCache } = require("../../core/cache");
const { fetchWithTimeout } = require("../../core/httpClient");

function hasChineseText(value) {
  return /[\u3400-\u9fff]/.test(String(value || ""));
}

function isUsefulChineseTranslation(source, translated) {
  const normalizedSource = String(source || "").trim().toLowerCase();
  const normalizedTranslated = String(translated || "").trim().toLowerCase();
  return (
    hasChineseText(translated) &&
    normalizedTranslated &&
    normalizedTranslated !== normalizedSource
  );
}

async function translateToChinese(text, force = false) {
  const sourceText = String(text || "").replace(/\s+/g, " ").trim().slice(0, 500);
  if (!sourceText) {
    return { sourceText: "", translatedText: "", provider: "", status: "empty" };
  }
  if (hasChineseText(sourceText)) {
    return {
      sourceText,
      translatedText: sourceText,
      provider: "input",
      status: "already-chinese"
    };
  }

  const cacheName = `translation-en-zh-${hashKey(sourceText)}.json`;
  if (!force) {
    const cached = await readCache(cacheName, TRANSLATION_TTL);
    if (cached) return cached;
  }

  const params = new URLSearchParams({
    q: sourceText,
    langpair: "en|zh-CN"
  });
  const response = await fetchWithTimeout(
    `https://api.mymemory.translated.net/get?${params.toString()}`,
    {
      timeoutMs: 20000,
      headers: {
        "User-Agent": "earnings-radar/0.1",
        Accept: "application/json, text/plain, */*"
      }
    }
  );
  const payload = await response.json();
  const translatedText = String(payload?.responseData?.translatedText || "").trim();
  const result = {
    sourceText,
    translatedText,
    provider: "MyMemory",
    match: payload?.responseData?.match ?? null,
    status: isUsefulChineseTranslation(sourceText, translatedText) ? "ok" : "unchanged"
  };
  await writeCache(cacheName, result);
  return result;
}

async function getChineseTranslation(text, force = false) {
  const translation = await translateToChinese(text, force);
  return {
    generatedAt: new Date().toISOString(),
    ...translation
  };
}

module.exports = {
  hasChineseText,
  translateToChinese,
  getChineseTranslation
};
