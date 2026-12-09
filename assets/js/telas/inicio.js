/* ==========================================================================
   Início: o dia em um olhar — vender, o que vendeu hoje,
   o que precisa de atenção e atalhos para as tarefas mais comuns.
   ========================================================================== */
import { listarPedidosSite, STATUS_PEDIDO_SITE } from '../servicos/vitrine.js';
import {
  listarVendas, listarProdutos, listarContas, listarInsumos, listarPedidos, listarFilmesDtf, listarFilamentos,
  trocarRolosAcabados,
} from '../servicos/repositorio.js';
import {
  resumirVendas, montarAlertas, progressoMeta, TIPOS_LOJA, roloAcabando, papeisDosRolos,
} from '../nucleo/calculos.js';
import { avisarTrocas, htmlRolosAcabados, formatarGramas } from './filamentos.js';
import {
  escaparHtml, formatarMoeda, estadoCarregando, estadoVazio, mensagemDeErro,
} from '../nucleo/interface.js';

/* ---------- Constantes ---------- */
const MAXIMO_ALERTAS = 5;
const MAXIMO_ULTIMAS_VENDAS = 5;
const ICONES_ALERTA = { critico: '!', aviso: '•', info: 'i' };
const HORA_TARDE = 12;
const HORA_NOITE = 18;
/* Para onde cada alerta leva: aba da gestão, ou a tela do DTF no caso do filme. */
const DESTINO_ALERTA = {
  estoque: '#gestao?aba-estoque',
  reposicao: '#gestao?aba-reposicao',
  financeiro: '#gestao?aba-financeiro',
  visao: '#gestao',
};
const ATALHOS = {
  [TIPOS_LOJA.ROUPAS]: [
    { icone: '👕', rotulo: 'Novo produto', href: '#produtos?novo-produto' },
    { icone: '🎨', rotulo: 'Estampar peça', href: '#dtf?estampar' },
    { icone: '↧', rotulo: 'Lançar despesa', href: '#despesas?nova-despesa' },
    { icone: '◧', rotulo: 'Relatórios', href: '#relatorios' },
  ],
  [TIPOS_LOJA.IMPRESSAO_3D]: [
    { icone: '🧩', rotulo: 'Novo produto', href: '#produtos?novo-produto' },
    { icone: '🧵', rotulo: 'Novo rolo', href: '#filamentos?novo-rolo' },
    { icone: '↧', rotulo: 'Lançar despesa', href: '#despesas?nova-despesa' },
    { icone: '◧', rotulo: 'Relatórios', href: '#relatorios' },
  ],
};

/* ---------- Dados ---------- */
function inicioDoDia(data) {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate());
}

async function carregarDados(loja) {
  const lojaId = loja.id;
  const eh3d = loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
  const hoje = new Date();
  const inicioMes = new Date(hoje.getFullYear(), hoje.getMonth(), 1);
  const fimMes = new Date(hoje.getFullYear(), hoje.getMonth() + 1, 1);
  const [vendasMes, produtos, contas, insumos, pedidos, filmesDtf, rolos, pedidosSite] = await Promise.all([
    listarVendas(lojaId, inicioMes, fimMes),
    listarProdutos(lojaId), listarContas(lojaId), listarInsumos(lojaId), listarPedidos(lojaId),
    eh3d ? [] : listarFilmesDtf(lojaId), eh3d ? listarFilamentos(lojaId) : [],
    listarPedidosSite(lojaId).catch(() => []),
  ]);
  const vendasHoje = vendasMes.filter((v) => v.data >= inicioDoDia(hoje));
  const pedidosSiteNovos = pedidosSite.filter((p) => p.status === STATUS_PEDIDO_SITE.NOVO).length;
  return { hoje, vendasMes, vendasHoje, produtos, contas, insumos, pedidos, filmesDtf, rolos, pedidosSiteNovos };
}

/* ---------- HTML ---------- */
function saudacao(hoje) {
  const hora = hoje.getHours();
  if (hora >= HORA_NOITE) return 'Boa noite';
  return hora >= HORA_TARDE ? 'Boa tarde' : 'Bom dia';
}

function htmlCabecalho(nome, hoje) {
  const data = hoje.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const primeiroNome = (nome || '').split(' ')[0];
  return `
    <section class="inicio__topo">
      <div>
        <p class="inicio__data">${escaparHtml(data)}</p>
        <h2 class="inicio__ola">${saudacao(hoje)}${primeiroNome ? `, ${escaparHtml(primeiroNome)}` : ''}</h2>
      </div>
      <a class="botao botao--primario inicio__vender" href="#nova-venda"><span aria-hidden="true">＋</span> Nova venda</a>
    </section>`;
}

function htmlNumero(rotulo, valor, detalhe = '') {
  return `<article class="inicio__numero"><span class="inicio__rotulo">${rotulo}</span>
    <strong class="inicio__valor">${valor}</strong>${detalhe ? `<small>${detalhe}</small>` : ''}</article>`;
}

