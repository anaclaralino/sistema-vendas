/* ==========================================================================
   Nova venda: catálogo + item avulso, carrinho e cálculo de lucro ao vivo.
   ========================================================================== */
import { listarProdutos, registrarVenda, listarFilamentos, listarInsumos, trocarRolosAcabados } from '../servicos/repositorio.js';
import { avisarTrocas } from './filamentos.js';
import { obterPedidoSite, alterarStatusPedidoSite, STATUS_PEDIDO_SITE } from '../servicos/vitrine.js';
import {
  TIPOS_LOJA, VARIACAO_UNICA, calcularResumoVenda, calcularTaxaPercentual, bandeiraDaVenda, FORMAS_CARTAO, calcularCustoImpressao, arredondar,
  calcularConsumoFilamento, precoKgDoRolo, nomeDoRolo, margemFalhaDaPeca, secaoDoProduto, agruparPorSecao, partesDaVariacao,
} from '../nucleo/calculos.js';
import {
  formatarMoeda, formatarPercentual, formatarTaxa, escaparHtml, lerNumero, mostrarToast, mensagemDeErro,
  comCarregamento, estadoVazio, estadoCarregando, paraInputDataHora, dataDeInput, classeSinal, abrirModal,
} from '../nucleo/interface.js';

const PARCELAS_MAXIMAS = 12;
const PARCELAS_MINIMAS = 2;
const LIMITE_ESTOQUE_BAIXO = 3;
const PAGAMENTO_PADRAO = 'pix';
const ORDEM_PAGAMENTO = ['pix', 'dinheiro', 'debito', 'credito', 'parcelado'];
const ROTULOS_CURTOS_PAGAMENTO = { pix: 'Pix', dinheiro: 'Dinheiro', debito: 'Débito', credito: 'Crédito', parcelado: 'Parcelado' };

/* ---------- Estrutura ---------- */
function htmlOpcoesParcelas() {
  return Array.from({ length: PARCELAS_MAXIMAS - PARCELAS_MINIMAS + 1 }, (_, i) => {
    const parcelas = i + PARCELAS_MINIMAS;
    return `<option value="${parcelas}">${parcelas}x</option>`;
  }).join('');
}

function htmlCamposAvulso3d() {
  return `
    <div class="grade-campos grade-campos--3 avulso__impressao">
      <label class="campo campo--largo"><span class="campo__rotulo">Filamento usado</span>
        <select class="campo__entrada" name="filamentoId" id="avulso-filamento"><option value="">— Não descontar de nenhum rolo —</option></select></label>
      <label class="campo"><span class="campo__rotulo">Filamento (g)</span><input class="campo__entrada" type="number" min="0" step="0.1" name="gramas"></label>
      <label class="campo"><span class="campo__rotulo">Horas</span><input class="campo__entrada" type="number" min="0" step="0.05" name="horas"></label>
      <label class="campo"><span class="campo__rotulo">Falha (%)</span><input class="campo__entrada" type="number" min="0" max="100" step="0.5" name="margemFalhaPct" placeholder="Padrão"></label>
      <label class="campo"><span class="campo__rotulo">Embalagem + extras</span><input class="campo__entrada" type="number" min="0" step="0.01" name="embalagem"></label>
    </div>
    <p class="nota">Preencha para calcular o custo automaticamente.</p>`;
}

/** Bandeiras do cartão com a % de cada forma; aparece só em débito/crédito/parcelado. */
function htmlBandeiras(bandeiras) {
  if (!bandeiras.length) return '';
  return `<div class="bandeiras" id="campo-bandeira" hidden>
      <span class="campo__rotulo">Bandeira do cartão</span>
      <div class="bandeiras__opcoes">${bandeiras.map((b, i) => `
        <label class="bandeira"><input type="radio" name="bandeira" value="${escaparHtml(b.id)}" ${i === 0 ? 'checked' : ''}>
          <span>${escaparHtml(b.nome)}<small data-taxa-bandeira="${escaparHtml(b.id)}"></small></span></label>`).join('')}</div>
    </div>`;
}

/** Botões grandes de pagamento (um toque) no lugar do select. */
function htmlBotoesPagamento(bandeiras) {
  return `<fieldset class="pagamento">
      <legend class="campo__rotulo">Pagamento</legend>
      <div class="pagamento__opcoes">${ORDEM_PAGAMENTO.map((valor) => `
        <label class="pagamento__opcao"><input type="radio" name="formaPagamento" value="${valor}" ${valor === PAGAMENTO_PADRAO ? 'checked' : ''}>
          <span>${ROTULOS_CURTOS_PAGAMENTO[valor]}</span></label>`).join('')}</div>
      ${htmlBandeiras(bandeiras)}
      <label class="campo" id="campo-parcelas" hidden><span class="campo__rotulo">Parcelas</span><select class="campo__entrada" name="parcelas">${htmlOpcoesParcelas()}</select></label>
    </fieldset>`;
}

