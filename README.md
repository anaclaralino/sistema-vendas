# Projeto-ControleDeVendas

Sistema de registro de vendas e cálculo de lucro da DevStart para duas lojas, a **Linové** (moda) e a **Impressão 3D**. Cada loja tem login próprio e só enxerga os próprios dados.

## O que o sistema faz
- **Nova venda:** você adiciona produtos do catálogo (com tamanho ou variação) ou um item avulso digitado na hora. Na loja 3D, o item avulso ou encomenda calcula o custo a partir das gramas e das horas.
- **Lucro por venda:** é calculado na hora, assim: total − taxa do pagamento − custo dos produtos − frete pago pela loja. O desconto (em R$ ou %) e o frete cobrado do cliente já entram no total.
- **Produtos:** preço, custo, margem e estoque por tamanho ou variação, com a opção "sob encomenda" (sem controle de estoque).
- **Custo 3D:** soma filamento, energia, desgaste, margem de falha, mão de obra, embalagem e extras, e sugere um preço pelo markup.
- **Despesas:** as fixas mensais (aluguel, internet, anúncios…) e as avulsas entram no lucro líquido.
- **Relatórios por dia, mês, semestre e ano:** faturamento, lucro bruto, despesas, lucro líquido, margem, ticket médio, gráfico do período, mais vendidos, formas de pagamento e exportação em CSV.
- **Excluir uma venda** devolve o estoque.

## Configurar o Firebase (uma vez)
1. Crie um projeto em https://console.firebase.google.com.
2. Em **Authentication → Sign-in method**, ative **E-mail/senha**.
3. Em **Firestore Database**, crie o banco em modo produção.
4. Em **Configurações do projeto → Seus apps → Web**, copie a config e cole em `assets/js/servicos/firebase-config.js`.
5. Publique as regras: copie o conteúdo de `firestore.rules` em **Firestore → Regras → Publicar**, ou rode `firebase deploy --only firestore:rules`.

## Criar os usuários das lojas
1. Em **Authentication → Users → Add user**, crie um usuário para cada loja e copie o **UID** de cada um.
2. Em **Firestore**, crie a coleção `usuarios` com um documento por usuário. O **ID do documento é o UID**:

| Campo      | Linové    | Impressão 3D   |
|------------|-----------|----------------|
| `nome`     | `Luiz`    | `Luiz`         |
| `lojaId`   | `linove`  | `impressao3d`  |
| `lojaNome` | `Linové`  | `Impressão 3D` |
| `lojaTipo` | `roupas`  | `impressao3d`  |

No primeiro login, o sistema cria a loja sozinho com taxas e configurações padrão. Se quiser mais pessoas na mesma loja, crie outro usuário com o mesmo `lojaId`.

> O vínculo entre usuário e loja só pode ser alterado pelo Console, para que ninguém consiga trocar de loja pelo app.

## Depois do primeiro login
Antes de começar a vender, ajuste em **Configurações**:
- As **taxas da maquininha** do seu contrato.
- Na loja 3D: o preço do filamento por kg, o preço do kWh, a potência da impressora, o desgaste e a margem de falha.
- Na Linové: os tamanhos disponíveis.

## Rodar localmente
Os módulos ES não funcionam abrindo o arquivo direto (`file://`). Use um servidor local:
```bash
npx serve .
# ou
python -m http.server 8080
```

## Deploy
```bash
npm i -g vercel && vercel --prod
```
Ou use o Firebase Hosting: `firebase init hosting` e depois `firebase deploy`.

Depois do deploy, adicione o domínio em **Authentication → Settings → Authorized domains**.

## Estrutura
```
Projeto-ControleDeVendas/
├── index.html               → login
├── painel.html              → sistema (relatórios, venda, vendas, produtos, despesas, config)
├── privacidade.html         → LGPD
├── firestore.rules          → isolamento por loja
├── firebase.json
└── assets/
    ├── css/style.css        → tema escuro; vinho na Linové, azul e dourado na 3D
    ├── images/favicon.svg
    └── js/
        ├── login.js
        ├── painel.js        → sessão e rotas
        ├── nucleo/calculos.js   → toda a matemática (sem Firebase, testável)
        ├── nucleo/interface.js  → formatação, modais, toasts
        ├── servicos/        → firebase, autenticação, repositório Firestore
        └── telas/           → uma tela por arquivo
```

## Pendências
- [ ] Colar a config do Firebase
- [ ] Publicar as regras do Firestore
- [ ] Criar os usuários e os documentos `usuarios/{uid}`
- [ ] Ajustar as taxas e os custos de impressão em Configurações
- [ ] Trocar o nome "Impressão 3D" pelo nome real da loja

## Caminho local
`C:\Users\Moto_\OneDrive\Documentos\TRABALHOS-DEV-WEB\Projeto-ControleDeVendas\`
