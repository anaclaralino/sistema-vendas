/* ==========================================================================
   Painel: sessão, identidade da loja e roteamento por hash.
   ========================================================================== */
import { observarSessao, sair } from './servicos/autenticacao.js';
import { obterPerfil, obterOuCriarLoja } from './servicos/repositorio.js';
import { TIPOS_LOJA } from './nucleo/calculos.js';
import { escaparHtml, mensagemDeErro, mostrarToast } from './nucleo/interface.js';
import * as telaRelatorios from './telas/relatorios.js';
import * as telaNovaVenda from './telas/nova-venda.js';
import * as telaVendas from './telas/vendas.js';
import * as telaProdutos from './telas/produtos.js';
import * as telaDespesas from './telas/despesas.js';
import * as telaConfiguracoes from './telas/configuracoes.js';
import * as telaFilamentos from './telas/filamentos.js';
import * as telaGestao from './telas/gestao.js';
import * as telaDtf from './telas/dtf.js';
import * as telaInicio from './telas/inicio.js';
import * as telaPedidosSite from './telas/pedidos-site.js';
import * as telaSite from './telas/site.js';

/* ---------- Constantes ---------- */
const PAGINA_LOGIN = 'index.html';
const TELA_INICIAL = 'inicio';
const SEPARADOR_ACAO = '?';
const PREFIXO_ABA = 'aba-';
const TELAS = {
  inicio: { titulo: 'Início', modulo: telaInicio },
  relatorios: { titulo: 'Relatórios', modulo: telaRelatorios },
  gestao: { titulo: 'Gestão', modulo: telaGestao },
  'nova-venda': { titulo: 'Nova venda', modulo: telaNovaVenda },
  vendas: { titulo: 'Vendas', modulo: telaVendas },
  'pedidos-site': { titulo: 'Pedidos do site', modulo: telaPedidosSite },
  produtos: { titulo: 'Produtos', modulo: telaProdutos },
  filamentos: { titulo: 'Filamentos', modulo: telaFilamentos, soLoja: TIPOS_LOJA.IMPRESSAO_3D },
  lisas: { titulo: 'Blusas lisas', modulo: { montar: telaProdutos.montarLisas }, soLoja: TIPOS_LOJA.ROUPAS },
  dtf: { titulo: 'DTF', modulo: telaDtf, soLoja: TIPOS_LOJA.ROUPAS },
  despesas: { titulo: 'Despesas', modulo: telaDespesas },
  site: { titulo: 'Site', modulo: telaSite },
  configuracoes: { titulo: 'Configurações', modulo: telaConfiguracoes },
};
/* Menu de cada loja. Um item pode reunir várias telas, mostradas como abas (subnav). */
const MENU_3D = [
  { icone: '⌂', rotulo: 'Início', telas: ['inicio'], inferior: true },
  { icone: '▦', rotulo: 'Estoque', telas: ['produtos', 'filamentos'], inferior: true },
  { icone: '＋', rotulo: 'Vender', telas: ['nova-venda'], destaque: true, inferior: true },
  { icone: '☰', rotulo: 'Vendas', telas: ['vendas', 'pedidos-site'], inferior: true },
  { icone: '◈', rotulo: 'Gestão', telas: ['gestao', 'relatorios', 'despesas'], inferior: true },
  { icone: '◐', rotulo: 'Site', telas: ['site'] },
  { icone: '⚙', rotulo: 'Ajustes', telas: ['configuracoes'] },
];
const MENU_MODA = [
  { icone: '⌂', rotulo: 'Início', telas: ['inicio'], inferior: true },
  { icone: '▦', rotulo: 'Estoque', telas: ['produtos', 'lisas', 'dtf'], inferior: true },
  { icone: '＋', rotulo: 'Vender', telas: ['nova-venda'], destaque: true, inferior: true },
  { icone: '☰', rotulo: 'Vendas', telas: ['vendas', 'pedidos-site'], inferior: true },
  { icone: '◈', rotulo: 'Gestão', telas: ['gestao', 'relatorios', 'despesas'], inferior: true },
  { icone: '◐', rotulo: 'Site', telas: ['site'] },
  { icone: '⚙', rotulo: 'Ajustes', telas: ['configuracoes'] },
];
const ROTULO_SUBNAV = { vendas: 'Vendas', 'pedidos-site': 'Pedidos do site', produtos: 'Produtos', lisas: 'Blusas lisas', dtf: 'Estampar (DTF)', filamentos: 'Filamentos', gestao: 'Painel', relatorios: 'Relatórios', despesas: 'Despesas' };
/* Ações rápidas (#tela?acao): botão da tela que deve ser clicado ao abrir. */
const ACOES_RAPIDAS = {
  'novo-produto': '#botao-novo-produto',
  'nova-despesa': '#botao-nova-despesa',
  'novo-rolo': '#botao-novo-rolo',
  estampar: '[data-estampar=""]:not([hidden])',
};