function htmlCamposExtras() {
  return `
          <label class="campo"><span class="campo__rotulo">Desconto</span>
            <span class="campo__grupo"><input class="campo__entrada" type="number" min="0" step="0.01" name="descontoValor" value="0">
              <select class="campo__entrada campo__entrada--sufixo" name="descontoTipo" aria-label="Tipo de desconto"><option value="R$">R$</option><option value="%">%</option></select></span></label>
          <label class="campo"><span class="campo__rotulo">Cliente (opcional)</span><input class="campo__entrada" name="cliente" maxlength="80" autocomplete="off"></label>
          <label class="campo"><span class="campo__rotulo">Frete cobrado do cliente</span><input class="campo__entrada" type="number" min="0" step="0.01" name="freteCobrado" value="0"></label>
          <label class="campo"><span class="campo__rotulo">Frete pago pela loja</span><input class="campo__entrada" type="number" min="0" step="0.01" name="fretePago" value="0"></label>
          <label class="campo"><span class="campo__rotulo">Data e hora</span><input class="campo__entrada" type="datetime-local" name="data" required></label>
          <label class="campo campo--largo"><span class="campo__rotulo">Observação</span><input class="campo__entrada" name="observacao" maxlength="200"></label>`;
}

/** Pagamento em botões (um toque) e o resto recolhido em "Mais opções". */
function htmlOpcoesVenda(bandeiras) {
  return `${htmlBotoesPagamento(bandeiras)}
      <details class="mais-opcoes"><summary>Mais opções <small>desconto, cliente, frete, data</small></summary>
        <div class="grade-campos grade-campos--2">${htmlCamposExtras()}</div></details>`;
}

function htmlEstrutura(loja) {
  const eh3d = loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
  return `
    <div class="venda">
      <section class="cartao venda__origem">
        <div class="abas" role="tablist">
          <button type="button" class="abas__item" role="tab" data-aba="catalogo" aria-selected="true">Do catálogo</button>
          <button type="button" class="abas__item" role="tab" data-aba="avulso" aria-selected="false">Item avulso${eh3d ? ' / encomenda' : ''}</button>
        </div>
        <div data-painel="catalogo">
          <input class="campo__entrada campo__entrada--busca" type="search" id="busca-catalogo" placeholder="Buscar produto…" aria-label="Buscar produto">
          <div class="abas abas--rolagem abas--compactas" role="tablist" aria-label="Seções" id="secoes-catalogo" hidden></div>
          <div class="catalogo" id="catalogo">${estadoCarregando()}</div>
        </div>
        <form class="formulario" data-painel="avulso" id="formulario-avulso" hidden novalidate>
          <label class="campo"><span class="campo__rotulo">Descrição</span><input class="campo__entrada" name="nome" maxlength="120" required></label>
          ${eh3d ? htmlCamposAvulso3d() : ''}
          <div class="grade-campos grade-campos--3">
            <label class="campo"><span class="campo__rotulo">Quantidade</span><input class="campo__entrada" type="number" min="1" step="1" name="quantidade" value="1" required></label>
            <label class="campo"><span class="campo__rotulo">Preço unit. (R$)</span><input class="campo__entrada" type="number" min="0" step="0.01" name="preco" required></label>
            <label class="campo"><span class="campo__rotulo">Custo unit. (R$)</span><input class="campo__entrada" type="number" min="0" step="0.01" name="custo" required></label>
          </div>
          <button type="submit" class="botao botao--secundario botao--bloco">Adicionar ao carrinho</button>
        </form>
      </section>

      <form class="cartao venda__carrinho" id="formulario-venda" novalidate>
        <h2 class="cartao__titulo">Carrinho</h2>
        <ul class="carrinho" id="carrinho"></ul>
        ${htmlOpcoesVenda(loja.config.taxas.bandeiras || [])}
        <div class="resumo-venda" id="resumo-venda"></div>
        <button type="submit" class="botao botao--primario botao--bloco botao--grande" id="botao-registrar">Registrar venda</button>
      </form>
    </div>`;
}

/* ---------- Catálogo ---------- */
function htmlChipsVariacao(produto) {
  return Object.entries(produto.estoque || {}).map(([variacao, qtd]) => {
    const semEstoque = produto.controlaEstoque && qtd <= 0;
    return `<button type="button" class="chip ${semEstoque ? 'chip--vazio' : ''}" data-produto="${produto.id}" data-variacao="${escaparHtml(variacao)}">
      ${escaparHtml(variacao)}${produto.controlaEstoque ? `<small>${qtd}</small>` : ''}</button>`;
  }).join('');
}

