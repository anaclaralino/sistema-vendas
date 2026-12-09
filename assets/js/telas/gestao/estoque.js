/* ==========================================================================
   Gestão › Estoque: produtos, insumos (embalagem, tinta, ímã…) e filamentos.
   ========================================================================== */
import {
  registrarEntradaProduto, salvarInsumo, arquivarInsumo, registrarCompraInsumo, registrarUsoInsumo,
} from '../../servicos/repositorio.js';
import {
  TIPOS_LOJA, CATEGORIAS_DESPESA, estoqueTotal, produtosComEstoqueBaixo, valorEstoqueProdutos, valorEstoqueInsumos,
  insumoAbaixoDoMinimo, resumirEstoqueFilamento, arredondar, partesDaVariacao, variacoesEsgotadas, resumirFilmesDtf,
} from '../../nucleo/calculos.js';
import { formatarMoeda, formatarNumero, escaparHtml, lerNumero, estadoVazio } from '../../nucleo/interface.js';
import { abrirFormularioModal, htmlAcoesFormulario, htmlIndicador, executarAcao } from './comum.js';

const UNIDADES_INSUMO = ['un', 'pct', 'm', 'kg', 'g', 'ml', 'L', 'rolo', 'folha'];

/* ---------- Render ---------- */
function htmlQuantidadeVariacao(rotulo, quantidade) {
  return `<span class="${quantidade <= 0 ? 'valor--negativo' : ''}">${escaparHtml(rotulo)} ${quantidade}</span>`;
}

/** Agrupa por cor quando a grade é tamanho × cor ("Preto: P 2 · M 0"). */
function htmlDetalheGrade(estoque = {}) {
  const grupos = new Map();
  Object.entries(estoque).filter(([v]) => v !== 'UN').forEach(([variacao, quantidade]) => {
    const { tamanho, cor } = partesDaVariacao(variacao);
    if (!grupos.has(cor)) grupos.set(cor, []);
    grupos.get(cor).push(htmlQuantidadeVariacao(tamanho, quantidade));
  });
  return [...grupos.entries()].map(([cor, itens]) => `${cor ? `<strong>${escaparHtml(cor)}:</strong> ` : ''}${itens.join(' · ')}`).join('<br>');
}


function formatarGramas(gramas) {
  const valor = Number(gramas) || 0;
  return Math.abs(valor) >= 1000 ? `${formatarNumero(valor / 1000)} kg` : `${formatarNumero(valor)} g`;
}

function htmlResumo(dados, gestao) {
  const filamento = resumirEstoqueFilamento(dados.rolos);
  const filmeDtf = resumirFilmesDtf(dados.filmesDtf || []);
  const valorTotal = valorEstoqueProdutos(dados.produtos) + valorEstoqueInsumos(dados.insumos) + filamento.valor + filmeDtf.valor;
  const baixos = produtosComEstoqueBaixo(dados.produtos, gestao.estoqueMinimo).length;
  const insumosBaixos = dados.insumos.filter(insumoAbaixoDoMinimo).length + filamento.acabando + filmeDtf.acabando;
  return `
    <section class="indicadores indicadores--tres">
      ${htmlIndicador({ rotulo: 'Valor parado em estoque', valor: formatarMoeda(valorTotal), detalhe: `Pelo custo: produtos + insumos + ${dados.filmesDtf?.length ? 'filme DTF' : 'filamento'}` })}
      ${htmlIndicador({ rotulo: 'Produtos com estoque baixo', valor: String(baixos), detalhe: `Até ${gestao.estoqueMinimo} un.`, modificador: baixos ? 'indicador--alerta' : '' })}
      ${htmlIndicador({ rotulo: 'Insumos acabando', valor: String(insumosBaixos), detalhe: 'Abaixo do mínimo cadastrado', modificador: insumosBaixos ? 'indicador--alerta' : '' })}
    </section>`;
}