const NOMES_TIPO_LOJA = {
  [TIPOS_LOJA.IMPRESSAO_3D]: 'Impressão 3D',
  [TIPOS_LOJA.ROUPAS]: 'Moda',
};

const contexto = {
  perfil: null,
  loja: null,
  navegar: (tela) => { window.location.hash = tela; },
  atualizarLoja: (dados) => { contexto.loja = { ...contexto.loja, ...dados }; aplicarIdentidade(); },
};

const conteudo = document.getElementById('conteudo');
let montagemAtual = 0;

/* ---------- Identidade ---------- */
function aplicarIdentidade() {
  const { loja, perfil } = contexto;
  document.body.dataset.tema = loja.tipo === TIPOS_LOJA.ROUPAS ? 'linove' : 'impressao3d';
  document.getElementById('nome-loja').textContent = loja.nome;
  document.getElementById('tipo-loja').textContent = NOMES_TIPO_LOJA[loja.tipo] || '';
  document.getElementById('nome-usuario').textContent = perfil.nome || '';
  document.title = `${loja.nome} — Controle de Vendas`;
  montarMenus();
}

/* ---------- Menus ---------- */
function menuDaLoja() {
  return contexto.loja.tipo === TIPOS_LOJA.ROUPAS ? MENU_MODA : MENU_3D;
}

function htmlLinkMenu(item, classe) {
  const destaque = item.destaque ? ` ${classe}--destaque` : '';
  return `<a class="${classe}${destaque}" href="#${item.telas[0]}" data-grupo="${item.telas.join(' ')}" title="${item.rotulo}">
    <span class="${classe}-icone" aria-hidden="true">${item.icone}</span><span class="${classe}-rotulo">${item.rotulo}</span></a>`;
}

/* ---------- Menu lateral recolhível (computador) ---------- */
const CHAVE_MENU_RECOLHIDO = 'menuRecolhido';

function aplicarMenuRecolhido(recolhido) {
  document.body.classList.toggle('menu-recolhido', recolhido);
  const botao = document.getElementById('botao-recolher');
  botao.textContent = recolhido ? '»' : '«';
  botao.setAttribute('aria-pressed', String(recolhido));
  botao.setAttribute('aria-label', recolhido ? 'Expandir menu' : 'Recolher menu');
  botao.title = botao.getAttribute('aria-label');
}

function iniciarRecolherMenu() {
  let recolhido = false;
  try { recolhido = localStorage.getItem(CHAVE_MENU_RECOLHIDO) === '1'; } catch (erro) { /* sem armazenamento */ }
  aplicarMenuRecolhido(recolhido);
  document.getElementById('botao-recolher').addEventListener('click', () => {
    recolhido = !document.body.classList.contains('menu-recolhido');
    aplicarMenuRecolhido(recolhido);
    try { localStorage.setItem(CHAVE_MENU_RECOLHIDO, recolhido ? '1' : '0'); } catch (erro) { /* sem armazenamento */ }
  });
}

function montarMenus() {
  const menu = menuDaLoja();
  document.getElementById('menu-lateral').innerHTML = menu.map((item) => htmlLinkMenu(item, 'lateral__link')).join('');
  const inferior = menu.filter((item) => item.inferior);
  const barra = document.getElementById('barra-inferior');
  barra.innerHTML = inferior.map((item) => htmlLinkMenu(item, 'barra-inferior__link')).join('');
  barra.hidden = inferior.length === 0;
  document.body.classList.toggle('com-barra-inferior', inferior.length > 0);
}

function grupoDaTela(nome) {
  return menuDaLoja().find((item) => item.telas.includes(nome));
}

function montarSubnav(nome) {
  const subnav = document.getElementById('subnav');
  const telas = (grupoDaTela(nome)?.telas || []).filter(telaPermitida);
  subnav.hidden = telas.length < 2;
  subnav.innerHTML = telas.length < 2 ? '' : `<div class="abas abas--rolagem subnav__abas" role="tablist">${telas.map((tela) => `
    <a class="abas__item" role="tab" href="#${tela}" aria-selected="${tela === nome}">${ROTULO_SUBNAV[tela] || TELAS[tela].titulo}</a>`).join('')}</div>`;
}