function temGradeTamanhoCor(produto) {
  return Object.keys(produto.estoque || {}).length > 1;
}

/** Card com várias variações: um toque abre a escolha de cor/tamanho. */
function htmlProdutoComGrade(produto) {
  const total = Object.values(produto.estoque || {}).reduce((soma, q) => soma + Math.max(Number(q) || 0, 0), 0);
  const cores = [...new Set(Object.keys(produto.estoque).map((v) => partesDaVariacao(v).cor).filter(Boolean))];
  return `
    <article class="produto-venda produto-venda--clicavel" data-escolher="${produto.id}" tabindex="0" role="button">
      <div class="produto-venda__topo"><strong>${escaparHtml(produto.nome)}</strong><span>${formatarMoeda(produto.preco)}</span></div>
      <small class="${produto.controlaEstoque && total <= LIMITE_ESTOQUE_BAIXO ? 'texto-alerta' : ''}">${produto.controlaEstoque ? `${total} em estoque` : 'Sob encomenda'}${cores.length ? ` · ${cores.length} cor(es)` : ''}</small>
      <span class="produto-venda__acao">Escolher tamanho ›</span>
    </article>`;
}

function htmlProdutoCatalogo(produto, compacto = false) {
  if (compacto && temGradeTamanhoCor(produto)) return htmlProdutoComGrade(produto);
  const variacoes = Object.keys(produto.estoque || {});
  const unico = variacoes.length <= 1;
  const qtd = produto.estoque?.[variacoes[0]] ?? 0;
  const infoEstoque = produto.controlaEstoque ? `${qtd} em estoque` : 'Sob encomenda';
  const atributos = unico ? `data-produto="${produto.id}" data-variacao="${escaparHtml(variacoes[0] || VARIACAO_UNICA)}"` : '';
  return `
    <article class="produto-venda ${unico ? 'produto-venda--clicavel' : ''}" ${atributos} ${unico ? 'tabindex="0" role="button"' : ''}>
      <div class="produto-venda__topo"><strong>${escaparHtml(produto.nome)}</strong><span>${formatarMoeda(produto.preco)}</span></div>
      ${unico ? `<small class="${produto.controlaEstoque && qtd <= LIMITE_ESTOQUE_BAIXO ? 'texto-alerta' : ''}">${infoEstoque}</small>`
        : `<div class="produto-venda__variacoes">${htmlChipsVariacao(produto)}</div>`}
    </article>`;
}

const SECAO_TODAS = '__todas';
let secaoDoCatalogo = SECAO_TODAS;

function htmlAbasCatalogo(grupos, total) {
  const aba = (chave, rotulo, quantidade) => `<button type="button" class="abas__item" role="tab" data-secao="${escaparHtml(chave)}"
      aria-selected="${chave === secaoDoCatalogo}">${escaparHtml(rotulo)} <span class="abas__contador">${quantidade}</span></button>`;
  return [aba(SECAO_TODAS, 'Todos', total), ...grupos.map(([secao, lista]) => aba(secao, secao, lista.length))].join('');
}

let catalogoCompacto = false; // Linové: produtos com grade abrem o seletor de tamanho/cor

function htmlGrupoCatalogo([secao, produtos], comTitulo) {
  return `${comTitulo ? `<h3 class="catalogo__secao">${escaparHtml(secao)}</h3>` : ''}${produtos.map((p) => htmlProdutoCatalogo(p, catalogoCompacto)).join('')}`;
}

/* ---------- Seletor de tamanho/cor ---------- */
function agruparVariacoesPorCor(produto) {
  const grupos = new Map();
  Object.entries(produto.estoque || {}).forEach(([variacao, quantidade]) => {
    const { tamanho, cor } = partesDaVariacao(variacao);
    const chave = cor || '';
    grupos.set(chave, [...(grupos.get(chave) || []), { variacao, tamanho: tamanho || variacao, quantidade: Number(quantidade) || 0 }]);
  });
  return [...grupos];
}

function htmlSeletorVariacao(produto) {
  return `<div class="seletor-variacao">${agruparVariacoesPorCor(produto).map(([cor, opcoes]) => `
      <div class="seletor-variacao__cor">${cor ? `<strong>${escaparHtml(cor)}</strong>` : ''}
        <div class="seletor-variacao__tamanhos">${opcoes.map((o) => `
          <button type="button" class="tamanho ${produto.controlaEstoque && o.quantidade <= 0 ? 'tamanho--vazio' : ''}" data-variacao="${escaparHtml(o.variacao)}">
            <span>${escaparHtml(o.tamanho)}</span>${produto.controlaEstoque ? `<small>${o.quantidade}</small>` : ''}</button>`).join('')}</div>
      </div>`).join('')}
    <p class="nota">Toque no tamanho para pôr no carrinho. Número pequeno = peças em estoque.</p></div>`;
}

