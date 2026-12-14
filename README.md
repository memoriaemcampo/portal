# Memória em Campo · Redação

Portal da página @memoriaemcampoo: **pauta**, **fila de aprovação** e **histórico de decisões**, num link com senha.

- Página estática em `public/index.html`
- API em `api/` (funções da Vercel)
- Dados no **Upstash Redis**, que tem plano gratuito e se conecta direto pela Vercel

Tudo fica neste repositório e numa conta de banco separada, então dá para transferir junto com a página.

## Subir (uns 10 minutos)

1. **GitHub:** crie um repositório **privado** (ex.: `memoria-em-campo-redacao`) e suba todos os arquivos desta pasta. Pode ser pelo site: *Add file → Upload files*.
2. **Vercel:** *Add New → Project* → importe o repositório. Não precisa mudar nada no build (Framework: *Other*). Clique em **Deploy**.
3. **Banco:** no projeto da Vercel, abra *Storage → Create / Connect → Upstash (Redis)* → plano Free → conecte ao projeto. A Vercel cria sozinha as variáveis `KV_REST_API_URL` e `KV_REST_API_TOKEN`.
4. **Senha:** em *Settings → Environment Variables*, adicione:
   - `APP_PASSWORD`: a senha para entrar no portal
   - `API_TOKEN` (opcional): um token longo e aleatório, para automações futuras (n8n/Make)
5. **Redeploy:** em *Deployments → ⋯ → Redeploy*, para as variáveis valerem.
6. Abra o link, entre com a senha e vá em **Histórico → Importar do Claude**. Cole o conteúdo de `conteudo-inicial.json` e clique em Importar. A fila e o banco de ideias ficam com o que já foi feito.

No celular: abra o link e use *Adicionar à tela de início* para ter um atalho.

## Conectar o Claude (MCP)

Com isso o Claude lê a pauta e põe os posts direto na fila. Não precisa copiar JSON.

1. **Segredo:** na Vercel, em *Settings → Environment Variables*, crie `MCP_SECRET` com uma sequência aleatória de **32 caracteres ou mais**, só letras e números.
2. **Blob:** em *Storage → Create → Blob*, conecte ao projeto. É onde ficam as artes, e a Vercel cria `BLOB_READ_WRITE_TOKEN` sozinha.
3. **Redeploy.**
4. **No claude.ai:** em *Configurações → Conectores → Adicionar conector personalizado*:
   - Nome: `Memória em Campo`
   - URL: `https://SEU-DOMINIO/api/mcp/SEU_MCP_SECRET`
5. Ative o conector no chat e peça: *"gera os posts da semana da Memória em Campo"*.

O link do conector tem o segredo dentro, então trate como senha. Pelo MCP o Claude cria posts, refaz os que pediram ajuste e guarda a arte. **Aprovar, recusar e publicar continua sendo só no portal.**

Ferramentas: `resumo`, `listar_posts`, `salvar_post`, `salvar_midia`, `listar_ideias`, `salvar_ideia`, `historico`.

## Como funciona o dia a dia

- **Ideia → Claude:** no banco de ideias, marque **"Pedir ao Claude"**. No chat, peça: *"gera os posts da Memória em Campo"*, e cole as ideias marcadas, se precisar.
- **Claude → Fila:** com o conector MCP ativo, os posts caem direto na fila, com a arte do Canva no card. Sem o conector, o Claude manda um bloco JSON para colar em **Histórico → Importar do Claude**.
- **Você decide:** **Aprovar**, **Ajustar** (com comentário) ou **Recusar** (com comentário). O que pediu ajuste volta para o Claude com o seu comentário.
- **Postar:** em *Prontos p/ postar*, copie a legenda, abra a arte no Canva e, depois de postar, toque em **Marcar como publicado**.
- **Aprender:** o Histórico mostra a taxa de aprovação de cada quadro. Um quadro com 5 aprovações seguidas e nenhuma recusa vira *candidato a automático*.

## Formato que o Claude gera (importação)

```json
{
  "posts": [{
    "id": "p-20261219-exemplo",
    "titulo": "…", "quadro": "Hoje na História", "formato": "Post único",
    "data": "2026-12-19", "status": "pendente",
    "arte_texto": "…", "legenda": "…", "roteiro": "…", "credito": "…",
    "arte_url": "https://www.canva.com/design/…/edit", "referencia": "https://…"
  }],
  "ideias": [{ "id": "i-…", "titulo": "…", "quadro": "Outro", "nota": "…", "status": "nova" }]
}
```

Quadros aceitos: Tweet com lance, Hoje na História, Camisas que Marcaram Época, Jogo Inesquecível, Quem é pelo detalhe, Complete a escalação, Por Onde Anda, Bastidor (eu apareço), Outro.
Status de post: `pendente`, `ajuste`, `aprovado`, `recusado`, `publicado`. Para refazer um post que pediu ajuste, importe com o **mesmo id** e `status: "pendente"`.

## API (para automações)

Todas as chamadas aceitam o cookie de login ou o cabeçalho `Authorization: Bearer <API_TOKEN>`.

- `GET /api/data` → `{ posts, ideias, decisoes }`
- `POST /api/data` com `{ "acao": … }`:
  - `importar` → `{ posts:[], ideias:[] }`
  - `salvar_post` → `{ post:{…} }`
  - `status_post` → `{ id, status, comentario }`
  - `nova_ideia` → `{ ideia:{ titulo, quadro, data, link, nota } }`
  - `atualizar_ideia` → `{ id, campos:{ status?, data? } }`
  - `apagar_post` → `{ id }`

## Backup e venda

**Histórico → Baixar backup (JSON)** baixa tudo. Para entregar a página: transfira o repositório no GitHub, o projeto na Vercel e o banco na Upstash, ou só mande o backup para o comprador importar.

## Próximos passos

Publicação direta pela API do Instagram, métricas por post e a tabela de ofertas e afiliados.