/* ---------- Menu mobile ---------- */
function alternarMenu(aberto) {
  document.getElementById('lateral').classList.toggle('lateral--aberta', aberto);
  document.getElementById('sombra-menu').hidden = !aberto;
  document.getElementById('botao-menu').setAttribute('aria-expanded', String(aberto));
}

function configurarMenu() {
  const botao = document.getElementById('botao-menu');
  botao.addEventListener('click', () => alternarMenu(botao.getAttribute('aria-expanded') !== 'true'));
  document.getElementById('sombra-menu').addEventListener('click', () => alternarMenu(false));
  document.getElementById('botao-sair').addEventListener('click', aoSair);
  iniciarRecolherMenu();
}

async function aoSair() {
  try {
    await sair();
    window.location.replace(PAGINA_LOGIN);
  } catch (erro) {
    mostrarToast(mensagemDeErro(erro), 'erro');
  }
}

/* ---------- Roteamento ---------- */
function telaPermitida(nome) {
  const tela = TELAS[nome];
  return Boolean(tela) && (!tela.soLoja || tela.soLoja === contexto.loja.tipo);
}

function lerHash() {
  const [nome, acao = ''] = window.location.hash.replace('#', '').split(SEPARADOR_ACAO);
  return { nome: telaPermitida(nome) ? nome : TELA_INICIAL, acao };
}

function marcarLinkAtivo(nome) {
  document.querySelectorAll('[data-grupo]').forEach((link) => {
    const ativo = link.dataset.grupo.split(' ').includes(nome);
    link.classList.toggle(`${link.classList[0]}--ativo`, ativo);
    if (ativo) link.setAttribute('aria-current', 'page');
    else link.removeAttribute('aria-current');
  });
}

function executarAcaoRapida(nome, acao) {
  if (!acao) return;
  history.replaceState(null, '', `#${nome}`);
  const seletor = acao.startsWith(PREFIXO_ABA) ? `[data-aba="${acao.slice(PREFIXO_ABA.length)}"]` : ACOES_RAPIDAS[acao];
  const botao = seletor && conteudo.querySelector(seletor);
  if (botao && !botao.disabled) botao.click();
}

async function abrirTela() {
  const { nome, acao } = lerHash();
  const { titulo, modulo } = TELAS[nome];
  const idMontagem = ++montagemAtual;
  marcarLinkAtivo(nome);
  montarSubnav(nome);
  alternarMenu(false);
  document.getElementById('titulo-tela').textContent = titulo;
  conteudo.classList.remove('conteudo--entrando');
  conteudo.innerHTML = '';
  void conteudo.offsetWidth;
  conteudo.classList.add('conteudo--entrando');
  try {
    await modulo.montar(conteudo, { ...contexto, estaAtiva: () => idMontagem === montagemAtual });
    if (idMontagem === montagemAtual) executarAcaoRapida(nome, acao);
  } catch (erro) {
    if (idMontagem === montagemAtual) mostrarToast(mensagemDeErro(erro), 'erro');
  }
}

/* ---------- Inicialização ---------- */
function revelarApp() {
  document.getElementById('app').hidden = false;
  const abertura = document.getElementById('abertura');
  abertura.classList.add('abertura--saindo');
  abertura.addEventListener('transitionend', () => abertura.remove(), { once: true });
}

function mostrarErroFatal(erro) {
  const texto = document.getElementById('abertura-texto');
  texto.innerHTML = `${escaparHtml(mensagemDeErro(erro))}<br><button type="button" class="botao botao--fantasma botao--pequeno" id="botao-sair-erro">Sair</button>`;
  document.getElementById('botao-sair-erro').addEventListener('click', aoSair);
}

async function aoMudarSessao(usuario) {
  if (!usuario) {
    window.location.replace(PAGINA_LOGIN);
    return;
  }
  if (contexto.perfil) return;
  try {
    contexto.perfil = await obterPerfil(usuario.uid);
    contexto.loja = await obterOuCriarLoja(contexto.perfil);
    aplicarIdentidade();
    configurarMenu();
    window.addEventListener('hashchange', abrirTela);
    revelarApp();
    await abrirTela();
  } catch (erro) {
    mostrarErroFatal(erro);
  }
}

observarSessao(aoMudarSessao);
