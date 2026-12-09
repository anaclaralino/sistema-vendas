/* ==========================================================================
   DTF (Linové): filme comprado por metro, artes em cm e produção
   "Estampar" (peça lisa + filme → peça estampada no estoque).
   ========================================================================== */
import {
  listarProdutos, listarFilmesDtf, salvarFilmeDtf, arquivarFilmeDtf, excluirFilmeDtf, desfazerMovimentoDtf, listarArtesDtf, salvarArteDtf, arquivarArteDtf,
  registrarProducaoDtf, registrarPerdaDtf, ajustarFilmeDtf, listarMovimentosDtf, salvarDadosLoja,
} from '../servicos/repositorio.js';
import {
  precoMetroDoFilme, precoMetroDeReferencia, consumoDaArteCm, custoDaArte, estampasPorMetro, analisarEncaixe, consumoDasEstampasCm, custoDasEstampas,
  filmeAcabando, resumirFilmesDtf, ehEstampada, arredondar, TIPOS_PECA, partesDaVariacao, posicaoTamanho,
} from '../nucleo/calculos.js';
import {
  formatarMoeda, formatarNumero, formatarDataHora, escaparHtml, lerNumero, estadoVazio, estadoCarregando, mensagemDeErro,
} from '../nucleo/interface.js';
import {
  abrirFormularioModal, htmlAcoesFormulario, htmlIndicador, executarAcao, htmlBarraProgresso, animarBarras,
} from './gestao/comum.js';

const DIAS_HISTORICO = 30;
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const CM_POR_METRO = 100;
const ROTULOS_MOVIMENTO = { compra: 'Filme novo', producao: 'Estampagem', perda: 'Perda', ajuste: 'Ajuste' };

function formatarComprimento(cm) {
  const valor = Number(cm) || 0;
  return Math.abs(valor) >= CM_POR_METRO ? `${formatarNumero(valor / CM_POR_METRO)} m` : `${formatarNumero(valor)} cm`;
}

/* ---------- Render ---------- */
function htmlResumo(dados, configDtf) {
  const r = resumirFilmesDtf(dados.filmes);
  return `
    <section class="indicadores indicadores--quatro">
      ${htmlIndicador({ rotulo: 'Filme em estoque', valor: formatarComprimento(r.restanteCm), modificador: 'indicador--destaque' })}
      ${htmlIndicador({ rotulo: 'Valor do filme', valor: formatarMoeda(r.valor) })}
      ${htmlIndicador({ rotulo: 'Preço médio do metro', valor: formatarMoeda(precoMetroDeReferencia(dados.filmes, configDtf)), detalhe: `Perda de encaixe ${formatarNumero(configDtf.perdaPct)}% · prensagem ${formatarMoeda(configDtf.custoPrensagem)}` })}
      ${htmlIndicador({ rotulo: 'Rolos acabando', valor: String(r.acabando), modificador: r.acabando ? 'indicador--alerta' : '' })}
    </section>`;
}

const MAXIMO_PRODUTOS_PARA_ESTAMPAR = 4;

function lisaDisponivel(produtos, estampada, variacao) {
  const lisa = produtos.find((p) => p.id === estampada.baseId);
  return Number(lisa?.estoque?.[variacao] ?? lisa?.estoque?.UN ?? 0);
}

/** Variações com estoque baixo; primeiro as que dá para estampar agora (tem peça lisa). */
function estampadasParaProduzir(produtos, minimo) {
  return produtos.filter((p) => ehEstampada(p) && p.ativo !== false && p.controlaEstoque)
    .flatMap((p) => Object.entries(p.estoque || {}).filter(([, q]) => q <= minimo)
      .map(([variacao, atual]) => ({ produto: p, variacao, atual, lisa: lisaDisponivel(produtos, p, variacao) })))
    .sort((a, b) => (b.lisa > 0) - (a.lisa > 0) || a.atual - b.atual);
}

/** Produto → tamanho → cores, na ordem da lista (quem já dá para estampar vem primeiro). */
function agruparParaEstampar(lista) {
  const porProduto = new Map();
  lista.forEach((item) => {
    const { tamanho, cor } = partesDaVariacao(item.variacao);
    if (!porProduto.has(item.produto.id)) porProduto.set(item.produto.id, { produto: item.produto, tamanhos: new Map() });
    const tamanhos = porProduto.get(item.produto.id).tamanhos;
    if (!tamanhos.has(tamanho)) tamanhos.set(tamanho, []);
    tamanhos.get(tamanho).push({ ...item, cor });
  });
  return [...porProduto.values()].map(({ produto, tamanhos }) => {
    const ordemCores = produto.cores || [];
    const posicaoCor = (cor) => (ordemCores.indexOf(cor) + 1 || ordemCores.length + 1);
    return {
      produto,
      tamanhos: [...tamanhos.entries()].sort(([x], [y]) => posicaoTamanho(x) - posicaoTamanho(y))
        .map(([tamanho, cores]) => [tamanho, cores.sort((x, y) => posicaoCor(x.cor) - posicaoCor(y.cor))]),
    };
  });
}

function htmlCorParaEstampar({ produto, variacao, cor, atual, lisa }) {
  return `<button type="button" class="estampar-cor ${lisa > 0 ? '' : 'estampar-cor--sem-lisa'}" data-estampar="${produto.id}" data-variacao="${escaparHtml(variacao)}" ${lisa > 0 ? '' : 'disabled'}
      title="${lisa > 0 ? 'Estampar agora' : 'Sem peça lisa dessa cor/tamanho'}">
      <strong>${escaparHtml(cor || 'Estampar')}</strong>
      <small><span class="${atual <= 0 ? 'valor--negativo' : ''}">tem ${atual}</span> · ${lisa > 0 ? `${lisa} lisa(s)` : 'sem lisa'}</small>
    </button>`;
}

function htmlTamanhoParaEstampar([tamanho, cores]) {
  return `<li class="estampar-tamanho"><b class="reposicao-tamanho__rotulo">${tamanho === 'UN' ? 'Único' : escaparHtml(tamanho)}</b>
      <div class="reposicao-cores">${cores.map(htmlCorParaEstampar).join('')}</div></li>`;
}