function htmlSituacaoProduto(produto, minimo) {
  const { total } = produto;
  if (total <= 0) return '<span class="etiqueta etiqueta--perigo">Sem estoque</span>';
  if (total <= minimo) return '<span class="etiqueta etiqueta--alerta">Baixo</span>';
  if (variacoesEsgotadas(produto).length) return '<span class="etiqueta etiqueta--alerta">Grade quebrada</span>';
  return '<span class="etiqueta etiqueta--positivo">OK</span>';
}

function htmlLinhaProduto(produto, minimo) {
  const detalhe = htmlDetalheGrade(produto.estoque);
  return `<tr><td><strong>${escaparHtml(produto.nome)}</strong>${detalhe ? `<small class="sublinha">${detalhe}</small>` : ''}</td>
    <td class="numero">${produto.total} un.</td><td class="numero">${formatarMoeda(Math.max(produto.total, 0) * (Number(produto.custo) || 0))}</td>
    <td>${htmlSituacaoProduto(produto, minimo)}</td>
    <td class="acoes-linha"><button type="button" class="botao botao--fantasma botao--pequeno" data-entrada="${produto.id}">＋ Entrada</button></td></tr>`;
}

function htmlTabelaProdutos(produtos, minimo) {
  return `<div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Produto</th><th class="numero">Estoque</th><th class="numero">Valor (custo)</th><th>Situação</th><th><span class="visualmente-oculto">Ações</span></th></tr></thead>
    <tbody>${produtos.map((p) => htmlLinhaProduto(p, minimo)).join('')}</tbody></table></div>`;
}

function produtosControlados(produtos) {
  return produtos.filter((p) => p.controlaEstoque && p.ativo !== false)
    .map((p) => ({ ...p, total: estoqueTotal(p) }))
    .sort((a, b) => a.total - b.total);
}

/** Lisas são a base do DTF: ficam numa área própria, longe das peças prontas para vender. */
function htmlLisas(lisas, minimo) {
  if (!lisas.length) return '';
  const pecas = lisas.reduce((soma, p) => soma + Math.max(p.total, 0), 0);
  const valor = lisas.reduce((soma, p) => soma + Math.max(p.total, 0) * (Number(p.custo) || 0), 0);
  return `<section class="cartao cartao--lisas">
    <div class="cartao__cabecalho"><h2 class="cartao__titulo">Blusas lisas <small class="sublinha">Base para estampar no DTF · ${pecas} peça(s) · ${formatarMoeda(valor)} em custo</small></h2>
      <a class="botao botao--fantasma botao--pequeno" href="#dtf">Abrir DTF →</a></div>
    ${htmlTabelaProdutos(lisas, minimo)}</section>`;
}

function htmlProdutos(produtos, minimo) {
  const controlados = produtosControlados(produtos);
  const lisas = controlados.filter((p) => p.tipoPeca === 'lisa');
  const aVenda = controlados.filter((p) => p.tipoPeca !== 'lisa');
  const vazio = lisas.length ? 'Nenhuma peça pronta/estampada controla estoque ainda.' : 'Nenhum produto controla estoque. Ative "Controlar estoque" no cadastro do produto.';
  const corpo = aVenda.length ? htmlTabelaProdutos(aVenda, minimo) : estadoVazio(vazio);
  const titulo = lisas.length ? 'Peças para vender' : 'Produtos';
  return `<section class="cartao"><h2 class="cartao__titulo">${titulo} <small class="sublinha">As vendas já tiram do estoque automaticamente. Use "Entrada" quando chegar mercadoria ou terminar uma produção.</small></h2>${corpo}</section>
    ${htmlLisas(lisas, minimo)}`;
}

