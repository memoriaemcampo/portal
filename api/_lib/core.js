import { Redis } from "@upstash/redis";
import crypto from "node:crypto";

// Aceita as variáveis que a integração Upstash da Vercel cria (KV_*) ou as da Upstash direto.
const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
export const redis = url && token ? new Redis({ url, token }) : null;

export const K = { posts: "mc:posts", ideias: "mc:ideias", decisoes: "mc:decisoes" };

// ---------- autenticação ----------
export function sessao() {
  const senha = process.env.APP_PASSWORD;
  if (!senha) return null;
  return crypto.createHmac("sha256", senha).update("memoria-em-campo:v1").digest("hex");
}
function igual(a, b) {
  const x = Buffer.from(String(a || "")), y = Buffer.from(String(b || ""));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}
export function cookieDe(req, nome) {
  const c = req.headers.cookie || "";
  const m = c.split(/;\s*/).find((p) => p.startsWith(nome + "="));
  return m ? decodeURIComponent(m.slice(nome.length + 1)) : "";
}
export function autorizado(req) {
  const s = sessao();
  if (s && igual(cookieDe(req, "mc_sessao"), s)) return true;
  // Token para automações (n8n, Make, scripts): Authorization: Bearer <API_TOKEN>
  const api = process.env.API_TOKEN;
  const h = req.headers.authorization || "";
  return !!(api && h.startsWith("Bearer ") && igual(h.slice(7), api));
}
export { igual };

// ---------- limpeza dos dados ----------
const QUADROS = ["Tweet com lance", "Hoje na História", "Camisas que Marcaram Época", "Jogo Inesquecível", "Quem é pelo detalhe", "Complete a escalação", "Por Onde Anda", "Bastidor (eu apareço)", "Outro"];
const ST_POST = ["pendente", "ajuste", "aprovado", "recusado", "publicado"];
const ST_IDEIA = ["nova", "pra criar", "criada", "descartada"];

const txt = (v, max = 4000) => (typeof v === "string" ? v.slice(0, max) : "");
const link = (v) => (typeof v === "string" && v.startsWith("https://") ? v.slice(0, 500) : "");
const data = (v) => (typeof v === "string" && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : "");
const num = (v) => (Number.isFinite(v) ? v : 0);
export const novoId = (p) => `${p}-${Date.now().toString(36)}-${crypto.randomBytes(3).toString("hex")}`;
export const idOk = (v) => typeof v === "string" && /^[\w.-]{1,80}$/.test(v);

export function limpaPost(p = {}) {
  return {
    id: idOk(p.id) ? p.id : novoId("p"),
    titulo: txt(p.titulo, 200),
    quadro: QUADROS.includes(p.quadro) ? p.quadro : "Outro",
    formato: txt(p.formato, 120),
    data: data(p.data),
    status: ST_POST.includes(p.status) ? p.status : "pendente",
    arte_texto: txt(p.arte_texto, 1000),
    legenda: txt(p.legenda, 2200),
    roteiro: txt(p.roteiro, 3000),
    credito: txt(p.credito, 500),
    arte_url: link(p.arte_url),
    referencia: link(p.referencia),
    midia_url: link(p.midia_url),
    midia_extra: Array.isArray(p.midia_extra) ? p.midia_extra.map(link).filter(Boolean).slice(0, 10) : [],
    comentario: txt(p.comentario, 1000),
    criado: num(p.criado) || Date.now(),
    decidido: num(p.decidido),
    publicado: num(p.publicado),
  };
}
export function limpaIdeia(i = {}) {
  return {
    id: idOk(i.id) ? i.id : novoId("i"),
    titulo: txt(i.titulo, 200),
    quadro: QUADROS.includes(i.quadro) ? i.quadro : "Outro",
    data: data(i.data),
    link: link(i.link),
    nota: txt(i.nota, 1500),
    status: ST_IDEIA.includes(i.status) ? i.status : "nova",
    criado: num(i.criado) || Date.now(),
  };
}
export { ST_POST, ST_IDEIA, QUADROS };

export async function lerTudo() {
  const [p, i, d] = await Promise.all([redis.hgetall(K.posts), redis.hgetall(K.ideias), redis.hgetall(K.decisoes)]);
  const lista = (h) => Object.values(h || {}).map((v) => (typeof v === "string" ? JSON.parse(v) : v));
  return { posts: lista(p), ideias: lista(i), decisoes: lista(d) };
}
export async function ler(chave, id) {
  const v = await redis.hget(chave, id);
  return v == null ? null : typeof v === "string" ? JSON.parse(v) : v;
}
export const grava = (chave, obj) => redis.hset(chave, { [obj.id]: JSON.stringify(obj) });