function htmlProdutoParaEstampar({ produto, tamanhos }) {
  const itens = tamanhos.flatMap(([, cores]) => cores);
  const prontas = itens.filter((i) => i.lisa > 0).length;
  return `<article class="estampar-produto">
      <header class="estampar-produto__topo"><strong>${escaparHtml(produto.nome)}</strong>
        <small class="sublinha">${itens.length} variação(ões) baixa(s) · ${prontas ? `${prontas} dá para estampar agora` : 'falta peça lisa'}</small></header>
      <ul class="estampar-produto__tamanhos">${tamanhos.map(htmlTamanhoParaEstampar).join('')}</ul>
    </article>`;
}

function htmlParaEstampar(lista) {
  const grupos = agruparParaEstampar(lista);
  const visiveis = grupos.slice(0, MAXIMO_PRODUTOS_PARA_ESTAMPAR);
  const resto = grupos.slice(MAXIMO_PRODUTOS_PARA_ESTAMPAR);
  const corpo = lista.length
    ? `<div class="estampar-produtos">${visiveis.map(htmlProdutoParaEstampar).join('')}</div>
       ${resto.length ? `<details class="estampar-mais"><summary>Ver mais ${resto.length} produto(s)</summary>
         <div class="estampar-produtos">${resto.map(htmlProdutoParaEstampar).join('')}</div></details>` : ''}
       <p class="nota">Toque na cor para estampar. Cinza = não tem peça lisa daquela cor/tamanho.</p>`
    : '<p class="tudo-certo"><span aria-hidden="true">✓</span> Nenhuma peça estampada com estoque baixo.</p>';
  return `<section class="cartao"><h2 class="cartao__titulo">Estampadas com estoque baixo</h2>${corpo}</section>`;
}

function htmlEstampasDoRolo(filme, artes) {
  if (!filme.estampas?.length) return '';
  const nomes = new Map(artes.map((a) => [a.id, a.nome]));
  return `<p class="rolo__estampas">${filme.estampas.map((e) => `${e.quantidade}× ${escaparHtml(nomes.get(e.arteId) || 'arte removida')}`).join(' · ')}</p>`;
}

function htmlFilme(filme, artes = []) {
  const pct = filme.comprimentoCm > 0 ? (Math.max(filme.restanteCm, 0) / filme.comprimentoCm) * 100 : 0;
  const acabando = filmeAcabando(filme);
  return `
    <article class="rolo ${filme.ativo === false ? 'rolo--arquivado' : ''} ${acabando ? 'rolo--acabando' : ''}">
      <div class="rolo__topo">
        <div><strong class="rolo__nome">${escaparHtml(filme.nome)}</strong>
          <small>${formatarMoeda(precoMetroDoFilme(filme))}/m · ${formatarNumero(filme.larguraCm)} cm de largura · ${formatarComprimento(filme.comprimentoCm)}</small></div>
        ${acabando && filme.ativo !== false ? '<span class="etiqueta etiqueta--alerta">Acabando</span>' : ''}
      </div>
      ${htmlEstampasDoRolo(filme, artes)}
      ${htmlBarraProgresso(pct, acabando ? 'progresso--alerta' : '')}
      <div class="rolo__numeros"><strong>${formatarComprimento(filme.restanteCm)}</strong><span>restantes · ${formatarMoeda((Math.max(filme.restanteCm, 0) / CM_POR_METRO) * precoMetroDoFilme(filme))}</span></div>
      <div class="rolo__acoes">
        ${filme.ativo === false
          ? `<button type="button" class="botao botao--fantasma botao--pequeno" data-acao="reativar" data-id="${filme.id}">Reativar</button>
             <button type="button" class="botao-icone botao-icone--perigo" data-acao="excluir-filme" data-id="${filme.id}" aria-label="Excluir">🗑</button>`
          : `<button type="button" class="botao botao--fantasma botao--pequeno" data-acao="perda" data-id="${filme.id}">Registrar perda</button>
             <button type="button" class="botao botao--fantasma botao--pequeno" data-acao="medir" data-id="${filme.id}">Medir</button>
             <button type="button" class="botao-icone" data-acao="editar-filme" data-id="${filme.id}" aria-label="Editar">✎</button>
             <button type="button" class="botao-icone" data-acao="arquivar" data-id="${filme.id}" aria-label="Arquivar" title="Arquivar">⤓</button>
             <button type="button" class="botao-icone botao-icone--perigo" data-acao="excluir-filme" data-id="${filme.id}" aria-label="Excluir" title="Excluir">🗑</button>`}
      </div>
    </article>`;
}

const PERDA_ALTA_PCT = 30;

function htmlPerdaArte(arte, configDtf, precoMetro) {
  const encaixe = analisarEncaixe(arte, configDtf, precoMetro);
  if (!encaixe) return '—';
  const alta = encaixe.perdaPct > PERDA_ALTA_PCT;
  const dica = encaixe.maximoPorMetro > estampasPorMetro(arte, configDtf) ? `<small class="sublinha">cabem até ${encaixe.maximoPorMetro}/m</small>` : '';
  return `<span class="${alta ? 'valor--negativo' : ''}">${formatarNumero(encaixe.perdaPct)}% · ${formatarMoeda(encaixe.perdaReais)}</span>${dica}`;
}

/** Texto do encaixe no formulário da arte. */
function htmlAnaliseEncaixe(medidas, dtf, precoMetro) {
  const encaixe = analisarEncaixe(medidas, dtf, precoMetro);
  if (!encaixe) return '';
  const porMetro = estampasPorMetro(medidas, dtf);
  const largura = formatarNumero(dtf.larguraFilmeCm);
  const melhor = encaixe.maximoPorMetro > porMetro
    ? `<br><span class="valor--positivo">Dá pra encaixar até <strong>${encaixe.maximoPorMetro}</strong> por metro (${formatarNumero(dtf.espacamentoCm)} cm de espaço) — peça pra gráfica aproveitar melhor.</span>` : '';
  return `<br>Filme de 1 m × ${largura} cm = ${formatarNumero(CM_POR_METRO * dtf.larguraFilmeCm)} cm²; ${formatarNumero(porMetro)} artes usam ${formatarNumero(encaixe.areaArte * porMetro)} cm².
    <strong class="${encaixe.perdaPct > PERDA_ALTA_PCT ? 'valor--negativo' : ''}">Perda ${formatarNumero(encaixe.perdaPct)}%</strong> (${formatarMoeda(encaixe.perdaReais)} jogados fora por estampa) · aproveita ${formatarNumero(encaixe.aproveitamentoPct)}%.${melhor}`;
}

