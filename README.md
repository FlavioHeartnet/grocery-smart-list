# Lista Smart (`grocery-smart-list`)

Aplicativo web **mobile-first** de lista de compras inteligente por voz, com cálculo em tempo real no corredor do supermercado, compartilhamento familiar e dashboard de evolução de preços.

## O que o aplicativo faz

- **Entrada rápida por voz (PT-BR) e manual**: fale itens naturalmente (ex.: *"2 caixas de leite condensado Moça 6 e 50"* ou *"500 gramas de queijo mussarela 22 reais"*) para preencher automaticamente produto, marca, quantidade, unidade e preço via Gemini API — com fallback offline local.
- **Lista em andamento com total em tempo real**: adicione, edite ou remova itens no supermercado com persistência offline e alerta caso haja uma compra em aberto de dia anterior.
- **Grupo familiar (Household)**: compartilhe compras e histórico de preços com sua família usando um código de convite.
- **Dashboard de gastos e evolução de preços**:
  - KPIs de **Total gasto**, **Compras finalizadas** e **Ticket médio**.
  - Gráfico de **Gastos por dia de compra**.
  - Gráfico interativo de **Evolução de Preços** normalizado (`R$/un`, `R$/kg`, `R$/l`) com filtro por marca e variação percentual.
  - Ranking de **Top Itens** (*Mais caros* e *Mais comprados*).

## Roadmap

### Fase 1 (MVP atual)
- Autenticação com Firebase Auth (Google e E-mail/Senha) + **Modo Local/Demo** sem configuração obrigatória.
- Repositório híbrido (Firestore com persistência offline + `localStorage` no modo local).
- Parser de voz em português (`/api/voice/parse` com Gemini + fallback determinístico offline).
- Fluxo completo de compras, compartilhamento familiar e Dashboard analítico.
- Regras de segurança (`firestore.rules`) e índices (`firestore.indexes.json`).

### Fase 2 (Planejado)
- **OCR de Nota Fiscal (NFC-e / cupom)** para reconciliação automática entre a lista feita no corredor e o valor cobrado no caixa (hook `receiptReconciliation` já reservado no modelo `ShoppingTrip`).
- Sugestões inteligentes de onde comprar mais barato com base no histórico por supermercado.
- Alertas de variação brusca de preço.

## Desenvolvimento Local

### Pré-requisitos
- Node.js 20+ e npm

### Instalação e execução

```bash
npm install
npm run dev
```

Acesse `http://localhost:3000`.

> **Modo Demo / Local**: se as variáveis do Firebase não estiverem preenchidas no `.env.local`, o app inicia automaticamente em **Modo local** (usando `localStorage`). Na aba **Gastos** ou na aba **Família**, clique em **"Carregar dados de exemplo (3 meses)"** para explorar os gráficos imediatamente.

### Scripts úteis

```bash
npm test          # Executa a suíte de testes unitários e de componentes (Vitest)
npm run typecheck # Verifica tipagem TypeScript (tsc --noEmit)
npm run build     # Gera o build de produção Next.js
npm run icons:generate # Atualiza favicon e ícones de instalação a partir do SVG
```

## Configuração de Ambiente (`.env.local`)

Copie `.env.example` para `.env.local` e preencha suas credenciais:

```bash
cp .env.example .env.local
```

```env
# Firebase Client Configuration (públicas)
NEXT_PUBLIC_FIREBASE_API_KEY=
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
NEXT_PUBLIC_FIREBASE_PROJECT_ID=
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=
NEXT_PUBLIC_FIREBASE_APP_ID=

# Gemini API Key (somente servidor — nunca use prefixo NEXT_PUBLIC_)
GEMINI_API_KEY=
```

## Deploy das Regras e Índices do Firestore

Com o Firebase CLI instalado e autenticado (`firebase login` ou `FIREBASE_TOKEN`), selecione seu projeto e faça o deploy:

```bash
npx firebase-tools@latest use <SEU_PROJECT_ID>
npx firebase-tools@latest deploy --only firestore:rules,firestore:indexes
```

Os arquivos de configuração do Firestore estão na raiz do repositório:
- `firestore.rules` — controle de acesso por membro do `household`.
- `firestore.indexes.json` — índices compostos para consultas de compras e histórico de preços.