function htmlMetaMes(resumoMes, meta) {
  if (!(meta > 0)) return htmlNumero('No mês', formatarMoeda(resumoMes.faturamento), `${resumoMes.quantidade} venda(s)`);
  const progresso = progressoMeta(resumoMes.faturamento, meta);
  return `<article class="inicio__numero"><span class="inicio__rotulo">No mês</span>
    <strong class="inicio__valor">${formatarMoeda(resumoMes.faturamento)}</strong>
    <div class="inicio__barra" role="progressbar" aria-valuenow="${Math.round(progresso)}" aria-valuemin="0" aria-valuemax="100"><span style="width:${Math.min(progresso, 100)}%"></span></div>
    <small>${Math.round(progresso)}% da meta de ${formatarMoeda(meta)}</small></article>`;
}

function htmlNumeros(dados, meta) {
  const hoje = resumirVendas(dados.vendasHoje);
  const mes = resumirVendas(dados.vendasMes);
  return `<section class="inicio__numeros">
    ${htmlNumero('Vendido hoje', formatarMoeda(hoje.faturamento), `${hoje.quantidade} venda(s) · ${hoje.itensVendidos} peça(s)`)}
    ${htmlNumero('Lucro hoje', formatarMoeda(hoje.lucroBruto), 'antes das despesas')}
    ${htmlMetaMes(mes, meta)}
  </section>`;
}

function destinoDoAlerta(alerta) {
  if (alerta.destino) return alerta.destino;
  if (alerta.titulo.startsWith('Filme DTF')) return '#dtf?aba-filme';
  if (alerta.titulo.startsWith('Filamento')) return '#filamentos';
  return DESTINO_ALERTA[alerta.aba] || '#gestao';
}

function htmlAlertas(alertas) {
  const lista = alertas.slice(0, MAXIMO_ALERTAS);
  const resto = alertas.length - lista.length;
  const corpo = lista.length
    ? `<ul class="alertas">${lista.map((a) => `
        <li><a class="alerta alerta--${a.nivel} alerta--link" href="${destinoDoAlerta(a)}">
          <span class="alerta__icone" aria-hidden="true">${ICONES_ALERTA[a.nivel]}</span>
          <span class="alerta__texto"><strong>${escaparHtml(a.titulo)}</strong><small>${escaparHtml(a.detalhe)}</small></span>
          <span aria-hidden="true">›</span></a></li>`).join('')}</ul>
      ${resto > 0 ? `<a class="botao-link" href="#gestao">Ver mais ${resto} na Gestão</a>` : ''}`
    : '<p class="tudo-certo"><span aria-hidden="true">✓</span> Tudo em ordem por aqui.</p>';
  return `<section class="cartao"><div class="cartao__cabecalho"><h2 class="cartao__titulo">Precisa de atenção</h2></div>${corpo}</section>`;
}

function htmlAtalhos(tipoLoja) {
  return `<section class="inicio__atalhos">${(ATALHOS[tipoLoja] || ATALHOS[TIPOS_LOJA.ROUPAS]).map((a) => `
    <a class="atalho" href="${a.href}"><span class="atalho__icone" aria-hidden="true">${a.icone}</span>${a.rotulo}</a>`).join('')}</section>`;
}

function htmlItensVenda(venda) {
  return venda.itens.map((i) => `${i.quantidade}× ${escaparHtml(i.nome)}`).join(', ');
}

function htmlUltimasVendas(vendas) {
  const lista = vendas.slice(0, MAXIMO_ULTIMAS_VENDAS);
  const corpo = lista.length
    ? `<ul class="ultimas">${lista.map((v) => `
        <li class="ultimas__item"><span class="ultimas__hora">${v.data.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}</span>
          <span class="ultimas__itens">${htmlItensVenda(v)}</span><strong>${formatarMoeda(v.resumo.total)}</strong></li>`).join('')}</ul>`
    : '<p class="texto-suave">Nenhuma venda hoje ainda.</p>';
  return `<section class="cartao"><div class="cartao__cabecalho"><h2 class="cartao__titulo">Vendas de hoje</h2>
    <a class="botao-link" href="#vendas">Ver todas</a></div>${corpo}</section>`;
}

/* ---------- Filamentos (3D) ---------- */
function formatarPeso(gramas) {
  return formatarGramas(Math.max(Number(gramas) || 0, 0));
}

/** Junta os rolos ativos por material + cor; com 2+ rolos, diz qual está em uso e qual vai repor. */
function agruparFilamentos(rolos) {
  const papeis = papeisDosRolos(rolos);
  const grupos = new Map();
  rolos.filter((r) => r.ativo !== false).forEach((rolo) => {
    const chave = `${rolo.material}|${String(rolo.cor || '').trim()}`.toLowerCase();
    const grupo = grupos.get(chave) || { nome: `${rolo.material} · ${String(rolo.cor || '').trim()}`, restanteG: 0, capacidadeG: 0, rolos: [] };
    grupo.restanteG += Math.max(Number(rolo.restanteG) || 0, 0);
    grupo.capacidadeG += Number(rolo.pesoInicialG) || 0;
    grupo.rolos.push({ ...rolo, papel: papeis.get(rolo.id) || 'uso', acabando: roloAcabando(rolo) });
    grupos.set(chave, grupo);
  });
  return [...grupos.values()].map((g) => {
    const emUso = g.rolos.find((r) => r.papel === 'uso');
    return { ...g, acabando: Boolean(emUso?.acabando), temReposicao: g.rolos.some((r) => r.papel === 'reposicao') };
  }).sort((a, b) => Number(b.acabando && !b.temReposicao) - Number(a.acabando && !a.temReposicao)
    || Number(b.acabando) - Number(a.acabando) || a.nome.localeCompare(b.nome));
}