function htmlPorMetro(arte, configDtf) {
  const quantidade = estampasPorMetro(arte, configDtf);
  if (!quantidade) return '—';
  return Number(arte.porMetro) > 0 ? `${formatarNumero(quantidade)} /m` : `<span title="Estimado pelo tamanho">~${quantidade} /m</span>`;
}

/** Artes com o mesmo nome (sem diferenciar maiúscula/espaço) ficam juntas, menor tamanho primeiro. */
function agruparArtesPorNome(artes) {
  const grupos = new Map();
  artes.forEach((arte) => {
    const chave = String(arte.nome || '').trim().toLowerCase();
    if (!grupos.has(chave)) grupos.set(chave, { nome: String(arte.nome || '').trim() || 'Sem nome', artes: [] });
    grupos.get(chave).artes.push(arte);
  });
  const area = (a) => (Number(a.larguraCm) || 0) * (Number(a.alturaCm) || 0);
  return [...grupos.values()]
    .map((g) => ({ ...g, artes: g.artes.sort((x, y) => area(x) - area(y)) }))
    .sort((x, y) => x.nome.localeCompare(y.nome, 'pt-BR'));
}

function htmlLinhaArte(arte, configDtf, precoMetro, usos) {
  return `<tr class="arte-linha"><td class="sem-quebra"><span class="arte-linha__tamanho">${arte.larguraCm && arte.alturaCm ? `${formatarNumero(arte.larguraCm)} × ${formatarNumero(arte.alturaCm)} cm` : '—'}</span></td>
    <td class="numero sem-quebra">${htmlPorMetro(arte, configDtf)}</td>
    <td class="numero">${formatarComprimento(consumoDaArteCm(arte, configDtf))}</td>
    <td class="numero">${formatarMoeda(custoDaArte(arte, configDtf, precoMetro))}</td>
    <td class="numero">${htmlPerdaArte(arte, configDtf, precoMetro)}</td>
    <td class="numero">${usos}</td>
    <td class="acoes-linha"><button type="button" class="botao-icone" data-acao="editar-arte" data-id="${arte.id}" aria-label="Editar">✎</button>
      <button type="button" class="botao-icone botao-icone--perigo" data-acao="remover-arte" data-id="${arte.id}" aria-label="Remover">🗑</button></td></tr>`;
}

function htmlGrupoArte(grupo, configDtf, precoMetro, usos) {
  const produtos = grupo.artes.reduce((t, a) => t + usos(a.id), 0);
  const tamanhos = grupo.artes.length;
  return `<tr class="reposicao-grupo"><td colspan="7"><strong>${escaparHtml(grupo.nome)}</strong>
      <small class="sublinha">${tamanhos} tamanho${tamanhos > 1 ? 's' : ''} · usada em ${produtos} produto(s)</small></td></tr>
    ${grupo.artes.map((a) => htmlLinhaArte(a, configDtf, precoMetro, usos(a.id))).join('')}`;
}

function htmlArtes(artes, produtos, configDtf, precoMetro) {
  const usos = (arteId) => produtos.filter((p) => (p.estampas || []).some((e) => e.arteId === arteId)).length;
  const corpo = artes.length
    ? `<div class="tabela-rolagem"><table class="tabela tabela--artes"><thead><tr><th>Tamanho</th><th class="numero">Por metro</th><th class="numero">Gasta de filme</th>
        <th class="numero">Custo por aplicação</th><th class="numero">Perda do filme</th><th class="numero">Produtos</th><th><span class="visualmente-oculto">Ações</span></th></tr></thead><tbody>
        ${agruparArtesPorNome(artes).map((g) => htmlGrupoArte(g, configDtf, precoMetro, usos)).join('')}
      </tbody></table></div>`
    : estadoVazio('Cadastre suas artes com o tamanho em cm (ex.: logo frente 28 × 35).');
  return `
    <section class="cartao">
      <div class="cartao__cabecalho"><h2 class="cartao__titulo">Artes <small class="sublinha">Custo = filme gasto + prensagem. Perda = parte do filme que não vira estampa</small></h2>
        <button type="button" class="botao botao--fantasma botao--pequeno" data-acao="nova-arte">＋ Arte</button></div>
      ${corpo}
    </section>`;
}

function htmlHistorico(movimentos, filmes) {
  if (!movimentos.length) return '';
  const nomes = new Map(filmes.map((f) => [f.id, f.nome]));
  const linhas = movimentos.map((m) => {
    const negativo = m.tipo === 'producao' || m.tipo === 'perda' || (m.tipo === 'ajuste' && m.cm < 0);
    return `<tr><td>${m.data ? formatarDataHora(m.data) : '—'}</td><td>${ROTULOS_MOVIMENTO[m.tipo] || m.tipo}</td>
      <td>${escaparHtml(m.descricao || '')}<small class="sublinha">${escaparHtml(nomes.get(m.filmeId) || '')}</small></td>
      <td class="numero ${negativo ? 'valor--negativo' : 'valor--positivo'}">${negativo ? '−' : '+'}${formatarComprimento(Math.abs(m.cm || 0))}</td>
      <td class="acoes-linha">${m.tipo === 'compra' ? '' : `<button type="button" class="botao botao--fantasma botao--pequeno" data-acao="desfazer" data-id="${m.id}">Desfazer</button>`}</td></tr>`;
  }).join('');
  return `<section class="cartao"><h2 class="cartao__titulo">Movimentos do filme (últimos ${DIAS_HISTORICO} dias)</h2>
    <div class="tabela-rolagem"><table class="tabela"><thead><tr><th>Data</th><th>Tipo</th><th>O quê</th><th class="numero">Filme</th><th><span class="visualmente-oculto">Ações</span></th></tr></thead><tbody>${linhas}</tbody></table></div></section>`;
}