function abrirSeletorVariacao(produto, aoEscolher) {
  const { modal, fechar } = abrirModal({ titulo: `${produto.nome} · ${formatarMoeda(produto.preco)}`, largura: 'pequena', conteudo: htmlSeletorVariacao(produto) });
  modal.addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-variacao]');
    if (!botao) return;
    aoEscolher(botao.dataset.variacao);
    fechar();
  });
}

function renderizarCatalogo(elemento, produtos, termo) {
  const busca = termo.trim().toLowerCase();
  const visiveis = produtos.filter((p) => p.ativo !== false && p.tipoPeca !== 'lisa' && `${p.nome} ${secaoDoProduto(p)} ${p.sku}`.toLowerCase().includes(busca));
  const grupos = agruparPorSecao(visiveis);
  if (secaoDoCatalogo !== SECAO_TODAS && !grupos.some(([secao]) => secao === secaoDoCatalogo)) secaoDoCatalogo = SECAO_TODAS;
  const abas = document.getElementById('secoes-catalogo');
  abas.hidden = grupos.length < 2;
  abas.innerHTML = htmlAbasCatalogo(grupos, visiveis.length);
  const mostrados = secaoDoCatalogo === SECAO_TODAS ? grupos : grupos.filter(([secao]) => secao === secaoDoCatalogo);
  elemento.innerHTML = visiveis.length
    ? mostrados.map((grupo) => htmlGrupoCatalogo(grupo, grupos.length > 1 && secaoDoCatalogo === SECAO_TODAS)).join('')
    : htmlCatalogoVazio(produtos, busca);
}

/** Explica por que nada aparece: lisas são base do DTF e inativos ficam escondidos. */
function htmlCatalogoVazio(produtos, busca) {
  if (!produtos.length) return estadoVazio('Cadastre produtos em "Produtos" ou use Item avulso.');
  const lisas = produtos.filter((p) => p.tipoPeca === 'lisa').length;
  const inativos = produtos.filter((p) => p.ativo === false && p.tipoPeca !== 'lisa').length;
  if (busca || lisas + inativos < produtos.length) return estadoVazio('Nada encontrado.');
  const motivos = [
    lisas ? `${lisas} peça(s) lisa(s) — elas não aparecem na venda, são a base que você estampa no DTF` : '',
    inativos ? `${inativos} produto(s) inativo(s) — edite e marque "Produto ativo"` : '',
  ].filter(Boolean);
  return `<div class="vazio vazio--motivos"><p>Nenhum produto à venda ainda. Você tem:</p>
    <ul class="lista-motivos">${motivos.map((m) => `<li>${m}</li>`).join('')}</ul>
    <p>Para vender, cadastre a peça como <strong>Estampada</strong> ou <strong>Pronta</strong> (ou use Item avulso).</p>
    <a class="botao botao--secundario" href="#produtos">Ir para Produtos</a></div>`;
}

/* ---------- Carrinho ---------- */
function htmlItemCarrinho(item, indice) {
  const variacao = item.variacao && item.variacao !== VARIACAO_UNICA ? ` · ${escaparHtml(item.variacao)}` : '';
  return `
    <li class="carrinho__item">
      <div class="carrinho__info"><strong>${escaparHtml(item.nome)}</strong><small>${item.produtoId ? 'Catálogo' : 'Avulso'}${variacao} · custo ${formatarMoeda(item.custoUnitario)}</small></div>
      <div class="contador">
        <button type="button" class="botao-icone" data-alterar="${indice}" data-delta="-1" aria-label="Diminuir">−</button>
        <span>${item.quantidade}</span>
        <button type="button" class="botao-icone" data-alterar="${indice}" data-delta="1" aria-label="Aumentar">＋</button>
      </div>
      <input class="campo__entrada campo__entrada--preco" type="number" min="0" step="0.01" value="${item.precoUnitario}" data-preco="${indice}" aria-label="Preço unitário">
      <button type="button" class="botao-icone botao-icone--perigo" data-remover="${indice}" aria-label="Remover">✕</button>
    </li>`;
}

function linhaResumo(rotulo, valor, classe = '') {
  return `<div class="resumo-venda__linha ${classe}"><span>${rotulo}</span><strong>${valor}</strong></div>`;
}