function htmlRolosDoGrupo(grupo) {
  if (grupo.rolos.length < 2) return '';
  const ordenados = [...grupo.rolos].sort((a, b) => Number(a.papel === 'reposicao') - Number(b.papel === 'reposicao'));
  return `<ul class="filamentos-inicio__rolos">${ordenados.map((r) => {
    const papel = r.papel === 'uso'
      ? `<span class="papel-rolo papel-rolo--uso${r.acabando ? ' papel-rolo--acabando' : ''}">${r.acabando ? 'Acabando' : 'Em uso'}</span>`
      : '<span class="papel-rolo papel-rolo--reposicao">Vai repor</span>';
    return `<li>${papel}<span>${escaparHtml(r.marca || 'Sem marca')}</span><b>${formatarPeso(r.restanteG)}</b></li>`;
  }).join('')}</ul>`;
}

function rotuloSituacao(grupo) {
  if (grupo.restanteG <= 0) return ' · <b>acabou, cadastre outro rolo</b>';
  if (!grupo.acabando) return '';
  return grupo.temReposicao ? ' · <b class="ok">reposição pronta</b>' : ' · <b>acabando</b>';
}

function htmlFilamentos(rolos) {
  const grupos = agruparFilamentos(rolos);
  const totalG = grupos.reduce((soma, g) => soma + g.restanteG, 0);
  const semReposicao = grupos.filter((g) => g.acabando && !g.temReposicao).length;
  const corpo = grupos.length
    ? `<ul class="filamentos-inicio">${grupos.map((g) => {
      const pct = g.capacidadeG ? Math.min((g.restanteG / g.capacidadeG) * 100, 100) : 0;
      const classe = g.acabando ? (g.temReposicao ? 'filamentos-inicio__item--repor' : 'filamentos-inicio__item--acabando') : '';
      return `<li class="filamentos-inicio__item ${classe}">
          <div class="filamentos-inicio__linha"><strong>${escaparHtml(g.nome)}</strong>
            <span>${formatarPeso(g.restanteG)}${g.rolos.length > 1 ? ` · ${g.rolos.length} rolos` : ''}${rotuloSituacao(g)}</span></div>
          <div class="filamentos-inicio__barra"><span style="width:${pct.toFixed(1)}%"></span></div>
          ${htmlRolosDoGrupo(g)}</li>`;
    }).join('')}</ul>`
    : '<p class="texto-suave">Nenhum rolo cadastrado ainda.</p>';
  return `<section class="cartao"><div class="cartao__cabecalho"><h2 class="cartao__titulo">Filamentos <small class="texto-suave">${formatarPeso(totalG)} no total${semReposicao ? ` · ${semReposicao} acabando sem reposição` : ''}</small></h2>
    <a class="botao-link" href="#filamentos">Ver rolos</a></div>${corpo}${htmlRolosAcabados(rolos, true)}</section>`;
}

/* ---------- Montagem ---------- */
export async function montar(container, contexto) {
  container.innerHTML = estadoCarregando();
  try {
    const eh3d = contexto.loja.tipo === TIPOS_LOJA.IMPRESSAO_3D;
    if (eh3d) avisarTrocas(await trocarRolosAcabados(contexto.loja).catch(() => null));
    const dados = await carregarDados(contexto.loja);
    if (!contexto.estaAtiva()) return;
    const gestao = contexto.loja.config.gestao || {};
    const alertas = montarAlertas({ ...dados, gestao, hoje: dados.hoje });
    if (dados.pedidosSiteNovos) {
      alertas.unshift({ nivel: 'critico', titulo: `Pedidos do site (${dados.pedidosSiteNovos})`, detalhe: 'Confira e lance a venda', destino: '#pedidos-site' });
    }
    container.innerHTML = `<div class="inicio">
      ${htmlCabecalho(contexto.perfil.nome, dados.hoje)}
      ${htmlNumeros(dados, Number(gestao.metaFaturamentoMensal) || 0)}
      ${htmlAtalhos(contexto.loja.tipo)}
      ${eh3d ? htmlFilamentos(dados.rolos) : ''}
      <div class="inicio__colunas">${htmlAlertas(alertas)}${htmlUltimasVendas(dados.vendasHoje)}</div>
    </div>`;
  } catch (erro) {
    container.innerHTML = estadoVazio(mensagemDeErro(erro));
  }
}