function htmlPainelEstampar(dados, configDtf, minimo) {
  const r = resumirFilmesDtf(dados.filmes);
  return `
    <section class="cartao estampar-cta">
      <div><h2 class="cartao__titulo">Estampou peças?</h2>
        <p class="estampar-cta__texto">Registre aqui: a lisa sai do estoque, a estampada entra e o filme é descontado.</p>
        <small class="estampar-cta__filme ${r.acabando ? 'valor--negativo' : ''}">Filme disponível: <strong>${formatarComprimento(r.restanteCm)}</strong> · metro a ${formatarMoeda(precoMetroDeReferencia(dados.filmes, configDtf))}</small></div>
      <button type="button" class="botao botao--primario estampar-cta__botao" data-estampar="">🎨 Estampar peça</button>
    </section>
    ${htmlParaEstampar(estampadasParaProduzir(dados.produtos, minimo))}`;
}

function htmlPainelFilme(dados, configDtf) {
  const ativos = dados.filmes.filter((f) => f.ativo !== false);
  const arquivados = dados.filmes.filter((f) => f.ativo === false);
  return `
    ${htmlResumo(dados, configDtf)}
    <section class="cartao"><div class="cartao__cabecalho"><h2 class="cartao__titulo">Rolos de filme</h2>
      <div class="barra-acoes__botoes">
        <button type="button" class="botao botao--fantasma botao--pequeno" data-acao="ajustes">⚙ Ajustes</button>
        <button type="button" class="botao botao--fantasma botao--pequeno" data-acao="novo-filme">＋ Filme comprado</button></div></div>
      ${ativos.length ? `<div class="rolos">${ativos.map((f) => htmlFilme(f, dados.artes)).join('')}</div>` : estadoVazio('Registre o filme que você comprou (metros e valor pago).')}
    </section>
    ${htmlHistorico(dados.movimentos, dados.filmes)}
    ${arquivados.length ? `<section class="cartao"><h2 class="cartao__titulo">Rolos arquivados</h2><div class="rolos">${arquivados.map((f) => htmlFilme(f, dados.artes)).join('')}</div></section>` : ''}`;
}

const ABAS_DTF = {
  estampar: { rotulo: 'Estampar', html: (dados, configDtf, minimo) => htmlPainelEstampar(dados, configDtf, minimo) },
  filme: { rotulo: 'Filme', html: (dados, configDtf) => htmlPainelFilme(dados, configDtf) },
  artes: {
    rotulo: 'Artes',
    html: (dados, configDtf) => htmlArtes(dados.artes.filter((a) => a.ativo !== false), dados.produtos, configDtf, precoMetroDeReferencia(dados.filmes, configDtf)),
  },
};
let abaLembrada = 'estampar';

function htmlAbasDtf() {
  return Object.entries(ABAS_DTF).map(([chave, { rotulo }]) => `
    <button type="button" class="abas__item" role="tab" data-aba="${chave}" aria-selected="${chave === abaLembrada}">${rotulo}</button>`).join('');
}

function renderizar(area, dados, configDtf, minimo) {
  area.innerHTML = ABAS_DTF[abaLembrada].html(dados, configDtf, minimo);
  animarBarras(area);
}

/* ---------- Formulários: filme, arte, ajustes ---------- */
function htmlLinhaEstampaFilme(artes, item = {}) {
  return `<div class="linha-estampa-filme">
    <select class="campo__entrada" data-filme-arte aria-label="Estampa">${artes.map((a) => `<option value="${a.id}" ${a.id === item.arteId ? 'selected' : ''}>${escaparHtml(a.nome)}</option>`).join('')}</select>
    <input class="campo__entrada campo__entrada--curta" type="number" min="1" step="1" data-filme-qtd value="${item.quantidade ?? 1}" aria-label="Quantidade">
    <button type="button" class="botao-icone botao-icone--perigo" data-remover-estampa-filme aria-label="Remover">✕</button></div>`;
}

function htmlEstampasDoFilme(filme, artes) {
  if (!artes.length) return '<p class="campo__ajuda">Cadastre as artes na aba "Artes" para escolher quais vieram neste filme.</p>';
  return `<fieldset class="grupo"><legend class="grupo__titulo">Estampas neste filme</legend>
    <div class="pilha pilha--curta" data-lista-estampas-filme>${(filme.estampas || []).map((e) => htmlLinhaEstampaFilme(artes, e)).join('')}</div>
    <button type="button" class="botao botao--fantasma botao--bloco" data-adicionar-estampa-filme>＋ Estampa</button>
    <small class="campo__ajuda">Qual arte e quantas vieram impressas. Os metros são calculados sozinhos.</small></fieldset>`;
}

function lerEstampasDoFilme(formulario) {
  return [...formulario.querySelectorAll('.linha-estampa-filme')]
    .map((linha) => ({ arteId: linha.querySelector('[data-filme-arte]').value, quantidade: Math.trunc(lerNumero(linha.querySelector('[data-filme-qtd]'))) }))
    .filter((e) => e.arteId && e.quantidade > 0);
}

function metrosDasEstampas(estampas, artes, dtf, larguraCm) {
  const cm = estampas.reduce((total, e) => total + consumoDaArteCm(artes.find((a) => a.id === e.arteId), dtf, larguraCm) * e.quantidade, 0);
  return Math.round((cm / CM_POR_METRO) * 100) / 100;
}

function vincularEstampasDoFilme(formulario, artes, dtf, aoMudar) {
  const metros = formulario.elements.metros;
  let metrosManuais = Boolean(metros.value);
  metros.addEventListener('input', () => { metrosManuais = Boolean(metros.value); });
  const recalcular = () => {
    const estampas = lerEstampasDoFilme(formulario);
    if (!metrosManuais && estampas.length) metros.value = metrosDasEstampas(estampas, artes, dtf, lerNumero(formulario.elements.larguraCm));
    aoMudar();
  };
  formulario.addEventListener('click', (evento) => {
    if (evento.target.closest('[data-adicionar-estampa-filme]')) {
      formulario.querySelector('[data-lista-estampas-filme]').insertAdjacentHTML('beforeend', htmlLinhaEstampaFilme(artes));
      recalcular();
    }
    const remover = evento.target.closest('[data-remover-estampa-filme]');
    if (remover) { remover.closest('.linha-estampa-filme').remove(); recalcular(); }
  });
  formulario.addEventListener('input', (evento) => { if (evento.target.matches('[data-filme-arte],[data-filme-qtd],[name=larguraCm]')) recalcular(); });
  formulario.addEventListener('change', (evento) => { if (evento.target.matches('[data-filme-arte]')) recalcular(); });
}

