/** OpenAI 兼容 chat/completions 客户端（DeepSeek/Qwen/GLM/OpenAI 等通用） */
export async function chatCompletion(cfg: {
  baseUrl: string;
  apiKey: string;
  model: string;
  system: string;
  user: string;
}): Promise<string> {
  if (!cfg.apiKey) throw new Error('未配置 LLM API Key，请先在设置中填写');
  const url = `${cfg.baseUrl.replace(/\/+$/, '')}/chat/completions`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 120_000);
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${cfg.apiKey}`,
      },
      body: JSON.stringify({
        model: cfg.model,
        messages: [
          { role: 'system', content: cfg.system },
          { role: 'user', content: cfg.user },
        ],
        temperature: 0.3,
      }),
      signal: controller.signal,
    });
    if (!res.ok) {
      const body = await res.text().catch(() => '');
      throw new Error(`LLM 请求失败 ${res.status}: ${body.slice(0, 200)}`);
    }
    const json = (await res.json()) as {
      choices?: { message?: { content?: string } }[];
    };
    const text = json.choices?.[0]?.message?.content;
    if (!text) throw new Error('LLM 返回为空');
    return text;
  } catch (e) {
    if (e instanceof Error && e.name === 'AbortError')
      throw new Error('LLM 请求超时（120 秒）');
    throw e;
  } finally {
    clearTimeout(timer);
  }
}