function htmlResumo(r) {
  return `
    ${linhaResumo('Subtotal', formatarMoeda(r.subtotal))}
    ${r.desconto ? linhaResumo('Desconto', `− ${formatarMoeda(r.desconto)}`) : ''}
    ${r.freteCobrado ? linhaResumo('Frete cobrado', `+ ${formatarMoeda(r.freteCobrado)}`) : ''}
    ${linhaResumo('Total a receber', formatarMoeda(r.total), 'resumo-venda__linha--total')}
    <div class="resumo-venda__divisor"></div>
    ${linhaResumo(`Taxa de pagamento (${formatarTaxa(r.taxaPercentual)})`, `− ${formatarMoeda(r.taxaValor)}`, 'resumo-venda__linha--suave')}
    ${linhaResumo('Custo dos produtos', `− ${formatarMoeda(r.custoProdutos)}`, 'resumo-venda__linha--suave')}
    ${r.fretePago ? linhaResumo('Frete pago pela loja', `− ${formatarMoeda(r.fretePago)}`, 'resumo-venda__linha--suave') : ''}
    ${linhaResumo('Lucro da venda', `<span class="${classeSinal(r.lucro)}">${formatarMoeda(r.lucro)}</span> <small>${formatarPercentual(r.margem)}</small>`, 'resumo-venda__linha--lucro')}`;
}

/* ---------- Controlador ---------- */
function criarControlador(container, contexto) {
  const { loja } = contexto;
  const formulario = container.querySelector('#formulario-venda');
  const carrinhoEl = container.querySelector('#carrinho');
  const estado = { produtos: [], rolos: [], insumos: [], itens: [] };

  function lerDadosVenda() {
    const campos = formulario.elements;
    return {
      itens: estado.itens,
      descontoValor: lerNumero(campos.descontoValor),
      descontoTipo: campos.descontoTipo.value,
      freteCobrado: lerNumero(campos.freteCobrado),
      fretePago: lerNumero(campos.fretePago),
      formaPagamento: campos.formaPagamento.value,
      parcelas: campos.formaPagamento.value === 'parcelado' ? Number(campos.parcelas.value) : 1,
      ...lerBandeira(campos),
    };
  }

  /** Firestore não aceita undefined: sem cartão, bandeira fica vazia. */
  function lerBandeira(campos) {
    const ehCartao = FORMAS_CARTAO.includes(campos.formaPagamento.value);
    const bandeira = ehCartao ? bandeiraDaVenda(loja.config.taxas, campos.bandeira?.value) : null;
    return { bandeira: bandeira?.id || '', bandeiraNome: bandeira?.nome || '' };
  }

  function atualizarBandeiras() {
    const campo = container.querySelector('#campo-bandeira');
    if (!campo) return;
    const forma = formulario.elements.formaPagamento.value;
    campo.hidden = !FORMAS_CARTAO.includes(forma);
    const parcelas = forma === 'parcelado' ? Number(formulario.elements.parcelas.value) : 1;
    campo.querySelectorAll('[data-taxa-bandeira]').forEach((el) => {
      el.textContent = formatarTaxa(calcularTaxaPercentual(forma, parcelas, loja.config.taxas, el.dataset.taxaBandeira));
    });
  }

  function atualizar() {
    carrinhoEl.innerHTML = estado.itens.length
      ? estado.itens.map(htmlItemCarrinho).join('')
      : '<li class="carrinho__vazio">Toque em um produto para adicionar.</li>';
    atualizarResumo();
  }

  function atualizarResumo() {
    container.querySelector('#campo-parcelas').hidden = formulario.elements.formaPagamento.value !== 'parcelado';
    atualizarBandeiras();
    const resumo = calcularResumoVenda(lerDadosVenda(), loja.config.taxas);
    container.querySelector('#resumo-venda').innerHTML = htmlResumo(resumo);
  }

  function adicionarDoCatalogo(produtoId, variacao) {
    const produto = estado.produtos.find((p) => p.id === produtoId);
    const existente = estado.itens.find((i) => i.produtoId === produtoId && i.variacao === variacao);
    if (produto.controlaEstoque && (produto.estoque?.[variacao] ?? 0) <= (existente?.quantidade ?? 0)) {
      mostrarToast(`Estoque de "${produto.nome}" ${variacao !== VARIACAO_UNICA ? variacao : ''} vai ficar negativo.`, 'aviso');
    }
    if (variacao !== VARIACAO_UNICA) mostrarToast(`${produto.nome} (${variacao}) no carrinho.`);
    if (existente) existente.quantidade += 1;
    else estado.itens.push(itemDoProduto(produto, variacao));
    atualizar();
  }

  function itemDoProduto(produto, variacao, quantidade = 1) {
    return {
      produtoId: produto.id, variacao, nome: produto.nome, quantidade,
      precoUnitario: produto.preco, custoUnitario: produto.custo, controlaEstoque: Boolean(produto.controlaEstoque),
      filamentoId: produto.impressao?.filamentoId || null, gramasPorPeca: Number(produto.impressao?.gramas) || 0,
      margemFalhaPct: produto.impressao?.margemFalhaPct ?? null,
      insumos: insumosAtivosDoProduto(produto, estado.insumos),
    };
  }

  /** Item de um pedido do site: mantém o preço que o cliente viu; produto apagado entra como avulso. */
  function adicionarDoPedido(item) {
    const produto = estado.produtos.find((p) => p.id === item.produtoId);
    const quantidade = Math.max(1, Number(item.quantidade) || 1);
    const preco = Number(item.precoUnitario) || produto?.preco || 0;
    if (produto) estado.itens.push({ ...itemDoProduto(produto, item.variacao || VARIACAO_UNICA, quantidade), precoUnitario: preco });
    else estado.itens.push({ produtoId: null, variacao: VARIACAO_UNICA, controlaEstoque: false, filamentoId: null, gramasPorPeca: 0, margemFalhaPct: null, nome: item.nome || 'Item do site', quantidade, precoUnitario: preco, custoUnitario: 0 });
  }

  function adicionarAvulso(item) {
    estado.itens.push({ produtoId: null, variacao: VARIACAO_UNICA, controlaEstoque: false, filamentoId: null, gramasPorPeca: 0, margemFalhaPct: null, ...item });
    atualizar();
  }

  function alterarQuantidade(indice, delta) {
    const item = estado.itens[indice];
    item.quantidade += delta;
    if (item.quantidade <= 0) estado.itens.splice(indice, 1);
    atualizar();
  }

  function limpar() {
    estado.itens = [];
    formulario.reset();
    formulario.elements.data.value = paraInputDataHora(new Date());
    atualizar();
  }

  return { estado, formulario, lerDadosVenda, atualizar, atualizarResumo, adicionarDoCatalogo, adicionarDoPedido, adicionarAvulso, alterarQuantidade, limpar };
}

