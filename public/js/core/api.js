export async function fetchJson(url, options = {}) {
  const response = await fetch(url, options);
  const text = await response.text();
  let payload = null;
  if (text.trim()) {
    try {
      payload = JSON.parse(text);
    } catch (parseError) {
      const error = new Error(`接口返回了无法解析的 JSON：${parseError.message}`);
      error.status = response.status;
      error.rawBody = text.slice(0, 500);
      throw error;
    }
  }
  if (!payload) {
    const error = new Error(
      response.ok
        ? "接口返回为空，请稍后重试。"
        : "接口连接中断或服务重启，未返回错误详情；页面已保留最后一次分析进度。"
    );
    error.status = response.status;
    throw error;
  }
  if (!response.ok) {
    const error = new Error(payload.error || response.statusText || "请求失败");
    error.status = response.status;
    error.payload = payload;
    throw error;
  }
  return payload;
}