function abrirFormularioFilme(filme, contexto, recarregar, todasArtes = []) {
  const novo = !filme.id;
  const dtf = contexto.loja.config.dtf;
  const artes = todasArtes.filter((a) => a.ativo !== false || (filme.estampas || []).some((e) => e.arteId === a.id));
  abrirFormularioModal({
    titulo: novo ? 'Filme DTF comprado' : 'Editar filme',
    mensagemSucesso: 'Filme salvo.',
    html: `
      <form class="formulario" novalidate>
        <div class="grade-campos grade-campos--2">
          <label class="campo campo--largo"><span class="campo__rotulo">Identificação</span><input class="campo__entrada" name="nome" maxlength="60" value="${escaparHtml(filme.nome || '')}" placeholder="Ex.: Gráfica X · pedido 12/12" required></label>
          <label class="campo"><span class="campo__rotulo">Metros comprados</span><input class="campo__entrada" type="number" min="0.01" step="0.01" name="metros" value="${filme.comprimentoCm ? filme.comprimentoCm / CM_POR_METRO : ''}" required></label>
          <label class="campo"><span class="campo__rotulo">Valor total pago (R$)</span><input class="campo__entrada" type="number" min="0" step="0.01" name="precoTotal" value="${filme.precoTotal ?? ''}" required></label>
          <label class="campo"><span class="campo__rotulo">Largura do filme (cm)</span><input class="campo__entrada" type="number" min="1" step="0.1" name="larguraCm" value="${filme.larguraCm ?? dtf.larguraFilmeCm}" required></label>
          <label class="campo"><span class="campo__rotulo">Avisar quando restar (cm)</span><input class="campo__entrada" type="number" min="0" step="1" name="alertaCm" value="${filme.alertaCm ?? dtf.alertaCm}"></label>
        </div>
        ${htmlEstampasDoFilme(filme, artes)}
        <p class="previa-lucro" data-previa hidden></p>
        ${htmlAcoesFormulario('Salvar filme')}
      </form>`,
    aoAbrir: (formulario) => {
      const atualizar = () => {
        const metros = lerNumero(formulario.elements.metros);
        const estampas = lerEstampasDoFilme(formulario).reduce((t, e) => t + e.quantidade, 0);
        const total = lerNumero(formulario.elements.precoTotal);
        const partes = [
          metros > 0 && total > 0 ? `Sai a <strong>${formatarMoeda(total / metros)}</strong> o metro` : '',
          estampas > 0 && total > 0 ? `<strong>${formatarMoeda(total / estampas)}</strong> por estampa (${estampas} no filme)` : '',
        ].filter(Boolean);
        const previa = formulario.querySelector('[data-previa]');
        previa.innerHTML = partes.join(' · ');
        previa.hidden = !partes.length;
      };
      formulario.addEventListener('input', atualizar);
      if (artes.length) vincularEstampasDoFilme(formulario, artes, dtf, atualizar);
      atualizar();
    },
    aoEnviar: async (formulario) => {
      const c = formulario.elements;
      const comprimentoCm = arredondar(lerNumero(c.metros) * CM_POR_METRO);
      const dados = { id: filme.id, nome: c.nome.value.trim(), comprimentoCm, precoTotal: lerNumero(c.precoTotal), larguraCm: lerNumero(c.larguraCm), alertaCm: lerNumero(c.alertaCm), estampas: lerEstampasDoFilme(formulario) };
      if (novo) dados.restanteCm = comprimentoCm;
      await salvarFilmeDtf(contexto.loja.id, dados);
      recarregar();
    },
  });
}

function abrirFormularioArte(arte, contexto, dados, recarregar) {
  const dtf = contexto.loja.config.dtf;
  const precoMetro = precoMetroDeReferencia(dados.filmes, dtf);
  abrirFormularioModal({
    titulo: arte.id ? 'Editar arte' : 'Nova arte',
    mensagemSucesso: 'Arte salva.',
    html: `
      <form class="formulario" novalidate>
        <div class="grade-campos grade-campos--3">
          <label class="campo campo--largo"><span class="campo__rotulo">Nome da arte</span><input class="campo__entrada" name="nome" maxlength="60" value="${escaparHtml(arte.nome || '')}" placeholder="Ex.: Lua grande costas" required></label>
          <label class="campo"><span class="campo__rotulo">Estampas por metro</span><input class="campo__entrada" type="number" min="0.1" step="0.1" name="porMetro" value="${arte.porMetro || ''}" placeholder="Ex.: 4"></label>
          <label class="campo"><span class="campo__rotulo">Largura (cm)</span><input class="campo__entrada" type="number" min="0.5" step="0.1" name="larguraCm" value="${arte.larguraCm ?? ''}"></label>
          <label class="campo"><span class="campo__rotulo">Altura (cm)</span><input class="campo__entrada" type="number" min="0.5" step="0.1" name="alturaCm" value="${arte.alturaCm ?? ''}"></label>
        </div>
        <p class="nota">Sabe quantas estampas a gráfica encaixa no metro? Preencha isso, é o mais exato. Se não, coloque o tamanho e o sistema calcula o encaixe.</p>
        <p class="previa-lucro" data-previa></p>
        ${htmlAcoesFormulario('Salvar arte')}
      </form>`,
    aoAbrir: (formulario) => {
      const atualizar = () => {
        const c = formulario.elements;
        const medidas = { porMetro: lerNumero(c.porMetro), larguraCm: lerNumero(c.larguraCm), alturaCm: lerNumero(c.alturaCm) };
        const temPorMetro = medidas.porMetro > 0;
        c.larguraCm.required = !temPorMetro;
        c.alturaCm.required = !temPorMetro;
        formulario.querySelector('[data-previa]').innerHTML = temPorMetro || (medidas.larguraCm && medidas.alturaCm)
          ? `${temPorMetro ? '' : `Cabem ~<strong>${estampasPorMetro(medidas, dtf)}</strong> por metro · `}Gasta <strong>${formatarComprimento(consumoDaArteCm(medidas, dtf))}</strong> de filme · custa <strong>${formatarMoeda(custoDaArte(medidas, dtf, precoMetro))}</strong> por aplicação (metro a ${formatarMoeda(precoMetro)})${htmlAnaliseEncaixe(medidas, dtf, precoMetro)}`
          : 'Informe quantas cabem no metro ou largura e altura da arte.';
      };
      formulario.addEventListener('input', atualizar);
      atualizar();
    },
    aoEnviar: async (formulario) => {
      const c = formulario.elements;
      await salvarArteDtf(contexto.loja.id, { id: arte.id, nome: c.nome.value.trim(), porMetro: lerNumero(c.porMetro), larguraCm: lerNumero(c.larguraCm), alturaCm: lerNumero(c.alturaCm) });
      recarregar();
    },
  });
}