/* ---------- Eventos ---------- */
function configurarAbas(container) {
  container.querySelectorAll('[data-aba]').forEach((aba) => aba.addEventListener('click', () => {
    container.querySelectorAll('[data-aba]').forEach((a) => a.setAttribute('aria-selected', String(a === aba)));
    container.querySelectorAll('[data-painel]').forEach((p) => { p.hidden = p.dataset.painel !== aba.dataset.aba; });
  }));
}

function configurarCatalogo(container, controlador) {
  const catalogo = container.querySelector('#catalogo');
  const adicionar = (alvo) => {
    const escolher = alvo.closest('[data-escolher]');
    if (escolher) {
      const produto = controlador.estado.produtos.find((p) => p.id === escolher.dataset.escolher);
      abrirSeletorVariacao(produto, (variacao) => controlador.adicionarDoCatalogo(produto.id, variacao));
      return;
    }
    const origem = alvo.closest('[data-produto]');
    if (origem) controlador.adicionarDoCatalogo(origem.dataset.produto, origem.dataset.variacao);
  };
  catalogo.addEventListener('click', (evento) => adicionar(evento.target));
  catalogo.addEventListener('keydown', (evento) => { if (evento.key === 'Enter') adicionar(evento.target); });
  const busca = container.querySelector('#busca-catalogo');
  busca.addEventListener('input', () => renderizarCatalogo(catalogo, controlador.estado.produtos, busca.value));
  container.querySelector('#secoes-catalogo').addEventListener('click', (evento) => {
    const aba = evento.target.closest('[data-secao]');
    if (!aba) return;
    secaoDoCatalogo = aba.dataset.secao;
    renderizarCatalogo(catalogo, controlador.estado.produtos, busca.value);
  });
}

function margemDoCampo(campo) {
  return !campo || campo.value.trim() === '' ? null : lerNumero(campo);
}

