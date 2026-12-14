import { redis, K, autorizado, lerTudo, ler, grava, limpaPost, limpaIdeia, novoId, idOk, ST_POST, ST_IDEIA } from "./_lib/core.js";

// GET  /api/data           → { posts, ideias, decisoes }
// POST /api/data { acao }  → ações abaixo
export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (!autorizado(req)) return res.status(401).json({ erro: "Não autorizado" });
  if (!redis) return res.status(500).json({ erro: "Banco não configurado: conecte o Upstash Redis no projeto da Vercel." });

  try {
    if (req.method === "GET") return res.status(200).json(await lerTudo());
    if (req.method !== "POST") return res.status(405).json({ erro: "Método não permitido" });

    const b = req.body || {};
    const agora = Date.now();

    switch (b.acao) {
      // Aprovar / ajustar / recusar / publicar / voltar pra fila
      case "status_post": {
        if (!idOk(b.id) || !ST_POST.includes(b.status)) return res.status(400).json({ erro: "Dados inválidos" });
        const p = await ler(K.posts, b.id);
        if (!p) return res.status(404).json({ erro: "Post não encontrado" });
        const comentario = typeof b.comentario === "string" ? b.comentario.slice(0, 1000) : "";
        const decisao = ["aprovado", "ajuste", "recusado"].includes(b.status);
        if ((b.status === "ajuste" || b.status === "recusado") && !comentario.trim())
          return res.status(400).json({ erro: "Comentário obrigatório" });
        const novo = { ...p, status: b.status };
        if (decisao) { novo.comentario = comentario; novo.decidido = agora; }
        if (b.status === "publicado") novo.publicado = agora;
        await grava(K.posts, novo);
        if (decisao) {
          await grava(K.decisoes, { id: novoId("d"), post_id: p.id, titulo: p.titulo, quadro: p.quadro, formato: p.formato || "", decisao: b.status, comentario, em: agora });
        }
        return res.status(200).json({ ok: true, post: novo });
      }

      // Criar ou substituir um post (usado por automações)
      case "salvar_post": {
        const p = limpaPost(b.post);
        await grava(K.posts, p);
        return res.status(200).json({ ok: true, post: p });
      }

      case "nova_ideia": {
        const i = limpaIdeia({ ...b.ideia, id: undefined, status: "nova", criado: agora });
        if (!i.titulo.trim()) return res.status(400).json({ erro: "Ideia sem título" });
        await grava(K.ideias, i);
        return res.status(200).json({ ok: true, ideia: i });
      }

      case "atualizar_ideia": {
        if (!idOk(b.id)) return res.status(400).json({ erro: "Dados inválidos" });
        const i = await ler(K.ideias, b.id);
        if (!i) return res.status(404).json({ erro: "Ideia não encontrada" });
        const c = b.campos || {};
        const novo = limpaIdeia({ ...i, ...(ST_IDEIA.includes(c.status) ? { status: c.status } : {}), ...("data" in c ? { data: c.data } : {}) });
        await grava(K.ideias, novo);
        return res.status(200).json({ ok: true, ideia: novo });
      }

      // Colar o pacote de posts/ideias que o Claude gera no chat (upsert por id)
      case "importar": {
        const posts = Array.isArray(b.posts) ? b.posts.slice(0, 200).map(limpaPost) : [];
        const ideias = Array.isArray(b.ideias) ? b.ideias.slice(0, 200).map(limpaIdeia) : [];
        if (posts.length) await redis.hset(K.posts, Object.fromEntries(posts.map((p) => [p.id, JSON.stringify(p)])));
        if (ideias.length) await redis.hset(K.ideias, Object.fromEntries(ideias.map((i) => [i.id, JSON.stringify(i)])));
        return res.status(200).json({ ok: true, posts: posts.length, ideias: ideias.length });
      }

      case "apagar_post": {
        if (!idOk(b.id)) return res.status(400).json({ erro: "Dados inválidos" });
        await redis.hdel(K.posts, b.id);
        return res.status(200).json({ ok: true });
      }

      default:
        return res.status(400).json({ erro: "Ação desconhecida" });
    }
  } catch (e) {
    console.error(e);
    return res.status(500).json({ erro: "Erro no servidor" });
  }
}