function htmlInsumo(insumo) {
  const acabando = insumoAbaixoDoMinimo(insumo);
  const unidade = escaparHtml(insumo.unidade || 'un');
  return `
    <article class="rolo ${acabando ? 'rolo--acabando' : ''}">
      <div class="rolo__topo">
        <div><strong class="rolo__nome">${escaparHtml(insumo.nome)}</strong>
          <small>${formatarMoeda(insumo.custoUnitario)}/${unidade} · mínimo ${formatarNumero(insumo.minimo)} ${unidade}</small></div>
        ${acabando ? '<span class="etiqueta etiqueta--alerta">Acabando</span>' : ''}
      </div>
      <div class="rolo__numeros"><strong>${formatarNumero(insumo.quantidade)} ${unidade}</strong>
        <span>· ${formatarMoeda(Math.max(insumo.quantidade, 0) * (Number(insumo.custoUnitario) || 0))}</span></div>
      <div class="rolo__acoes">
        <button type="button" class="botao botao--fantasma botao--pequeno" data-acao="compra" data-id="${insumo.id}">＋ Compra</button>
        <button type="button" class="botao botao--fantasma botao--pequeno" data-acao="uso" data-id="${insumo.id}">− Usar</button>
        <button type="button" class="botao-icone" data-acao="editar" data-id="${insumo.id}" aria-label="Editar">✎</button>
        <button type="button" class="botao-icone botao-icone--perigo" data-acao="excluir" data-id="${insumo.id}" aria-label="Excluir">🗑</button>
      </div>
    </article>`;
}

function htmlInsumos(insumos) {
  return `
    <section class="cartao">
      <div class="cartao__cabecalho"><h2 class="cartao__titulo">Insumos <small class="sublinha">Embalagens, etiquetas, sacolas, tinta, ímãs, cola…</small></h2>
        <button type="button" class="botao botao--primario botao--pequeno" data-novo-insumo>＋ Novo insumo</button></div>
      ${insumos.length ? `<div class="rolos">${insumos.map(htmlInsumo).join('')}</div>` : estadoVazio('Cadastre o que você compra para produzir e embalar.')}
    </section>`;
}

function htmlFilamentos(rolos) {
  const resumo = resumirEstoqueFilamento(rolos);
  return `
    <section class="cartao">
      <div class="cartao__cabecalho"><h2 class="cartao__titulo">Filamentos</h2>
        <a class="botao botao--fantasma botao--pequeno" href="#filamentos">Abrir filamentos →</a></div>
      <div class="totais-rapidos">
        <span>Em estoque <strong>${formatarGramas(resumo.totalG)}</strong></span>
        <span>Valor <strong>${formatarMoeda(resumo.valor)}</strong></span>
        <span>Rolos acabando <strong class="${resumo.acabando ? 'texto-alerta' : ''}">${resumo.acabando}</strong></span>
      </div>
    </section>`;
}

function htmlFilmeDtf(filmes) {
  const resumo = resumirFilmesDtf(filmes);
  return `
    <section class="cartao">
      <div class="cartao__cabecalho"><h2 class="cartao__titulo">Filme DTF</h2>
        <a class="botao botao--fantasma botao--pequeno" href="#dtf">Abrir DTF →</a></div>
      <div class="totais-rapidos">
        <span>Em estoque <strong>${formatarNumero(resumo.restanteCm / 100)} m</strong></span>
        <span>Valor <strong>${formatarMoeda(resumo.valor)}</strong></span>
        <span>Rolos acabando <strong class="${resumo.acabando ? 'texto-alerta' : ''}">${resumo.acabando}</strong></span>
      </div>
    </section>`;
}

/* ---------- Formulários ---------- */
function variacoesDoProduto(produto, loja) {
  const doProduto = Object.keys(produto.estoque || {});
  return doProduto.length ? doProduto : loja.config.variacoes;
}