function configurarAvulso(container, controlador, loja) {
  const formulario = container.querySelector('#formulario-avulso');
  const campos = formulario.elements;
  if (loja.tipo === TIPOS_LOJA.IMPRESSAO_3D) {
    formulario.querySelector('.avulso__impressao').addEventListener('input', () => {
      const rolo = controlador.estado.rolos.find((r) => r.id === campos.filamentoId.value);
      const peca = { gramas: lerNumero(campos.gramas), horas: lerNumero(campos.horas), embalagem: lerNumero(campos.embalagem), precoKgFilamento: rolo ? precoKgDoRolo(rolo) : 0, margemFalhaPct: margemDoCampo(campos.margemFalhaPct) };
      campos.custo.value = calcularCustoImpressao(peca, loja.config.impressao).total.toFixed(2);
    });
  }
  formulario.addEventListener('submit', (evento) => {
    evento.preventDefault();
    if (!formulario.reportValidity()) return;
    controlador.adicionarAvulso({
      nome: campos.nome.value.trim(), quantidade: Math.max(Math.trunc(lerNumero(campos.quantidade)), 1),
      precoUnitario: arredondar(lerNumero(campos.preco)), custoUnitario: arredondar(lerNumero(campos.custo)),
      filamentoId: campos.filamentoId?.value || null, gramasPorPeca: campos.gramas ? lerNumero(campos.gramas) : 0,
      margemFalhaPct: margemDoCampo(campos.margemFalhaPct),
    });
    formulario.reset();
    mostrarToast('Item adicionado ao carrinho.');
  });
}

/* Insumo removido deixa de ser descontado nas vendas novas. */
function insumosAtivosDoProduto(produto, insumos = []) {
  const ativos = new Set(insumos.filter((i) => i.ativo !== false).map((i) => i.id));
  return (produto.insumos || []).filter((uso) => ativos.has(uso.insumoId));
}

function configurarCarrinho(controlador) {
  const { formulario } = controlador;
  formulario.addEventListener('click', (evento) => {
    const alterar = evento.target.closest('[data-alterar]');
    const remover = evento.target.closest('[data-remover]');
    if (alterar) controlador.alterarQuantidade(Number(alterar.dataset.alterar), Number(alterar.dataset.delta));
    if (remover) controlador.alterarQuantidade(Number(remover.dataset.remover), -Infinity);
  });
  formulario.addEventListener('input', (evento) => {
    const preco = evento.target.closest('[data-preco]');
    if (preco) controlador.estado.itens[Number(preco.dataset.preco)].precoUnitario = arredondar(lerNumero(preco));
    controlador.atualizarResumo();
  });
}

function montarVenda(controlador, loja) {
  const dados = controlador.lerDadosVenda();
  const campos = controlador.formulario.elements;
  return {
    ...dados,
    itens: dados.itens.map((item) => ({
      ...item,
      consumoFilamentoG: item.filamentoId ? calcularConsumoFilamento(item.gramasPorPeca, item.quantidade, margemFalhaDaPeca(item, loja.config.impressao)) : 0,
    })),
    data: dataDeInput(campos.data.value) || new Date(),
    cliente: campos.cliente.value.trim(),
    observacao: campos.observacao.value.trim(),
    resumo: calcularResumoVenda(dados, loja.config.taxas),
  };
}

function avisarFilamentoInsuficiente(itens, rolos) {
  const totais = new Map();
  itens.filter((i) => i.consumoFilamentoG > 0).forEach((i) => totais.set(i.filamentoId, (totais.get(i.filamentoId) || 0) + i.consumoFilamentoG));
  totais.forEach((gramas, id) => {
    const rolo = rolos.find((r) => r.id === id);
    if (rolo && rolo.restanteG < gramas) mostrarToast(`O rolo ${nomeDoRolo(rolo)} vai ficar negativo. Confira o estoque de filamento.`, 'aviso');
  });
}

function configurarRegistro(controlador, contexto) {
  controlador.formulario.addEventListener('submit', async (evento) => {
    evento.preventDefault();
    if (!controlador.estado.itens.length) { mostrarToast('Adicione pelo menos um item.', 'aviso'); return; }
    const venda = montarVenda(controlador, contexto.loja);
    avisarFilamentoInsuficiente(venda.itens, controlador.estado.rolos);
    try {
      const vendaId = await comCarregamento(evento.submitter, () => registrarVenda(contexto.loja.id, venda, contexto.perfil));
      await concluirPedidoSite(contexto, vendaId);
      mostrarToast(`Venda registrada! Lucro de ${formatarMoeda(venda.resumo.lucro)}.`);
      await trocarRoloSeAcabou(contexto);
      controlador.limpar();
      await carregarProdutos(controlador, contexto);
    } catch (erro) {
      mostrarToast(mensagemDeErro(erro), 'erro');
    }
  });
}

function preencherFilamentosAvulso(rolos) {
  const seletor = document.getElementById('avulso-filamento');
  if (!seletor) return;
  const atual = seletor.value;
  seletor.innerHTML = '<option value="">— Não descontar de nenhum rolo —</option>' + rolos.filter((r) => r.ativo !== false)
    .map((r) => `<option value="${r.id}">${escaparHtml(nomeDoRolo(r))} — ${Math.round(r.restanteG)} g</option>`).join('');
  seletor.value = atual;
}