function abrirAjustesDtf(contexto, recarregar) {
  const dtf = contexto.loja.config.dtf;
  const campo = (nome, rotulo, ajuda, passo = '0.01') => `
    <label class="campo"><span class="campo__rotulo">${rotulo}</span>
      <input class="campo__entrada" type="number" min="0" step="${passo}" name="${nome}" value="${dtf[nome]}">
      <small class="campo__ajuda">${ajuda}</small></label>`;
  abrirFormularioModal({
    titulo: 'Ajustes do DTF',
    mensagemSucesso: 'Ajustes salvos.',
    html: `
      <form class="formulario" novalidate>
        <div class="grade-campos grade-campos--2">
          ${campo('larguraFilmeCm', 'Largura padrão do filme (cm)', 'O mais comum é 58 ou 60 cm.', '0.1')}
          ${campo('precoMetroPadrao', 'Preço do metro (R$)', 'Usado enquanto não houver filme cadastrado.')}
          ${campo('perdaPct', 'Perda de encaixe (%)', 'Só usada se a arte for maior que a largura do filme.', '1')}
          ${campo('custoPrensagem', 'Custo por prensagem (R$)', 'Energia + papel siliconado + tempo por aplicação.')}
          ${campo('alertaCm', 'Avisar filme com menos de (cm)', 'Padrão para rolos novos.', '1')}
          ${campo('espacamentoCm', 'Espaço entre artes (cm)', 'Usado para calcular quantas cabem no metro.', '0.1')}
        </div>
        ${htmlAcoesFormulario('Salvar ajustes')}
      </form>`,
    aoEnviar: async (formulario) => {
      const c = formulario.elements;
      const novo = Object.fromEntries(['larguraFilmeCm', 'precoMetroPadrao', 'perdaPct', 'custoPrensagem', 'alertaCm', 'espacamentoCm'].map((k) => [k, lerNumero(c[k])]));
      await salvarDadosLoja(contexto.loja.id, { 'config.dtf': novo });
      const config = { ...contexto.loja.config, dtf: novo };
      contexto.atualizarLoja({ config });
      contexto.loja = { ...contexto.loja, config };
      recarregar();
    },
  });
}

function abrirPerdaOuMedida(filme, tipo, contexto, recarregar) {
  const ehPerda = tipo === 'perda';
  abrirFormularioModal({
    titulo: ehPerda ? `Perda: ${filme.nome}` : `Medir: ${filme.nome}`,
    mensagemSucesso: ehPerda ? 'Perda registrada.' : 'Filme ajustado.',
    html: `
      <form class="formulario" novalidate>
        <label class="campo"><span class="campo__rotulo">${ehPerda ? 'Quanto de filme perdeu (cm)' : 'Quanto sobrou de verdade (cm)'}</span>
          <input class="campo__entrada" type="number" min="0" step="0.1" name="cm" required>
          <small class="campo__ajuda">${ehPerda ? 'Estampa que descolou, queimou, saiu torta…' : `O sistema calcula ${formatarComprimento(filme.restanteCm)}.`}</small></label>
        ${ehPerda ? '<label class="campo"><span class="campo__rotulo">Motivo (opcional)</span><input class="campo__entrada" name="descricao" maxlength="80"></label>' : ''}
        ${htmlAcoesFormulario(ehPerda ? 'Registrar perda' : 'Ajustar')}
      </form>`,
    aoEnviar: async (formulario) => {
      const cm = lerNumero(formulario.elements.cm);
      if (ehPerda) await registrarPerdaDtf(contexto.loja.id, filme.id, cm, formulario.elements.descricao.value.trim());
      else await ajustarFilmeDtf(contexto.loja.id, filme, cm);
      recarregar();
    },
  });
}

/* ---------- Estampar ---------- */
function opcoesVariacao(produto, selecionada) {
  return Object.keys(produto?.estoque || { UN: 0 }).map((v) => `<option value="${escaparHtml(v)}" ${v === selecionada ? 'selected' : ''}>${v === 'UN' ? 'Único' : escaparHtml(v)} (tem ${produto?.estoque?.[v] ?? 0})</option>`).join('');
}

/** Prefere o rolo que veio com a arte do produto; senão, o que tem mais filme. */
function filmeDoProduto(produto, filmesAtivos) {
  const artesDoProduto = new Set((produto?.estampas || []).map((e) => e.arteId));
  return filmesAtivos.find((f) => (f.estampas || []).some((e) => artesDoProduto.has(e.arteId))) || filmesAtivos[0];
}

