// Servidor MCP da Memória em Campo (Streamable HTTP, sem estado, respostas JSON).
// Endereço para o conector do Claude: https://SEU-DOMINIO/api/mcp/<MCP_SECRET>
import { put } from "@vercel/blob";
import { redis, K, igual, lerTudo, ler, grava, limpaPost, limpaIdeia, idOk, ST_POST, ST_IDEIA, QUADROS } from "../_lib/core.js";

const VERSOES = ["2025-06-18", "2025-03-26", "2024-11-05"];

const INSTRUCOES = `Portal da página de Instagram @memoriaemcampoo ("o arquivo afetivo do futebol").
Tom: de torcedor pra torcedor, caloroso e saudosista. Bordões: "Lembra disso?", "Quem viu, viu.", "Do fundo do baú".
Mix da semana: 60–70% "Tweet com lance" (clipe curto ou foto real + texto nosso + crédito) e 30–40% quadros fixos.
Fluxo: 1) chame "resumo"; 2) transforme ideias "pra criar" em posts com status "pendente" e marque a ideia como "criada";
3) refaça os posts em "ajuste" seguindo o comentário, salvando com o mesmo id e status "pendente";
4) depois de gerar a arte no Canva, exporte em PNG e chame "salvar_midia" com a URL do export.
Nunca invente fatos, placares ou datas: confira antes. Fotos e vídeos de jogadores entram reais e com crédito, colocados pelo dono da página.`;

const S = { type: "string" };
const TOOLS = [
  {
    name: "resumo",
    description: "Visão geral do portal: contagem por status, ideias marcadas 'pra criar', posts que pediram ajuste (com o comentário), posts da semana e taxa de aprovação por quadro. Comece por aqui.",
    inputSchema: { type: "object", properties: {} },
  },
  {
    name: "listar_posts",
    description: "Lista posts, opcionalmente filtrando por status e/ou intervalo de datas (AAAA-MM-DD).",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: ST_POST }, de: S, ate: S } },
  },
  {
    name: "salvar_post",
    description: "Cria ou atualiza um post da fila. Sem id: cria um novo (entra como pendente). Com id existente: só os campos enviados mudam. Para devolver à fila um post que pediu ajuste, mande status 'pendente'. Aprovar/recusar/publicar não é feito por aqui: é decisão do dono no portal.",
    inputSchema: {
      type: "object",
      properties: {
        id: S, titulo: S, quadro: { type: "string", enum: QUADROS }, formato: S,
        data: { type: "string", description: "AAAA-MM-DD" },
        status: { type: "string", enum: ["pendente"] },
        arte_texto: { type: "string", description: "Texto que vai na arte" },
        legenda: S, roteiro: { type: "string", description: "Montagem, template do Canva usado, instruções de vídeo" },
        credito: S, arte_url: { type: "string", description: "Link de edição do Canva (https)" },
        referencia: S,
      },
    },
  },
  {
    name: "salvar_midia",
    description: "Baixa uma imagem exportada do Canva (URL https de export-download.canva.com) e guarda no portal, para o card mostrar a arte e a publicação no Instagram ter um link público. Use 'extra: true' para slides adicionais de carrossel.",
    inputSchema: { type: "object", required: ["post_id", "url"], properties: { post_id: S, url: S, extra: { type: "boolean" } } },
  },
  {
    name: "listar_ideias",
    description: "Lista o banco de ideias, opcionalmente por status.",
    inputSchema: { type: "object", properties: { status: { type: "string", enum: ST_IDEIA } } },
  },
  {
    name: "salvar_ideia",
    description: "Cria uma ideia (sem id) ou atualiza status/data/nota de uma existente.",
    inputSchema: {
      type: "object",
      properties: { id: S, titulo: S, quadro: { type: "string", enum: QUADROS }, data: S, link: S, nota: S, status: { type: "string", enum: ST_IDEIA } },
    },
  },
  {
    name: "historico",
    description: "Decisões do dono da página (aprovado / ajuste / recusado) com comentários, das mais recentes para as mais antigas. Use para aprender o gosto dele.",
    inputSchema: { type: "object", properties: { limite: { type: "integer", minimum: 1, maximum: 200 } } },
  },
];