async function carregarProdutos(controlador, contexto) {
  const catalogo = document.getElementById('catalogo');
  try {
    const eh3d = contexto.loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
    [controlador.estado.produtos, controlador.estado.rolos, controlador.estado.insumos] = await Promise.all([
      listarProdutos(contexto.loja.id), eh3d ? listarFilamentos(contexto.loja.id) : [], listarInsumos(contexto.loja.id),
    ]);
    preencherFilamentosAvulso(controlador.estado.rolos);
    if (contexto.estaAtiva()) renderizarCatalogo(catalogo, controlador.estado.produtos, document.getElementById('busca-catalogo').value);
  } catch (erro) {
    catalogo.innerHTML = estadoVazio(mensagemDeErro(erro));
  }
}

/* ---------- Troca automática de rolo (3D) ---------- */
async function trocarRoloSeAcabou(contexto) {
  if (contexto.loja.tipo !== TIPOS_LOJA.IMPRESSAO_3D) return;
  avisarTrocas(await trocarRolosAcabados(contexto.loja).catch(() => null));
}

/* ---------- Pedido do site ---------- */
const CHAVE_PEDIDO_SITE = 'pedidoSitePendente';
let pedidoSiteAtual = null;

function htmlAvisoPedido(pedido) {
  return `<div class="aviso-pedido" id="aviso-pedido">
      <span>🛍️ Lançando o <strong>pedido do site #${escaparHtml(pedido.codigo || '')}</strong>${pedido.cliente ? ` de ${escaparHtml(pedido.cliente)}` : ''}. Confira e registre.</span>
      <button type="button" class="botao botao--fantasma botao--pequeno" data-descartar-pedido>Descartar</button></div>`;
}

async function aplicarPedidoSite(container, controlador, contexto) {
  const pedidoId = sessionStorage.getItem(CHAVE_PEDIDO_SITE);
  sessionStorage.removeItem(CHAVE_PEDIDO_SITE);
  pedidoSiteAtual = null;
  if (!pedidoId) return;
  const pedido = await obterPedidoSite(contexto.loja.id, pedidoId).catch(() => null);
  if (!pedido || pedido.status !== STATUS_PEDIDO_SITE.NOVO) return;
  pedidoSiteAtual = pedido;
  (pedido.itens || []).forEach((item) => controlador.adicionarDoPedido(item));
  const campos = controlador.formulario.elements;
  campos.cliente.value = pedido.cliente || '';
  const frete = pedido.frete;
  campos.observacao.value = `Pedido do site #${pedido.codigo || ''}${frete && frete.servico ? ` · Frete ${frete.servico}` : ''}`.trim();
  if (frete) {
    /* O cliente paga o frete escolhido e a loja paga a etiqueta pelo mesmo valor. */
    campos.freteCobrado.value = Number(frete.valor) || 0;
    campos.fretePago.value = Number(frete.valor) || 0;
    const extras = container.querySelector('.mais-opcoes');
    if (extras) extras.open = true;
  }
  container.querySelector('.venda').insertAdjacentHTML('beforebegin', htmlAvisoPedido(pedido));
  container.querySelector('[data-descartar-pedido]').addEventListener('click', () => {
    pedidoSiteAtual = null;
    controlador.limpar();
    container.querySelector('#aviso-pedido').remove();
  });
  controlador.atualizar();
}

async function concluirPedidoSite(contexto, vendaId) {
  if (!pedidoSiteAtual) return;
  const pedido = pedidoSiteAtual;
  pedidoSiteAtual = null;
  document.getElementById('aviso-pedido')?.remove();
  await alterarStatusPedidoSite(contexto.loja.id, pedido.id, STATUS_PEDIDO_SITE.CONFIRMADO, vendaId).catch(() => null);
}

/* ---------- Montagem ---------- */
export async function montar(container, contexto) {
  catalogoCompacto = contexto.loja.tipo !== TIPOS_LOJA.IMPRESSAO_3D;
  container.innerHTML = htmlEstrutura(contexto.loja);
  const controlador = criarControlador(container, contexto);
  controlador.formulario.elements.data.value = paraInputDataHora(new Date());
  configurarAbas(container);
  configurarCatalogo(container, controlador);
  configurarAvulso(container, controlador, contexto.loja);
  configurarCarrinho(controlador);
  configurarRegistro(controlador, contexto);
  controlador.atualizar();
  await trocarRoloSeAcabou(contexto);
  await carregarProdutos(controlador, contexto);
  await aplicarPedidoSite(container, controlador, contexto);
}