function htmlFormularioEstampar(estampadas, filmes, inicial) {
  const produto = estampadas.find((p) => p.id === inicial.produtoId) || estampadas[0];
  const filmesAtivos = filmes.filter((f) => f.ativo !== false).sort((a, b) => b.restanteCm - a.restanteCm);
  return `
    <form class="formulario" novalidate>
      <div class="grade-campos grade-campos--2">
        <label class="campo campo--largo"><span class="campo__rotulo">Peça estampada</span>
          <select class="campo__entrada" name="produtoId">${estampadas.map((p) => `<option value="${p.id}" ${p.id === produto.id ? 'selected' : ''}>${escaparHtml(p.nome)}${ehEstampada(p) ? '' : ' (sem peça lisa ligada)'}${p.ativo === false ? ' (inativo)' : ''}</option>`).join('')}</select></label>
        <label class="campo"><span class="campo__rotulo">Variação</span><select class="campo__entrada" name="variacao">${opcoesVariacao(produto, inicial.variacao)}</select></label>
        <label class="campo"><span class="campo__rotulo">Quantidade estampada</span><input class="campo__entrada" type="number" min="1" step="1" name="quantidade" value="1" required></label>
        <label class="campo"><span class="campo__rotulo">Tirar da peça lisa</span><select class="campo__entrada" name="variacaoBase"></select></label>
        <label class="campo"><span class="campo__rotulo">Filme usado</span>
          <select class="campo__entrada" name="filmeId"><option value="">— Não descontar filme —</option>
            ${filmesAtivos.map((f) => `<option value="${f.id}" ${f === filmeDoProduto(produto, filmesAtivos) ? 'selected' : ''}>${escaparHtml(f.nome)} — ${formatarComprimento(f.restanteCm)}</option>`).join('')}</select></label>
      </div>
      <div class="detalhe-custo" data-previa></div>
      ${htmlAcoesFormulario('Estampar')}
    </form>`;
}

function lerEstampagem(formulario, dados, configDtf) {
  const c = formulario.elements;
  const produto = dados.produtos.find((p) => p.id === c.produtoId.value);
  const base = dados.produtos.find((p) => p.id === produto?.baseId);
  const quantidade = Math.trunc(lerNumero(c.quantidade));
  return {
    produto, base, quantidade,
    variacao: c.variacao.value,
    variacaoBase: c.variacaoBase.value,
    filme: dados.filmes.find((f) => f.id === c.filmeId.value),
    consumoCm: consumoDasEstampasCm(produto?.estampas, dados.artes, configDtf, quantidade),
  };
}

function atualizarFormularioEstampar(formulario, dados, configDtf, trocouProduto) {
  const c = formulario.elements;
  const produto = dados.produtos.find((p) => p.id === c.produtoId.value);
  const base = dados.produtos.find((p) => p.id === produto?.baseId);
  if (trocouProduto) {
    c.variacao.innerHTML = opcoesVariacao(produto);
    const ativos = dados.filmes.filter((f) => f.ativo !== false).sort((a, b) => b.restanteCm - a.restanteCm);
    c.filmeId.value = filmeDoProduto(produto, ativos)?.id || '';
  }
  const anterior = c.variacaoBase.value;
  c.variacaoBase.innerHTML = base ? opcoesVariacao(base, trocouProduto || !anterior ? c.variacao.value : anterior) : '';
  const e = lerEstampagem(formulario, dados, configDtf);
  const lisasDisponiveis = base?.estoque?.[e.variacaoBase] ?? 0;
  const custoFilme = e.filme ? (e.consumoCm / CM_POR_METRO) * precoMetroDoFilme(e.filme) : 0;
  const avisos = [
    lisasDisponiveis < e.quantidade ? `Só tem ${lisasDisponiveis} lisa(s) ${escaparHtml(e.variacaoBase)} — o estoque da lisa vai ficar negativo.` : '',
    e.filme && e.filme.restanteCm < e.consumoCm ? 'O filme escolhido não tem comprimento suficiente.' : '',
    !produto?.estampas?.length ? 'Esse produto não tem artes ligadas: não vai descontar filme.' : '',
  ].filter(Boolean);
  formulario.querySelector('[data-previa]').innerHTML = `
    <div class="detalhe-custo__partes">
      <span>Lisa: <strong>${escaparHtml(base?.nome || '—')}</strong></span>
      <span>Filme <strong>${formatarComprimento(e.consumoCm)}</strong></span>
      <span>Custo do filme <strong>${formatarMoeda(custoFilme)}</strong></span>
    </div>
    ${avisos.map((a) => `<div class="detalhe-custo__consumo texto-alerta">⚠ ${a}</div>`).join('')}`;
}

/** Toda peça do tipo Estampada entra na lista (inclusive inativa ou sem lisa ligada, com aviso). */
function pecasEstampadas(produtos) {
  return produtos.filter((p) => p.tipoPeca === TIPOS_PECA.ESTAMPADA)
    .sort((a, b) => Number(ehEstampada(b)) - Number(ehEstampada(a)) || String(a.nome).localeCompare(String(b.nome)));
}

function abrirEstampar(inicial, contexto, dados, recarregar) {
  const configDtf = contexto.loja.config.dtf;
  const estampadas = pecasEstampadas(dados.produtos);
  abrirFormularioModal({
    titulo: 'Estampar',
    mensagemSucesso: 'Estampagem registrada: lisa e filme baixados, estampada no estoque.',
    html: htmlFormularioEstampar(estampadas, dados.filmes, inicial),
    aoAbrir: (formulario) => {
      formulario.addEventListener('change', (evento) => atualizarFormularioEstampar(formulario, dados, configDtf, evento.target.name === 'produtoId'));
      formulario.addEventListener('input', () => atualizarFormularioEstampar(formulario, dados, configDtf, false));
      atualizarFormularioEstampar(formulario, dados, configDtf, false);
    },
    aoEnviar: async (formulario) => {
      const e = lerEstampagem(formulario, dados, configDtf);
      if (!e.base) throw new Error('Esse produto não tem peça lisa ligada. Edite o produto e escolha a lisa.');
      if (!(e.quantidade > 0)) throw new Error('Informe a quantidade.');
      await registrarProducaoDtf(contexto.loja.id, {
        produtoId: e.produto.id, nomeProduto: e.produto.nome, variacao: e.variacao, baseId: e.base.id, variacaoBase: e.variacaoBase,
        quantidade: e.quantidade, filmeId: e.filme?.id || null, consumoCm: e.consumoCm,
      });
      recarregar();
    },
  });
}

