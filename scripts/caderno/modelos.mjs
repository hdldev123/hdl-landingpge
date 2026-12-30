// Fila de modelos gratuitos que escrevem as notícias: principal → reserva → extras.
// Cada provedor vira uma função que devolve sempre o mesmo formato (ver `chamar`).

const GEMINI = 'https://generativelanguage.googleapis.com/v1beta/models';
const OPENROUTER = 'https://openrouter.ai/api/v1/chat/completions';
const PREFIXO_OPENROUTER = 'openrouter:';
const MODELO_GEMINI = /^[a-z0-9][a-z0-9.-]{2,60}$/;
// Só variantes ":free": as demais cobram dos créditos da conta.
const MODELO_OPENROUTER = /^openrouter:[a-z0-9][a-z0-9.-]*\/[a-z0-9][a-z0-9.-]*:free$/;

export const MAX_TOKENS = 16384;
export const TIMEOUT_MS = 120_000;

export const modeloPadrao = (env = process.env) => env.CADERNO_MODELO || 'gemini-3.8-flash';
export const modeloReserva = (env = process.env) => env.CADERNO_MODELO_RESERVA || 'gemini-3.5-flash-lite';

/** Entram quando o principal e o reserva falham, na ordem aprovada em 27/12/2026. O último é de outra empresa, para o caso de o Google inteiro cair. */
const EXTRAS = ['gemini-helium', 'gemini-4-hydrogen', 'openrouter:z-ai/glm-5.3:free'];

/** CADERNO_MODELOS_EXTRAS: nomes separados por vírgula; "nenhum" desliga os extras. */
export function modelosExtras(env = process.env) {
  const lista = (env.CADERNO_MODELOS_EXTRAS || '').split(',').map((m) => m.trim()).filter(Boolean);
  if (!lista.length) return EXTRAS;
  return lista.length === 1 && lista[0].toLowerCase() === 'nenhum' ? [] : lista;
}

export const ehOpenRouter = (modelo) => modelo.startsWith(PREFIXO_OPENROUTER);

export const nomeValido = (modelo) => MODELO_GEMINI.test(modelo) || MODELO_OPENROUTER.test(modelo);

function pedidoGemini({ modelo, chave, sistema, prompt, schema }) {
  return {
    url: `${GEMINI}/${modelo}:generateContent`,
    headers: { 'x-goog-api-key': chave },
    corpo: {
      systemInstruction: { parts: [{ text: sistema }] },
      contents: [{ role: 'user', parts: [{ text: prompt }] }],
      generationConfig: { responseMimeType: 'application/json', responseJsonSchema: schema, maxOutputTokens: MAX_TOKENS },
    },
  };
}

function lerGemini(json) {
  const cand = json?.candidates?.[0];
  const bloqueio = json?.promptFeedback?.blockReason;
  if (!cand) return { falha: bloqueio ? `prompt bloqueado (${bloqueio})` : 'resposta sem candidates' };
  const fim = cand.finishReason;
  if (fim && fim !== 'STOP') {
    if (fim === 'RECITATION') return { falha: 'RECITATION (a IA tentou reproduzir texto de terceiros)' };
    return { falha: fim === 'MAX_TOKENS' ? 'resposta cortada por MAX_TOKENS' : `finishReason ${fim}` };
  }
  return {
    texto: (cand.content?.parts || []).filter((p) => typeof p.text === 'string' && p.thought !== true).map((p) => p.text).join(''),
    tokens: json.usageMetadata?.totalTokenCount,
    versao: json.modelVersion,
  };
}

function pedidoOpenRouter({ modelo, chave, sistema, prompt, schema }) {
  return {
    url: OPENROUTER,
    headers: { Authorization: `Bearer ${chave}` },
    corpo: {
      model: modelo.slice(PREFIXO_OPENROUTER.length),
      messages: [{ role: 'system', content: sistema }, { role: 'user', content: prompt }],
      response_format: { type: 'json_schema', json_schema: { name: 'materia', strict: true, schema } },
      max_tokens: MAX_TOKENS,
    },
  };
}

function lerOpenRouter(json) {
  const escolha = json?.choices?.[0];
  if (!escolha) return { falha: 'resposta sem choices' };
  const fim = escolha.finish_reason;
  if (fim && fim !== 'stop') return { falha: fim === 'length' ? 'resposta cortada por MAX_TOKENS' : `finish_reason ${fim}` };
  return { texto: escolha.message?.content || '', tokens: json.usage?.total_tokens, versao: json.model };
}

/** Mensagem de erro para o log: sem as chaves e em uma linha curta (o aviso do Sentry é lido linha a linha). */
function resumirErro(texto, chaves) {
  return Object.values(chaves).filter(Boolean).reduce((t, c) => t.split(c).join('[chave]'), String(texto ?? '')).replace(/\s+/g, ' ').trim().slice(0, 300);
}

/**
 * Uma chamada ao modelo. Devolve um destes:
 * - { texto, tokens, versao }: respondeu;
 * - { falha }: respondeu, mas sem um texto aproveitável;
 * - { status, motivo }: erro HTTP;
 * - { demorou, motivo } ou { rede, motivo }: não respondeu.
 */
export async function chamar({ fetchFn, modelo, chaves, sistema, prompt, schema, limiteMs = TIMEOUT_MS }) {
  const openrouter = ehOpenRouter(modelo);
  const montar = openrouter ? pedidoOpenRouter : pedidoGemini;
  const { url, headers, corpo } = montar({ modelo, chave: openrouter ? chaves.openrouter : chaves.gemini, sistema, prompt, schema });
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), limiteMs);
  try {
    const res = await fetchFn(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(corpo),
      signal: ctrl.signal,
    });
    let json = null;
    try {
      json = await res.json();
    } catch (e) {
      if (ctrl.signal.aborted) throw e; // o tempo acabou no meio da resposta
    }
    // O OpenRouter pode responder 200 com o erro do provedor no corpo.
    const erro = json?.error || json?.choices?.[0]?.error;
    const status = res.status >= 400 ? res.status : Number(erro?.code) || (erro ? 500 : 0);
    if (status) return { status, motivo: `erro da API (${status}): ${resumirErro(erro?.message || '(sem mensagem)', chaves)}` };
    return openrouter ? lerOpenRouter(json) : lerGemini(json);
  } catch (e) {
    if (ctrl.signal.aborted) return { demorou: true, motivo: `sem resposta em ${Math.round(limiteMs / 1000)} s` };
    return { rede: true, motivo: `erro de rede: ${resumirErro(e?.message || e, chaves)}` };
  } finally {
    clearTimeout(timer);
  }
}