function abrirEntradaProduto(produto, contexto, recarregar) {
  const opcoes = variacoesDoProduto(produto, contexto.loja).map((v) => `<option value="${escaparHtml(v)}">${v === 'UN' ? 'Único' : escaparHtml(v)} (tem ${produto.estoque?.[v] ?? 0})</option>`).join('');
  abrirFormularioModal({
    titulo: `Entrada: ${produto.nome}`,
    mensagemSucesso: 'Estoque atualizado.',
    html: `
      <form class="formulario" novalidate>
        <div class="grade-campos grade-campos--2">
          <label class="campo"><span class="campo__rotulo">Variação</span><select class="campo__entrada" name="variacao">${opcoes}</select></label>
          <label class="campo"><span class="campo__rotulo">Quantidade que entrou</span><input class="campo__entrada" type="number" min="1" step="1" name="quantidade" value="1" required></label>
        </div>
        <p class="nota">O custo da mercadoria já entra no lucro de cada venda (custo do produto), por isso a entrada não vira despesa.</p>
        ${htmlAcoesFormulario('Dar entrada')}
      </form>`,
    aoEnviar: async (formulario) => {
      await registrarEntradaProduto(contexto.loja.id, {
        produtoId: produto.id, variacao: formulario.elements.variacao.value, quantidade: Math.trunc(lerNumero(formulario.elements.quantidade)),
      });
      recarregar();
    },
  });
}

function htmlFormularioInsumo(insumo) {
  const unidades = UNIDADES_INSUMO.map((u) => `<option ${u === (insumo.unidade || 'un') ? 'selected' : ''}>${u}</option>`).join('');
  const categorias = CATEGORIAS_DESPESA.map((c) => `<option ${c === (insumo.categoriaDespesa || 'Embalagens') ? 'selected' : ''}>${c}</option>`).join('');
  return `
    <form class="formulario" novalidate>
      <div class="grade-campos grade-campos--3">
        <label class="campo campo--largo"><span class="campo__rotulo">Nome</span><input class="campo__entrada" name="nome" maxlength="60" value="${escaparHtml(insumo.nome || '')}" placeholder="Ex.: Caixa 15×15, Sacola kraft" required></label>
        <label class="campo"><span class="campo__rotulo">Unidade</span><select class="campo__entrada" name="unidade">${unidades}</select></label>
        <label class="campo"><span class="campo__rotulo">Quantidade atual</span><input class="campo__entrada" type="number" step="any" name="quantidade" value="${insumo.quantidade ?? ''}" required></label>
        <label class="campo"><span class="campo__rotulo">Avisar com (mínimo)</span><input class="campo__entrada" type="number" min="0" step="any" name="minimo" value="${insumo.minimo ?? ''}" required></label>
        <label class="campo"><span class="campo__rotulo">Custo por unidade (R$)</span><input class="campo__entrada" type="number" min="0" step="0.0001" name="custoUnitario" value="${insumo.custoUnitario ?? ''}"></label>
        <label class="campo"><span class="campo__rotulo">Categoria da despesa</span><select class="campo__entrada" name="categoriaDespesa">${categorias}</select></label>
      </div>
      ${htmlAcoesFormulario('Salvar insumo')}
    </form>`;
}

function abrirFormularioInsumo(insumo, contexto, recarregar) {
  abrirFormularioModal({
    titulo: insumo.id ? 'Editar insumo' : 'Novo insumo',
    mensagemSucesso: 'Insumo salvo.',
    html: htmlFormularioInsumo(insumo),
    aoEnviar: async (formulario) => {
      const c = formulario.elements;
      await salvarInsumo(contexto.loja.id, {
        id: insumo.id, nome: c.nome.value.trim(), unidade: c.unidade.value, quantidade: lerNumero(c.quantidade),
        minimo: lerNumero(c.minimo), custoUnitario: lerNumero(c.custoUnitario), categoriaDespesa: c.categoriaDespesa.value,
      });
      recarregar();
    },
  });
}