// ---------- ferramentas ----------
const hoje = () => new Date().toLocaleDateString("sv-SE", { timeZone: "America/Sao_Paulo" });
function semana() {
  const [y, m, d] = hoje().split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  dt.setUTCDate(dt.getUTCDate() - ((dt.getUTCDay() + 6) % 7));
  const ini = dt.toISOString().slice(0, 10);
  dt.setUTCDate(dt.getUTCDate() + 6);
  return [ini, dt.toISOString().slice(0, 10)];
}
const curto = (p) => ({ id: p.id, titulo: p.titulo, quadro: p.quadro, data: p.data, status: p.status, tem_midia: !!p.midia_url });

async function chamar(nome, a = {}) {
  if (nome === "resumo") {
    const { posts, ideias, decisoes } = await lerTudo();
    const [ini, fim] = semana();
    const por = {};
    decisoes.forEach((d) => {
      const q = (por[d.quadro] ??= { aprovado: 0, ajuste: 0, recusado: 0 });
      q[d.decisao] = (q[d.decisao] || 0) + 1;
    });
    const cont = Object.fromEntries(ST_POST.map((s) => [s, posts.filter((p) => p.status === s).length]));
    const daSemana = posts.filter((p) => p.data >= ini && p.data <= fim && p.status !== "recusado");
    const tw = daSemana.filter((p) => p.quadro === "Tweet com lance").length;
    return {
      hoje: hoje(), semana: { inicio: ini, fim, posts: daSemana.sort((x, y) => x.data.localeCompare(y.data)).map(curto),
        mix_lances: daSemana.length ? Math.round((tw / daSemana.length) * 100) + "%" : "sem posts" },
      contagem_posts: cont,
      ideias_pra_criar: ideias.filter((i) => i.status === "pra criar"),
      posts_em_ajuste: posts.filter((p) => p.status === "ajuste").map((p) => ({ ...curto(p), comentario: p.comentario })),
      aprovacao_por_quadro: por,
    };
  }
  if (nome === "listar_posts") {
    const { posts } = await lerTudo();
    return posts
      .filter((p) => (!a.status || p.status === a.status) && (!a.de || p.data >= a.de) && (!a.ate || p.data <= a.ate))
      .sort((x, y) => (x.data || "9").localeCompare(y.data || "9"));
  }
  if (nome === "salvar_post") {
    const atual = a.id && idOk(a.id) ? await ler(K.posts, a.id) : null;
    if (!atual && !a.titulo) throw new Error("Post novo precisa de titulo.");
    // Pelo MCP o Claude só cria ou devolve posts para a fila. Aprovar, recusar e publicar é decisão do dono, no portal.
    if (a.status && a.status !== "pendente") throw new Error("Pelo MCP só dá pra salvar com status 'pendente'. Aprovação é feita no portal.");
    if (atual && !a.status && ["aprovado", "recusado", "publicado"].includes(atual.status))
      throw new Error(`Esse post já foi ${atual.status}. Para mudar, mande status 'pendente' (ele volta para aprovação).`);
    const { comentario, decidido, publicado, criado, midia_url, midia_extra, ...campos } = a;
    const novo = limpaPost({ ...(atual || {}), ...campos, status: atual && !a.status ? atual.status : "pendente" });
    await grava(K.posts, novo);
    return { ok: true, post: novo, link_portal: "/#fila" };
  }
  if (nome === "salvar_midia") {
    if (!idOk(a.post_id)) throw new Error("post_id inválido.");
    const p = await ler(K.posts, a.post_id);
    if (!p) throw new Error("Post não encontrado.");
    let u;
    try { u = new URL(a.url); } catch { throw new Error("URL inválida."); }
    if (u.protocol !== "https:" || !(u.hostname === "canva.com" || u.hostname.endsWith(".canva.com")))
      throw new Error("Só aceito exports do Canva (https://export-download.canva.com/...).");
    if (!process.env.BLOB_READ_WRITE_TOKEN && !process.env.BLOB_STORE_ID) throw new Error("Falta conectar o Vercel Blob ao projeto (Storage → Blob).");
    const r = await fetch(u, { redirect: "follow" });
    if (!r.ok) throw new Error("Não consegui baixar a imagem (" + r.status + "). O link do export expira em algumas horas: exporte de novo.");
    const tipo = (r.headers.get("content-type") || "").split(";")[0];
    if (!["image/png", "image/jpeg", "video/mp4"].includes(tipo)) throw new Error("Formato não suportado: " + tipo);
    const buf = Buffer.from(await r.arrayBuffer());
    if (buf.length > 50 * 1024 * 1024) throw new Error("Arquivo grande demais (máx. 50 MB).");
    const ext = { "image/png": "png", "image/jpeg": "jpg", "video/mp4": "mp4" }[tipo];
    const blob = await put(`midia/${p.id}.${ext}`, buf, { access: "public", contentType: tipo, addRandomSuffix: true });
    const novo = a.extra ? { ...p, midia_extra: [...(p.midia_extra || []), blob.url].slice(0, 10) } : { ...p, midia_url: blob.url };
    await grava(K.posts, limpaPost(novo));
    return { ok: true, url: blob.url };
  }
  if (nome === "listar_ideias") {
    const { ideias } = await lerTudo();
    return ideias.filter((i) => !a.status || i.status === a.status).sort((x, y) => (y.criado || 0) - (x.criado || 0));
  }
  if (nome === "salvar_ideia") {
    const atual = a.id && idOk(a.id) ? await ler(K.ideias, a.id) : null;
    if (!atual && !a.titulo) throw new Error("Ideia nova precisa de titulo.");
    const nova = limpaIdeia({ ...(atual || {}), ...a });
    await grava(K.ideias, nova);
    return { ok: true, ideia: nova };
  }
  if (nome === "historico") {
    const { decisoes } = await lerTudo();
    return decisoes.sort((x, y) => y.em - x.em).slice(0, a.limite || 50)
      .map((d) => ({ ...d, em: new Date(d.em).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo" }) }));
  }
  throw new Error("Ferramenta desconhecida: " + nome);
}

// ---------- protocolo ----------
async function rpc(msg) {
  const { id, method, params = {} } = msg || {};
  const ok = (result) => ({ jsonrpc: "2.0", id, result });
  const erro = (code, message) => ({ jsonrpc: "2.0", id: id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== "2.0" || typeof method !== "string") return erro(-32600, "Requisição inválida");
  if (id === undefined) return null; // notificação
  switch (method) {
    case "initialize":
      return ok({
        protocolVersion: VERSOES.includes(params.protocolVersion) ? params.protocolVersion : VERSOES[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: { name: "memoria-em-campo", title: "Memória em Campo · Redação", version: "1.0.0" },
        instructions: INSTRUCOES,
      });
    case "ping":
      return ok({});
    case "tools/list":
      return ok({ tools: TOOLS });
    case "tools/call": {
      if (!TOOLS.some((t) => t.name === params.name)) return erro(-32602, "Ferramenta desconhecida");
      try {
        const r = await chamar(params.name, params.arguments || {});
        return ok({ content: [{ type: "text", text: JSON.stringify(r, null, 1) }] });
      } catch (e) {
        return ok({ content: [{ type: "text", text: "Erro: " + (e?.message || "falha") }], isError: true });
      }
    }
    default:
      return erro(-32601, "Método não encontrado: " + method);
  }
}

export default async function handler(req, res) {
  const segredo = process.env.MCP_SECRET;
  if (!segredo || segredo.length < 24 || !igual(req.query?.token, segredo)) return res.status(404).json({ erro: "Não encontrado" });
  if (!redis) return res.status(500).json({ erro: "Banco não configurado." });
  if (req.method === "GET" || req.method === "DELETE") return res.status(405).setHeader("Allow", "POST").end();
  if (req.method !== "POST") return res.status(405).end();

  let corpo = req.body;
  if (typeof corpo === "string") { try { corpo = JSON.parse(corpo); } catch { corpo = null; } }
  if (Array.isArray(corpo)) {
    const out = (await Promise.all(corpo.map(rpc))).filter(Boolean);
    return out.length ? res.status(200).json(out) : res.status(202).end();
  }
  const out = await rpc(corpo);
  if (!out) return res.status(202).end();
  return res.status(200).json(out);
}
