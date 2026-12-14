import { sessao, igual } from "./_lib/core.js";

export default async function handler(req, res) {
  if (req.method === "DELETE") {
    res.setHeader("Set-Cookie", "mc_sessao=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0");
    return res.status(200).json({ ok: true });
  }
  if (req.method !== "POST") return res.status(405).json({ erro: "Método não permitido" });
  const senha = process.env.APP_PASSWORD;
  if (!senha) return res.status(500).json({ erro: "Falta configurar APP_PASSWORD na Vercel." });
  // Pequena pausa para dificultar tentativa e erro.
  await new Promise((r) => setTimeout(r, 600));
  if (!igual(req.body?.senha, senha)) return res.status(401).json({ erro: "Senha errada." });
  res.setHeader("Set-Cookie", `mc_sessao=${sessao()}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${60 * 60 * 24 * 90}`);
  return res.status(200).json({ ok: true });
}