/* ---------- Montagem ---------- */
async function carregarDados(lojaId) {
  const hoje = new Date();
  const [produtos, filmes, artes, movimentos] = await Promise.all([
    listarProdutos(lojaId), listarFilmesDtf(lojaId), listarArtesDtf(lojaId),
    listarMovimentosDtf(lojaId, new Date(hoje.getTime() - DIAS_HISTORICO * MS_POR_DIA), new Date(hoje.getTime() + MS_POR_DIA)),
  ]);
  return { produtos, filmes, artes, movimentos };
}

function textoDesfazer(movimento) {
  if (movimento.tipo === 'producao') return `Desfazer "${movimento.descricao}"? As peças lisas e o filme voltam pro estoque e as estampadas saem.`;
  if (movimento.tipo === 'perda') return 'Desfazer esta perda? O filme volta pro rolo.';
  return 'Desfazer este ajuste? O rolo volta à medida anterior.';
}

function vincularAcoes(container, contexto, obterDados, recarregar) {
  container.addEventListener('click', (evento) => {
    const dados = obterDados();
    if (!dados) return;
    const estampar = evento.target.closest('[data-estampar]');
    if (estampar) {
      if (!pecasEstampadas(dados.produtos).length) return;
      abrirEstampar({ produtoId: estampar.dataset.estampar, variacao: estampar.dataset.variacao }, contexto, dados, recarregar);
      return;
    }
    const botao = evento.target.closest('[data-acao]');
    if (!botao) return;
    const filme = dados.filmes.find((f) => f.id === botao.dataset.id);
    const arte = dados.artes.find((a) => a.id === botao.dataset.id);
    const movimento = dados.movimentos.find((m) => m.id === botao.dataset.id);
    const lojaId = contexto.loja.id;
    const acoes = {
      'novo-filme': () => abrirFormularioFilme({}, contexto, recarregar, obterDados()?.artes),
      'editar-filme': () => abrirFormularioFilme(filme, contexto, recarregar, obterDados()?.artes),
      'nova-arte': () => abrirFormularioArte({}, contexto, dados, recarregar),
      'editar-arte': () => abrirFormularioArte(arte, contexto, dados, recarregar),
      'remover-arte': () => executarAcao({ pergunta: `Remover a arte "${arte.nome}"?`, textoConfirmar: 'Remover', sucesso: 'Arte removida.', acao: () => arquivarArteDtf(lojaId, arte.id), recarregar }),
      ajustes: () => abrirAjustesDtf(contexto, recarregar),
      perda: () => abrirPerdaOuMedida(filme, 'perda', contexto, recarregar),
      medir: () => abrirPerdaOuMedida(filme, 'medir', contexto, recarregar),
      arquivar: () => executarAcao({ acao: () => arquivarFilmeDtf(lojaId, filme.id, false), sucesso: 'Rolo arquivado.', recarregar }),
      reativar: () => executarAcao({ acao: () => arquivarFilmeDtf(lojaId, filme.id, true), sucesso: 'Rolo reativado.', recarregar }),
      'excluir-filme': () => executarAcao({
        pergunta: `Excluir "${filme.nome}" de vez? O rolo e o histórico dele somem. Se só acabou, prefira arquivar (⤓).`,
        textoConfirmar: 'Excluir', sucesso: 'Filme excluído.', acao: () => excluirFilmeDtf(lojaId, filme.id), recarregar,
      }),
      desfazer: () => executarAcao({
        pergunta: textoDesfazer(movimento), textoConfirmar: 'Desfazer', sucesso: 'Desfeito.',
        acao: () => desfazerMovimentoDtf(lojaId, movimento, dados), recarregar,
      }),
    };
    acoes[botao.dataset.acao]?.();
  });
}

export async function montar(conteudo, contexto) {
  // Elemento novo a cada visita: o #conteudo do roteador é reaproveitado e acumularia ouvintes.
  const container = document.createElement('div');
  container.className = 'pilha';
  conteudo.replaceChildren(container);
  container.innerHTML = `
    <div class="barra-acoes">
      <div class="abas" role="tablist" aria-label="Áreas do DTF">${htmlAbasDtf()}</div>
      <div class="barra-acoes__botoes"><button type="button" class="botao botao--primario" data-estampar="" data-estampar-topo ${abaLembrada === 'estampar' ? 'hidden' : ''}>＋ Estampar</button></div>
    </div>
    <div class="pilha" id="area-dtf">${estadoCarregando()}</div>`;
  const area = container.querySelector('#area-dtf');
  let dados = null;

  const mostrar = () => renderizar(area, dados, contexto.loja.config.dtf, contexto.loja.config.gestao.estoqueMinimo);

  async function recarregar() {
    try {
      dados = await carregarDados(contexto.loja.id);
      if (contexto.estaAtiva()) mostrar();
    } catch (erro) {
      area.innerHTML = estadoVazio(mensagemDeErro(erro));
    }
  }

  container.querySelector('.abas').addEventListener('click', (evento) => {
    const botao = evento.target.closest('[data-aba]');
    if (!botao || !ABAS_DTF[botao.dataset.aba]) return;
    abaLembrada = botao.dataset.aba;
    container.querySelectorAll('[data-aba]').forEach((b) => b.setAttribute('aria-selected', String(b === botao)));
    container.querySelector('[data-estampar-topo]').hidden = abaLembrada === 'estampar';
    if (dados) mostrar();
  });

  vincularAcoes(container, contexto, () => dados, recarregar);
  container.addEventListener('click', (evento) => {
    if (!evento.target.closest('[data-estampar=""]')) return;
    if (dados && !pecasEstampadas(dados.produtos).length) {
      abrirFormularioModal({
        titulo: 'Nenhuma peça estampada ainda',
        html: `<form class="formulario"><p class="modal__texto">Em <a href="#produtos">Produtos</a>, cadastre a peça lisa (tipo "Lisa") e depois a estampada (tipo "Estampada"), escolhendo a lisa e as artes.</p>
          <div class="modal__acoes"><button type="button" class="botao botao--primario" data-cancelar>Entendi</button></div></form>`,
        aoEnviar: async () => {},
      });
    }
  });
  await recarregar();
}