function abrirCompraInsumo(insumo, contexto, recarregar) {
  const unidade = escaparHtml(insumo.unidade || 'un');
  abrirFormularioModal({
    titulo: `Compra: ${insumo.nome}`,
    mensagemSucesso: 'Compra registrada.',
    html: `
      <form class="formulario" novalidate>
        <div class="grade-campos grade-campos--2">
          <label class="campo"><span class="campo__rotulo">Quantidade (${unidade})</span><input class="campo__entrada" type="number" min="0.0001" step="any" name="quantidade" required></label>
          <label class="campo"><span class="campo__rotulo">Valor total pago (R$)</span><input class="campo__entrada" type="number" min="0" step="0.01" name="valor" required></label>
        </div>
        <label class="interruptor"><input type="checkbox" name="lancarDespesa"> Lançar como despesa (${escaparHtml(insumo.categoriaDespesa || 'Embalagens')})</label>
        <p class="nota">Deixe desmarcado se esse insumo já entra no custo dos produtos (ex.: embalagem no custo da peça 3D), senão o gasto conta duas vezes.</p>
        <p class="previa-lucro" data-previa></p>
        ${htmlAcoesFormulario('Registrar compra')}
      </form>`,
    aoAbrir: (formulario) => formulario.addEventListener('input', () => {
      const quantidade = lerNumero(formulario.elements.quantidade);
      formulario.querySelector('[data-previa]').textContent = quantidade > 0
        ? `Sai a ${formatarMoeda(arredondar(lerNumero(formulario.elements.valor) / quantidade))} por ${insumo.unidade || 'un'} nesta compra.` : '';
    }),
    aoEnviar: async (formulario) => {
      const c = formulario.elements;
      await registrarCompraInsumo(contexto.loja.id, insumo, {
        quantidade: lerNumero(c.quantidade), valor: lerNumero(c.valor), lancarDespesa: c.lancarDespesa.checked,
      });
      recarregar();
    },
  });
}

function abrirUsoInsumo(insumo, contexto, recarregar) {
  abrirFormularioModal({
    titulo: `Usar: ${insumo.nome}`,
    mensagemSucesso: 'Uso registrado.',
    html: `
      <form class="formulario" novalidate>
        <label class="campo"><span class="campo__rotulo">Quantidade usada (${escaparHtml(insumo.unidade || 'un')})</span>
          <input class="campo__entrada" type="number" min="0.0001" step="any" name="quantidade" value="1" required>
          <small class="campo__ajuda">Tem ${formatarNumero(insumo.quantidade)} agora.</small></label>
        ${htmlAcoesFormulario('Tirar do estoque')}
      </form>`,
    aoEnviar: async (formulario) => {
      await registrarUsoInsumo(contexto.loja.id, insumo.id, lerNumero(formulario.elements.quantidade));
      recarregar();
    },
  });
}

/* ---------- Montagem ---------- */
function vincularAcoes(painel, { contexto, dados, recarregar }) {
  painel.addEventListener('click', (evento) => {
    const entrada = evento.target.closest('[data-entrada]');
    if (entrada) abrirEntradaProduto(dados.produtos.find((p) => p.id === entrada.dataset.entrada), contexto, recarregar);
    if (evento.target.closest('[data-novo-insumo]')) abrirFormularioInsumo({}, contexto, recarregar);
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const insumo = dados.insumos.find((i) => i.id === botao.dataset.id);
    const acoes = {
      compra: () => abrirCompraInsumo(insumo, contexto, recarregar),
      uso: () => abrirUsoInsumo(insumo, contexto, recarregar),
      editar: () => abrirFormularioInsumo(insumo, contexto, recarregar),
      excluir: () => executarAcao({
        pergunta: `Remover o insumo "${insumo.nome}"? Ele sai da lista e dos produtos que o usam deixam de descontar.`, textoConfirmar: 'Remover', sucesso: 'Insumo removido.',
        acao: () => arquivarInsumo(contexto.loja.id, insumo.id), recarregar,
      }),
    };
    acoes[botao.dataset.acao]?.();
  });
}

export function renderizar(painel, ctx) {
  const { contexto, dados } = ctx;
  const gestao = contexto.loja.config.gestao;
  const eh3d = contexto.loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
  painel.innerHTML = `
    ${htmlResumo(dados, gestao)}
    ${htmlProdutos(dados.produtos, gestao.estoqueMinimo)}
    ${htmlInsumos(dados.insumos.filter((i) => i.ativo !== false))}
    ${eh3d ? htmlFilamentos(dados.rolos) : htmlFilmeDtf(dados.filmesDtf || [])}`;
  vincularAcoes(painel, ctx);
}
