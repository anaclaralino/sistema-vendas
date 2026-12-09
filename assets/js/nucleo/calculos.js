/* ==========================================================================
   Cálculos puros do sistema (sem Firebase, sem DOM) — fácil de testar.
   ========================================================================== */

/* ---------- Constantes ---------- */
export const TIPOS_LOJA = Object.freeze({
  IMPRESSAO_3D: 'impressao3d',
  ROUPAS: 'roupas',
});

export const FORMAS_PAGAMENTO = Object.freeze({
  dinheiro: 'Dinheiro',
  pix: 'Pix',
  debito: 'Débito',
  credito: 'Crédito à vista',
  parcelado: 'Crédito parcelado',
});

export const CATEGORIAS_DESPESA = Object.freeze([
  'Aluguel', 'Energia', 'Internet', 'Anúncios', 'Embalagens',
  'Salários', 'Manutenção', 'Impostos', 'Outros',
]);

export const VARIACAO_UNICA = 'UN';
const TAMANHOS_ROUPA_PADRAO = ['PP', 'P', 'M', 'G', 'GG', 'XG'];
const GRAMAS_POR_KG = 1000;
const WATTS_POR_KW = 1000;
const MESES_POR_SEMESTRE = 6;
const MESES_POR_ANO = 12;
const HORAS_POR_DIA = 24;

const TAXAS_PADRAO = Object.freeze({
  dinheiro: 0, pix: 0, debito: 1.99, credito: 4.98,
  parceladoBase: 5.59, parceladoPorParcela: 1.5,
});

/* Cada bandeira tem sua própria % no débito, crédito e parcelado. */
const BANDEIRAS_PADRAO = Object.freeze(['Visa', 'Mastercard', 'Elo', 'Hipercard', 'Amex']);
export const FORMAS_CARTAO = Object.freeze(['debito', 'credito', 'parcelado']);
export const CAMPOS_TAXA_BANDEIRA = Object.freeze(['debito', 'credito', 'parceladoBase', 'parceladoPorParcela']);

const IMPRESSAO_PADRAO = Object.freeze({
  precoKgFilamento: 120, precoKwh: 0.95, potenciaW: 350,
  desgastePorHora: 1.5, margemFalhaPct: 10, maoDeObraPorHora: 0, markupPadrao: 2.5,
});

const DTF_PADRAO = Object.freeze({
  larguraFilmeCm: 58, precoMetroPadrao: 70, perdaPct: 15, custoPrensagem: 0.8, alertaCm: 50, espacamentoCm: 1,
});

/* Divisão do lucro líquido do mês entre as três "caixinhas" (somam 100%). */
const DIVISAO_PADRAO = Object.freeze({ lojaPct: 50, salarioPct: 35, reservaPct: 15 });
const GESTAO_PADRAO = Object.freeze({
  metaFaturamentoMensal: 0, metaLucroMensal: 0, estoqueMinimo: 2, diasAvisoConta: 7, estoqueIdeal: 6,
});

/* ---------- Utilitários ---------- */
export function arredondar(valor) {
  return Math.round((Number(valor) || 0) * 100) / 100;
}

function numero(valor) {
  const convertido = Number(valor);
  return Number.isFinite(convertido) ? convertido : 0;
}

function somar(lista, extrair) {
  return lista.reduce((total, item) => total + numero(extrair(item)), 0);
}

/* ---------- Configuração da loja ---------- */
export function criarConfigPadrao(tipoLoja) {
  const ehRoupas = tipoLoja === TIPOS_LOJA.ROUPAS;
  return {
    taxas: mesclarTaxas(TAXAS_PADRAO),
    impressao: { ...IMPRESSAO_PADRAO },
    variacoes: ehRoupas ? [...TAMANHOS_ROUPA_PADRAO] : [VARIACAO_UNICA],
    gestao: { ...GESTAO_PADRAO },
    dtf: { ...DTF_PADRAO },
    divisao: { ...DIVISAO_PADRAO },
  };
}

export function idDaBandeira(nome) {
  return String(nome).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'bandeira';
}

/** Bandeiras iniciais herdam as taxas gerais de cartão que a loja já usava. */
function bandeirasIniciais(taxas) {
  return BANDEIRAS_PADRAO.map((nome) => ({
    id: idDaBandeira(nome), nome, ...Object.fromEntries(CAMPOS_TAXA_BANDEIRA.map((c) => [c, numero(taxas[c])])),
  }));
}

function mesclarTaxas(padrao, salvas = {}) {
  const taxas = { ...padrao, ...salvas };
  taxas.bandeiras = salvas.bandeiras?.length ? salvas.bandeiras : bandeirasIniciais(taxas);
  return taxas;
}

export function mesclarConfig(tipoLoja, configSalva = {}) {
  const padrao = criarConfigPadrao(tipoLoja);
  return {
    taxas: mesclarTaxas(padrao.taxas, configSalva.taxas || {}),
    impressao: { ...padrao.impressao, ...(configSalva.impressao || {}) },
    variacoes: configSalva.variacoes?.length ? configSalva.variacoes : padrao.variacoes,
    gestao: { ...padrao.gestao, ...(configSalva.gestao || {}) },
    dtf: { ...padrao.dtf, ...(configSalva.dtf || {}) },
    divisao: { ...padrao.divisao, ...(configSalva.divisao || {}) },
  };
}

/* ---------- Custo de impressão 3D ---------- */
/** Margem própria da peça; vazio = usa o padrão da loja (0 é um valor válido). */
export function margemFalhaDaPeca(peca, configImpressao) {
  const propria = peca?.margemFalhaPct;
  const temPropria = propria !== null && propria !== undefined && propria !== '' && Number.isFinite(Number(propria));
  return temPropria ? numero(propria) : numero(configImpressao?.margemFalhaPct);
}

export function calcularCustoImpressao(peca, configImpressao) {
  const horas = numero(peca.horas);
  const precoKg = numero(peca.precoKgFilamento) || numero(configImpressao.precoKgFilamento);
  const filamento = (numero(peca.gramas) / GRAMAS_POR_KG) * precoKg;
  const energia = horas * (numero(configImpressao.potenciaW) / WATTS_POR_KW) * numero(configImpressao.precoKwh);
  const desgaste = horas * numero(configImpressao.desgastePorHora);
  const margemFalhaPct = margemFalhaDaPeca(peca, configImpressao);
  const falha = (filamento + energia + desgaste) * (margemFalhaPct / 100);
  const maoDeObra = horas * numero(configImpressao.maoDeObraPorHora);
  const embalagem = numero(peca.embalagem);
  const extras = numero(peca.extras);
  const total = filamento + energia + desgaste + falha + maoDeObra + embalagem + extras;
  return {
    filamento: arredondar(filamento), energia: arredondar(energia), desgaste: arredondar(desgaste),
    falha: arredondar(falha), maoDeObra: arredondar(maoDeObra), embalagem: arredondar(embalagem),
    extras: arredondar(extras), total: arredondar(total), margemFalhaPct,
  };
}

export function calcularPrecoSugerido(custo, markup) {
  return arredondar(numero(custo) * (numero(markup) || 1));
}

/* ---------- Venda ---------- */
export function bandeiraDaVenda(taxas, bandeiraId) {
  return (taxas?.bandeiras || []).find((b) => b.id === bandeiraId) || null;
}

/** Taxa da bandeira escolhida (cartão); sem bandeira, usa as taxas gerais. */
export function calcularTaxaPercentual(formaPagamento, parcelas, taxas, bandeiraId) {
  const bandeira = FORMAS_CARTAO.includes(formaPagamento) ? bandeiraDaVenda(taxas, bandeiraId) : null;
  const fonte = bandeira || taxas;
  if (formaPagamento !== 'parcelado') return numero(fonte[formaPagamento]);
  const parcelasExtras = Math.max(numero(parcelas) - 1, 0);
  return numero(fonte.parceladoBase) + parcelasExtras * numero(fonte.parceladoPorParcela);
}

export function calcularDesconto(subtotal, valorDesconto, tipoDesconto) {
  const bruto = tipoDesconto === '%' ? subtotal * (numero(valorDesconto) / 100) : numero(valorDesconto);
  return Math.min(Math.max(bruto, 0), subtotal);
}

export function calcularResumoVenda(venda, taxas) {
  const itens = venda.itens || [];
  const subtotal = somar(itens, (item) => item.quantidade * item.precoUnitario);
  const custoProdutos = somar(itens, (item) => item.quantidade * item.custoUnitario);
  const desconto = calcularDesconto(subtotal, venda.descontoValor, venda.descontoTipo);
  const freteCobrado = numero(venda.freteCobrado);
  const fretePago = numero(venda.fretePago);
  const total = subtotal - desconto + freteCobrado;
  const taxaPercentual = calcularTaxaPercentual(venda.formaPagamento, venda.parcelas, taxas, venda.bandeira);
  const taxaValor = total * (taxaPercentual / 100);
  const lucro = total - taxaValor - custoProdutos - fretePago;
  return {
    subtotal: arredondar(subtotal), desconto: arredondar(desconto),
    freteCobrado: arredondar(freteCobrado), fretePago: arredondar(fretePago),
    total: arredondar(total), taxaPercentual: arredondar(taxaPercentual),
    taxaValor: arredondar(taxaValor), custoProdutos: arredondar(custoProdutos),
    lucro: arredondar(lucro), margem: total > 0 ? arredondar((lucro / total) * 100) : 0,
  };
}

/* ---------- Períodos ---------- */
export const TIPOS_PERIODO = Object.freeze(['dia', 'mes', 'semestre', 'ano']);

export function intervaloDoPeriodo(tipo, referencia) {
  const ano = referencia.getFullYear();
  const mes = referencia.getMonth();
  if (tipo === 'dia') {
    const dia = referencia.getDate();
    return { inicio: new Date(ano, mes, dia), fim: new Date(ano, mes, dia + 1) };
  }
  if (tipo === 'mes') return { inicio: new Date(ano, mes, 1), fim: new Date(ano, mes + 1, 1) };
  if (tipo === 'semestre') {
    const mesInicial = mes < MESES_POR_SEMESTRE ? 0 : MESES_POR_SEMESTRE;
    return { inicio: new Date(ano, mesInicial, 1), fim: new Date(ano, mesInicial + MESES_POR_SEMESTRE, 1) };
  }
  return { inicio: new Date(ano, 0, 1), fim: new Date(ano + 1, 0, 1) };
}

export function deslocarReferencia(tipo, referencia, passos) {
  const nova = new Date(referencia.getFullYear(), referencia.getMonth(), referencia.getDate());
  if (tipo === 'dia') nova.setDate(nova.getDate() + passos);
  if (tipo === 'mes') nova.setMonth(nova.getMonth() + passos, 1);
  if (tipo === 'semestre') nova.setMonth(nova.getMonth() + passos * MESES_POR_SEMESTRE, 1);
  if (tipo === 'ano') nova.setFullYear(nova.getFullYear() + passos, nova.getMonth(), 1);
  return nova;
}

export function rotuloDoPeriodo(tipo, referencia) {
  const ano = referencia.getFullYear();
  if (tipo === 'dia') return referencia.toLocaleDateString('pt-BR', { weekday: 'long', day: '2-digit', month: 'long', year: 'numeric' });
  if (tipo === 'mes') return referencia.toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
  if (tipo === 'semestre') return `${referencia.getMonth() < MESES_POR_SEMESTRE ? '1º' : '2º'} semestre de ${ano}`;
  return `Ano de ${ano}`;
}

/* ---------- Despesas ---------- */
function diasNoMes(data) {
  return new Date(data.getFullYear(), data.getMonth() + 1, 0).getDate();
}

function despesaFixaAtivaEntre(despesa, inicio, fim) {
  const comecou = despesa.inicio < fim;
  const aindaVale = !despesa.fim || despesa.fim >= inicio;
  return comecou && aindaVale;
}

function valorDespesaFixaNoPeriodo(despesa, inicio, fim, tipoPeriodo) {
  if (tipoPeriodo === 'dia') {
    return despesaFixaAtivaEntre(despesa, inicio, fim) ? numero(despesa.valor) / diasNoMes(inicio) : 0;
  }
  let total = 0;
  for (let mes = new Date(inicio); mes < fim; mes = new Date(mes.getFullYear(), mes.getMonth() + 1, 1)) {
    const fimDoMes = new Date(mes.getFullYear(), mes.getMonth() + 1, 1);
    if (despesaFixaAtivaEntre(despesa, mes, fimDoMes)) total += numero(despesa.valor);
  }
  return total;
}

export function calcularDespesasNoPeriodo(despesas, inicio, fim, tipoPeriodo) {
  const porCategoria = {};
  let total = 0;
  despesas.forEach((despesa) => {
    const valor = despesa.tipo === 'fixa'
      ? valorDespesaFixaNoPeriodo(despesa, inicio, fim, tipoPeriodo)
      : (despesa.data >= inicio && despesa.data < fim ? numero(despesa.valor) : 0);
    if (!valor) return;
    total += valor;
    porCategoria[despesa.categoria] = (porCategoria[despesa.categoria] || 0) + valor;
  });
  return { total: arredondar(total), porCategoria };
}

/* ---------- Relatórios ---------- */
export function resumirVendas(vendas) {
  const faturamento = somar(vendas, (v) => v.resumo.total);
  const lucroBruto = somar(vendas, (v) => v.resumo.lucro);
  const quantidade = vendas.length;
  return {
    quantidade,
    faturamento: arredondar(faturamento),
    subtotal: arredondar(somar(vendas, (v) => v.resumo.subtotal)),
    descontos: arredondar(somar(vendas, (v) => v.resumo.desconto)),
    fretesCobrados: arredondar(somar(vendas, (v) => v.resumo.freteCobrado)),
    fretesPagos: arredondar(somar(vendas, (v) => v.resumo.fretePago)),
    taxas: arredondar(somar(vendas, (v) => v.resumo.taxaValor)),
    custoProdutos: arredondar(somar(vendas, (v) => v.resumo.custoProdutos)),
    itensVendidos: somar(vendas, (v) => somar(v.itens, (item) => item.quantidade)),
    lucroBruto: arredondar(lucroBruto),
    ticketMedio: quantidade ? arredondar(faturamento / quantidade) : 0,
  };
}

export function montarRelatorio(vendas, despesas, tipoPeriodo, inicio, fim) {
  const resumo = resumirVendas(vendas);
  const despesasPeriodo = calcularDespesasNoPeriodo(despesas, inicio, fim, tipoPeriodo);
  const lucroLiquido = arredondar(resumo.lucroBruto - despesasPeriodo.total);
  const margemLiquida = resumo.faturamento > 0 ? arredondar((lucroLiquido / resumo.faturamento) * 100) : 0;
  return { ...resumo, despesas: despesasPeriodo, lucroLiquido, margemLiquida };
}

function criarBaldes(tipoPeriodo, inicio) {
  if (tipoPeriodo === 'dia') {
    return Array.from({ length: HORAS_POR_DIA }, (_, hora) => ({ rotulo: `${hora}h`, chave: hora }));
  }
  if (tipoPeriodo === 'mes') {
    return Array.from({ length: diasNoMes(inicio) }, (_, i) => ({ rotulo: String(i + 1), chave: i + 1 }));
  }
  const totalMeses = tipoPeriodo === 'semestre' ? MESES_POR_SEMESTRE : MESES_POR_ANO;
  return Array.from({ length: totalMeses }, (_, i) => {
    const mes = new Date(inicio.getFullYear(), inicio.getMonth() + i, 1);
    const rotulo = mes.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    return { rotulo, chave: mes.getMonth() };
  });
}

function chaveDoBalde(tipoPeriodo, data) {
  if (tipoPeriodo === 'dia') return data.getHours();
  if (tipoPeriodo === 'mes') return data.getDate();
  return data.getMonth();
}

export function agruparVendasNoTempo(vendas, tipoPeriodo, inicio) {
  const baldes = criarBaldes(tipoPeriodo, inicio).map((b) => ({ ...b, faturamento: 0, lucro: 0 }));
  const indice = new Map(baldes.map((b) => [b.chave, b]));
  vendas.forEach((venda) => {
    const balde = indice.get(chaveDoBalde(tipoPeriodo, venda.data));
    if (!balde) return;
    balde.faturamento += venda.resumo.total;
    balde.lucro += venda.resumo.lucro;
  });
  return baldes.map((b) => ({ ...b, faturamento: arredondar(b.faturamento), lucro: arredondar(b.lucro) }));
}

export function rankingDeProdutos(vendas, limite = 8) {
  const mapa = new Map();
  vendas.forEach((venda) => venda.itens.forEach((item) => {
    const chave = item.produtoId || `avulso:${item.nome}`;
    const atual = mapa.get(chave) || { nome: item.nome, quantidade: 0, faturamento: 0, lucro: 0 };
    atual.quantidade += numero(item.quantidade);
    atual.faturamento += item.quantidade * item.precoUnitario;
    atual.lucro += item.quantidade * (item.precoUnitario - item.custoUnitario);
    mapa.set(chave, atual);
  }));
  return [...mapa.values()]
    .sort((a, b) => b.faturamento - a.faturamento)
    .slice(0, limite)
    .map((p) => ({ ...p, faturamento: arredondar(p.faturamento), lucro: arredondar(p.lucro) }));
}

export function totaisPorFormaPagamento(vendas) {
  const totais = {};
  vendas.forEach((venda) => {
    const forma = venda.formaPagamento;
    totais[forma] = arredondar((totais[forma] || 0) + venda.resumo.total);
  });
  return totais;
}

export function estoqueTotal(produto) {
  return Object.values(produto.estoque || {}).reduce((t, qtd) => t + numero(qtd), 0);
}

/* ---------- Filamentos (impressão 3D) ---------- */
export const MATERIAIS_FILAMENTO = Object.freeze(['PLA', 'PLA Silk', 'PETG', 'ABS', 'ASA', 'TPU', 'Resina', 'Outro']);
export const PESO_ROLO_PADRAO_G = 1000;
export const ALERTA_FILAMENTO_PADRAO_G = 150;

export function precoKgDoRolo(rolo) {
  const pesoKg = numero(rolo.pesoInicialG) / GRAMAS_POR_KG;
  return pesoKg > 0 ? arredondar(numero(rolo.precoRolo) / pesoKg) : 0;
}

export function custoDeGramas(gramas, rolo) {
  return arredondar((numero(gramas) / GRAMAS_POR_KG) * precoKgDoRolo(rolo));
}

export function calcularConsumoFilamento(gramasPorPeca, quantidade, margemFalhaPct) {
  const consumo = numero(gramasPorPeca) * numero(quantidade) * (1 + numero(margemFalhaPct) / 100);
  return Math.round(consumo * 10) / 10;
}

export function percentualRestante(rolo) {
  const inicial = numero(rolo.pesoInicialG);
  return inicial > 0 ? Math.min(Math.max((numero(rolo.restanteG) / inicial) * 100, 0), 100) : 0;
}

export function roloAcabando(rolo) {
  return numero(rolo.restanteG) <= numero(rolo.alertaG ?? ALERTA_FILAMENTO_PADRAO_G);
}

export function nomeDoRolo(rolo) {
  return [rolo.material, rolo.cor, rolo.marca].filter(Boolean).join(' · ');
}

export function resumirEstoqueFilamento(rolos) {
  const ativos = rolos.filter((r) => r.ativo !== false);
  return {
    totalG: arredondar(somar(ativos, (r) => Math.max(numero(r.restanteG), 0))),
    valor: arredondar(somar(ativos, (r) => custoDeGramas(Math.max(numero(r.restanteG), 0), r))),
    acabando: ativos.filter(roloAcabando).length,
  };
}

export function consumoFilamentoNoPeriodo(vendas, perdas, rolos) {
  const indice = new Map(rolos.map((r) => [r.id, r]));
  const porRolo = new Map();
  const acumular = (filamentoId, gramas, campo) => {
    const rolo = indice.get(filamentoId);
    if (!rolo || !gramas) return;
    const atual = porRolo.get(filamentoId) || { nome: nomeDoRolo(rolo), vendidoG: 0, perdidoG: 0, custo: 0 };
    atual[campo] += numero(gramas);
    atual.custo += custoDeGramas(gramas, rolo);
    porRolo.set(filamentoId, atual);
  };
  vendas.forEach((v) => v.itens.forEach((i) => acumular(i.filamentoId, i.consumoFilamentoG, 'vendidoG')));
  perdas.forEach((p) => acumular(p.filamentoId, p.gramas, 'perdidoG'));
  const linhas = [...porRolo.values()].map((l) => ({ ...l, totalG: l.vendidoG + l.perdidoG, custo: arredondar(l.custo) }))
    .sort((a, b) => b.totalG - a.totalG);
  return {
    linhas,
    totalG: somar(linhas, (l) => l.totalG),
    perdidoG: somar(linhas, (l) => l.perdidoG),
    custo: arredondar(somar(linhas, (l) => l.custo)),
  };
}


/* ---------- Gestão: indicadores e metas ---------- */
const MS_POR_DIA = 24 * 60 * 60 * 1000;
const DIAS_REPASSE_CARTAO = 30;
/* Antes disso a projeção do mês oscila demais para virar alerta. */
const DIA_MINIMO_PROJECAO = 7;
const MAXIMO_VARIACOES_NO_ALERTA = 4;
export const FORMAS_COM_REPASSE = Object.freeze(['credito', 'parcelado']);

export function variacaoPercentual(atual, anterior) {
  if (!numero(anterior)) return null;
  return arredondar(((numero(atual) - numero(anterior)) / Math.abs(numero(anterior))) * 100);
}

export function progressoMeta(valor, meta) {
  return numero(meta) > 0 ? arredondar((numero(valor) / numero(meta)) * 100) : null;
}

/** Ritmo atual extrapolado até o fim do mês. */
export function projecaoDoMes(valor, hoje) {
  const diasPassados = hoje.getDate() - 1 + hoje.getHours() / HORAS_POR_DIA;
  return arredondar((numero(valor) / Math.max(diasPassados, 1)) * diasNoMes(hoje));
}

export function produtosMaisLucrativos(vendas, limite = 5) {
  return rankingDeProdutos(vendas, Number.MAX_SAFE_INTEGER)
    .sort((a, b) => b.lucro - a.lucro)
    .slice(0, limite)
    .map((p) => ({ ...p, margem: p.faturamento > 0 ? arredondar((p.lucro / p.faturamento) * 100) : 0 }));
}

/* ---------- Gestão: estoque ---------- */
export function produtosComEstoqueBaixo(produtos, minimo) {
  return produtos
    .filter((p) => p.ativo !== false && p.controlaEstoque)
    .map((p) => ({ ...p, total: estoqueTotal(p) }))
    .filter((p) => p.total <= numero(minimo))
    .sort((a, b) => a.total - b.total);
}

export function valorEstoqueProdutos(produtos) {
  return arredondar(somar(produtos.filter((p) => p.controlaEstoque && p.ativo !== false),
    (p) => Math.max(estoqueTotal(p), 0) * numero(p.custo)));
}

export function insumoAbaixoDoMinimo(insumo) {
  return insumo.ativo !== false && numero(insumo.quantidade) <= numero(insumo.minimo);
}

export function valorEstoqueInsumos(insumos) {
  return arredondar(somar(insumos.filter((i) => i.ativo !== false),
    (i) => Math.max(numero(i.quantidade), 0) * numero(i.custoUnitario)));
}

/** Custo médio ponderado depois de uma compra. */
export function custoMedioAposCompra(insumo, quantidadeComprada, valorPago) {
  const atual = Math.max(numero(insumo.quantidade), 0);
  const novaQuantidade = atual + numero(quantidadeComprada);
  if (novaQuantidade <= 0) return numero(insumo.custoUnitario);
  return arredondar((atual * numero(insumo.custoUnitario) + numero(valorPago)) / novaQuantidade);
}

/* ---------- Gestão: contas ---------- */
function inicioDoDia(data) {
  return new Date(data.getFullYear(), data.getMonth(), data.getDate());
}

export function diasAte(data, hoje) {
  return Math.round((inicioDoDia(data) - inicioDoDia(hoje)) / MS_POR_DIA);
}

export function situacaoDaConta(conta, hoje, diasAviso) {
  if (conta.pago) return 'paga';
  const dias = diasAte(conta.vencimento, hoje);
  if (dias < 0) return 'vencida';
  if (dias <= numero(diasAviso)) return 'vencendo';
  return 'futura';
}

/** Repasses do cartão: crédito à vista em D+30; parcelado, uma parcela a cada 30 dias. */
export function recebiveisDeCartao(vendas, hoje) {
  const hojeInicio = inicioDoDia(hoje);
  return vendas
    .filter((v) => FORMAS_COM_REPASSE.includes(v.formaPagamento))
    .flatMap((venda) => {
      const parcelas = venda.formaPagamento === 'parcelado' ? Math.max(numero(venda.parcelas), 1) : 1;
      const liquido = numero(venda.resumo.total) - numero(venda.resumo.taxaValor);
      return Array.from({ length: parcelas }, (_, i) => ({
        id: `${venda.id}:${i + 1}`,
        tipo: 'receber',
        automatica: true,
        descricao: `Cartão · venda de ${venda.data.toLocaleDateString('pt-BR')}${parcelas > 1 ? ` · ${i + 1}/${parcelas}` : ''}`,
        valor: arredondar(liquido / parcelas),
        vencimento: new Date(venda.data.getTime() + (i + 1) * DIAS_REPASSE_CARTAO * MS_POR_DIA),
        pago: false,
      }));
    })
    .filter((r) => r.vencimento >= hojeInicio)
    .sort((a, b) => a.vencimento - b.vencimento);
}

export function resumirContas(contas, recebiveis, hoje, horizonteDias = 30) {
  const limite = new Date(inicioDoDia(hoje).getTime() + (horizonteDias + 1) * MS_POR_DIA);
  const pendentes = contas.filter((c) => !c.pago);
  const aPagar = pendentes.filter((c) => c.tipo === 'pagar');
  const aReceber = [...pendentes.filter((c) => c.tipo === 'receber'), ...recebiveis];
  const ate = (lista) => lista.filter((c) => c.vencimento < limite);
  const pagarNoHorizonte = somar(ate(aPagar), (c) => c.valor);
  const receberNoHorizonte = somar(ate(aReceber), (c) => c.valor);
  return {
    aPagar: arredondar(somar(aPagar, (c) => c.valor)),
    vencido: arredondar(somar(aPagar.filter((c) => diasAte(c.vencimento, hoje) < 0), (c) => c.valor)),
    aReceber: arredondar(somar(aReceber, (c) => c.valor)),
    pagarNoHorizonte: arredondar(pagarNoHorizonte),
    receberNoHorizonte: arredondar(receberNoHorizonte),
    saldoNoHorizonte: arredondar(receberNoHorizonte - pagarNoHorizonte),
  };
}

/** Próxima ocorrência mensal, mantendo o dia (ajusta para o último dia em meses curtos). */
export function proximoVencimentoMensal(data) {
  const alvo = new Date(data.getFullYear(), data.getMonth() + 1, 1);
  const dia = Math.min(data.getDate(), diasNoMes(alvo));
  return new Date(alvo.getFullYear(), alvo.getMonth(), dia);
}

/* ---------- Gestão: alertas ---------- */
export function montarAlertas({ produtos = [], rolos = [], insumos = [], contas = [], pedidos = [], filmesDtf = [], gestao, hoje, indicadores }) {
  const alertas = [];
  const adicionar = (nivel, titulo, detalhe, aba) => alertas.push({ nivel, titulo, detalhe, aba });
  const pendentes = contas.filter((c) => !c.pago && c.tipo === 'pagar');
  pendentes.forEach((c) => {
    const situacao = situacaoDaConta(c, hoje, gestao.diasAvisoConta);
    const dias = diasAte(c.vencimento, hoje);
    if (situacao === 'vencida') adicionar('critico', `Conta vencida: ${c.descricao}`, `Venceu há ${-dias} dia(s)`, 'financeiro');
    if (situacao === 'vencendo') adicionar('aviso', `Conta vencendo: ${c.descricao}`, dias === 0 ? 'Vence hoje' : `Vence em ${dias} dia(s)`, 'financeiro');
  });
  produtos.map((p) => ({ produto: p, vazias: variacoesEsgotadas(p) })).filter((g) => g.vazias.length).forEach(({ produto, vazias }) => {
    const lista = vazias.slice(0, MAXIMO_VARIACOES_NO_ALERTA).join(', ') + (vazias.length > MAXIMO_VARIACOES_NO_ALERTA ? '…' : '');
    adicionar('aviso', `Grade quebrada: ${produto.nome}`, `Acabou: ${lista}`, 'reposicao');
  });
  produtosComEstoqueBaixo(produtos, gestao.estoqueMinimo).forEach((p) => {
    adicionar(p.total <= 0 ? 'critico' : 'aviso', `${p.total <= 0 ? 'Sem estoque' : 'Estoque baixo'}: ${p.nome}`, `${p.total} un.`, 'estoque');
  });
  rolos.filter((r) => r.ativo !== false && roloAcabando(r)).forEach((r) => {
    const reposicao = roloSubstituto(r, rolos);
    const restante = `${arredondar(Math.max(r.restanteG, 0))} g restantes`;
    if (reposicao) adicionar('info', `Filamento acabando: ${nomeDoRolo(r)}`, `${restante} · já tem rolo para repor (${nomeDoRolo(reposicao)})`, 'estoque');
    else adicionar(numero(r.restanteG) <= 0 ? 'critico' : 'aviso', `Filamento acabando: ${nomeDoRolo(r)}`, `${restante} · sem rolo para repor`, 'estoque');
  });
  filmesDtf.filter((f) => f.ativo !== false && numero(f.restanteCm) <= numero(f.alertaCm)).forEach((f) => {
    adicionar(numero(f.restanteCm) <= 0 ? 'critico' : 'aviso', `Filme DTF acabando: ${f.nome}`, `${arredondar(Math.max(f.restanteCm, 0))} cm restantes`, 'estoque');
  });
  insumos.filter(insumoAbaixoDoMinimo).forEach((i) => {
    adicionar('aviso', `Insumo acabando: ${i.nome}`, `${numero(i.quantidade)} ${i.unidade || 'un'} (mínimo ${numero(i.minimo)})`, 'estoque');
  });
  pedidos.filter((p) => p.status === 'aberto' && p.previsao && diasAte(p.previsao, hoje) < 0).forEach((p) => {
    adicionar('aviso', `Pedido atrasado: ${p.fornecedor || 'sem fornecedor'}`, `Era para chegar há ${-diasAte(p.previsao, hoje)} dia(s)`, 'reposicao');
  });
  const ritmoConfiavel = hoje.getDate() >= DIA_MINIMO_PROJECAO;
  if (ritmoConfiavel && indicadores?.projecaoFaturamento !== undefined && numero(gestao.metaFaturamentoMensal) > 0
    && indicadores.projecaoFaturamento < gestao.metaFaturamentoMensal) {
    adicionar('info', 'Meta de faturamento em risco', `No ritmo atual o mês fecha em ${indicadores.projecaoFaturamento.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })}`, 'visao');
  }
  const ordem = { critico: 0, aviso: 1, info: 2 };
  return alertas.sort((a, b) => ordem[a.nivel] - ordem[b.nivel]);
}


/* ---------- Variações: tamanho × cor ---------- */
export const SEPARADOR_VARIACAO = '/';

export function lerListaTexto(texto) {
  return [...new Set(String(texto || '').split(',').map((v) => v.trim()).filter(Boolean))];
}

export function chaveVariacao(tamanho, cor) {
  return cor ? `${tamanho}${SEPARADOR_VARIACAO}${cor}` : tamanho;
}

export const ORDEM_TAMANHOS = Object.freeze(['PP', 'P', 'M', 'G', 'GG', 'XG', 'G1', 'G2', 'G3', 'G4']);

/** Posição para ordenar tamanhos (PP→G4); desconhecidos vão para o fim. */
export function posicaoTamanho(tamanho) {
  const posicao = ORDEM_TAMANHOS.indexOf(tamanho);
  return posicao < 0 ? ORDEM_TAMANHOS.length : posicao;
}

export function partesDaVariacao(chave) {
  const [tamanho, ...resto] = String(chave).split(SEPARADOR_VARIACAO);
  return { tamanho, cor: resto.join(SEPARADOR_VARIACAO) || '' };
}

/** Todas as combinações do produto: tamanhos da loja × cores do produto. */
export function variacoesDoProduto(tamanhos, cores = []) {
  if (!cores.length) return [...tamanhos];
  return cores.flatMap((cor) => tamanhos.map((tamanho) => chaveVariacao(tamanho, cor)));
}

/** Variações zeradas num produto que ainda tem outras com estoque (grade quebrada). */
export function variacoesEsgotadas(produto) {
  if (produto.ativo === false || !produto.controlaEstoque) return [];
  const entradas = Object.entries(produto.estoque || {});
  if (entradas.length < 2 || !entradas.some(([, q]) => numero(q) > 0)) return [];
  return entradas.filter(([, q]) => numero(q) <= 0).map(([v]) => v);
}

/* ---------- Insumos por produto ---------- */
export function custoInsumosDoProduto(insumosDoProduto = [], insumos = []) {
  const porId = new Map(insumos.map((i) => [i.id, i]));
  return arredondar(somar(insumosDoProduto, (uso) => numero(uso.quantidade) * numero(porId.get(uso.insumoId)?.custoUnitario)));
}

/** Total de cada insumo consumido pelos itens da venda (por peça × quantidade). */
export function consumoDeInsumos(itens) {
  const totais = new Map();
  itens.forEach((item) => (item.insumos || []).forEach((uso) => {
    const quantidade = numero(uso.quantidade) * numero(item.quantidade);
    if (uso.insumoId && quantidade > 0) totais.set(uso.insumoId, (totais.get(uso.insumoId) || 0) + quantidade);
  }));
  return totais;
}

/* ---------- Reposição ---------- */
/** Peças já pedidas e ainda não recebidas, por produto/variação. */
export function pecasACaminho(pedidos = []) {
  const mapa = new Map();
  pedidos.filter((p) => p.status === 'aberto').forEach((p) => p.itens.forEach((i) => {
    const chave = `${i.produtoId}|${i.variacao}`;
    mapa.set(chave, (mapa.get(chave) || 0) + numero(i.quantidade));
  }));
  return mapa;
}

export function sugestaoDeReposicao(produtos, gestao, pedidos = []) {
  const aCaminho = pecasACaminho(pedidos);
  return produtos
    .filter((p) => p.ativo !== false && p.controlaEstoque && p.tipoPeca !== 'estampada')
    .flatMap((p) => Object.entries(p.estoque || {})
      .map(([variacao, atual]) => ({ variacao, atual: numero(atual), chegando: aCaminho.get(`${p.id}|${variacao}`) || 0 }))
      .filter(({ atual, chegando }) => atual + chegando <= numero(gestao.estoqueMinimo))
      .map(({ variacao, atual, chegando }) => ({
        produtoId: p.id, nome: p.nome, variacao, atual,
        quantidade: Math.max(numero(gestao.estoqueIdeal) - atual - chegando, 1),
        custoUnitario: numero(p.custoBase ?? p.custo),
      })))
    .sort((a, b) => a.atual - b.atual || a.nome.localeCompare(b.nome));
}

export function totalDoPedido(itens) {
  return arredondar(somar(itens, (i) => numero(i.quantidade) * numero(i.custoUnitario)));
}


/* ---------- DTF (filme comprado por metro) ---------- */
export const TIPOS_PECA = Object.freeze({ PRONTA: 'pronta', LISA: 'lisa', ESTAMPADA: 'estampada' });
export const LOCAIS_ESTAMPA = Object.freeze(['Frente', 'Costas', 'Manga', 'Peito (escudo)', 'Nuca']);
const CM_POR_METRO = 100;

export function precoMetroDoFilme(filme) {
  const metros = numero(filme?.comprimentoCm) / CM_POR_METRO;
  return metros > 0 ? arredondar(numero(filme.precoTotal) / metros) : 0;
}

/** Preço do metro usado nas estimativas: média dos rolos ativos ou o padrão configurado. */
export function precoMetroDeReferencia(filmes, configDtf) {
  const ativos = filmes.filter((f) => f.ativo !== false && numero(f.comprimentoCm) > 0);
  if (!ativos.length) return numero(configDtf.precoMetroPadrao);
  const metros = somar(ativos, (f) => f.comprimentoCm) / CM_POR_METRO;
  return arredondar(somar(ativos, (f) => f.precoTotal) / metros);
}

/** Comprimento de filme (cm) que uma arte ocupa: área ÷ largura do filme + perda de encaixe. */
/** Filme gasto por aplicação. Se a arte informa quantas cabem no metro, usa isso (já é o encaixe real). */
export function consumoDaArteCm(arte, configDtf, larguraFilmeCm) {
  const porMetro = numero(arte?.porMetro);
  if (porMetro > 0) return Math.round((CM_POR_METRO / porMetro) * 10) / 10;
  const largura = numero(larguraFilmeCm) || numero(configDtf.larguraFilmeCm);
  if (!largura) return 0;
  // Sem a contagem da gráfica: estima pelo encaixe em grade (quantas cabem lado a lado no metro).
  const noEncaixe = maximoNoEncaixe(arte, largura, numero(configDtf.espacamentoCm));
  if (noEncaixe > 0) return Math.round((CM_POR_METRO / noEncaixe) * 10) / 10;
  const area = numero(arte?.larguraCm) * numero(arte?.alturaCm);
  return Math.round((area / largura) * (1 + numero(configDtf.perdaPct) / 100) * 10) / 10;
}

/** Quantas aplicações saem de 1 metro (informado ou estimado pelo tamanho). */
export function estampasPorMetro(arte, configDtf) {
  const porMetro = numero(arte?.porMetro);
  if (porMetro > 0) return porMetro;
  const consumo = consumoDaArteCm(arte, configDtf);
  return consumo > 0 ? Math.floor(CM_POR_METRO / consumo) : 0;
}

/** Quantas artes cabem em `comprimento` × `largura` em grade, testando as duas orientações. */
export function maximoNoEncaixe(arte, larguraFilmeCm, espacamentoCm = 0, comprimentoCm = CM_POR_METRO) {
  const l = numero(arte?.larguraCm);
  const a = numero(arte?.alturaCm);
  if (!l || !a || !larguraFilmeCm) return 0;
  const cabem = (lado, outro) => Math.floor((larguraFilmeCm + espacamentoCm) / (lado + espacamentoCm))
    * Math.floor((comprimentoCm + espacamentoCm) / (outro + espacamentoCm));
  return Math.max(cabem(l, a), cabem(a, l));
}

/**
 * Perda real do filme: área comprada por aplicação × área da arte.
 * Ex.: 1 m × 58 cm com 4 artes de 25 × 30 → usa 3.000 de 5.800 cm² → 48,3% de perda.
 */
export function analisarEncaixe(arte, configDtf, precoMetro = 0) {
  const largura = numero(configDtf.larguraFilmeCm);
  const areaArte = numero(arte?.larguraCm) * numero(arte?.alturaCm);
  const consumo = consumoDaArteCm(arte, configDtf);
  if (!areaArte || !consumo || !largura) return null;
  const areaGasta = consumo * largura;
  const aproveitamentoPct = Math.min((areaArte / areaGasta) * 100, 100);
  const custoFilme = (consumo / CM_POR_METRO) * numero(precoMetro);
  return {
    areaArte, areaGasta: arredondar(areaGasta),
    aproveitamentoPct: arredondar(aproveitamentoPct), perdaPct: arredondar(100 - aproveitamentoPct),
    perdaReais: arredondar(custoFilme * (1 - aproveitamentoPct / 100)),
    maximoPorMetro: maximoNoEncaixe(arte, largura, numero(configDtf.espacamentoCm)),
  };
}

export function custoDaArte(arte, configDtf, precoMetro) {
  return arredondar((consumoDaArteCm(arte, configDtf) / CM_POR_METRO) * numero(precoMetro) + numero(configDtf.custoPrensagem));
}

function artesDasEstampas(estampas = [], artes = []) {
  const porId = new Map(artes.map((a) => [a.id, a]));
  return estampas.map((e) => porId.get(e.arteId)).filter(Boolean);
}

export function custoDasEstampas(estampas, artes, configDtf, precoMetro) {
  return arredondar(somar(artesDasEstampas(estampas, artes), (arte) => custoDaArte(arte, configDtf, precoMetro)));
}

export function consumoDasEstampasCm(estampas, artes, configDtf, quantidade = 1) {
  return Math.round(somar(artesDasEstampas(estampas, artes), (arte) => consumoDaArteCm(arte, configDtf)) * numero(quantidade) * 10) / 10;
}

export function filmeAcabando(filme) {
  return filme.ativo !== false && numero(filme.restanteCm) <= numero(filme.alertaCm);
}

export function resumirFilmesDtf(filmes) {
  const ativos = filmes.filter((f) => f.ativo !== false);
  return {
    restanteCm: arredondar(somar(ativos, (f) => Math.max(numero(f.restanteCm), 0))),
    valor: arredondar(somar(ativos, (f) => (Math.max(numero(f.restanteCm), 0) / CM_POR_METRO) * precoMetroDoFilme(f))),
    acabando: ativos.filter(filmeAcabando).length,
  };
}

export function ehEstampada(produto) {
  return produto?.tipoPeca === TIPOS_PECA.ESTAMPADA && Boolean(produto.baseId);
}

export function ehLisa(produto) {
  return produto?.tipoPeca === TIPOS_PECA.LISA;
}

/* ---------- Seções de produtos ---------- */
export const SECAO_POR_TIPO = Object.freeze({ lisa: 'Peças lisas', estampada: 'Estampadas' });
export const SEM_SECAO = 'Sem seção';

/** Seção do produto: a que o usuário escolheu ou, se vazio, a do tipo de peça. */
export function secaoDoProduto(produto) {
  return produto.categoria?.trim() || SECAO_POR_TIPO[produto.tipoPeca] || SEM_SECAO;
}

export function ordenarSecoes(secoes) {
  return [...secoes].sort((a, b) => (a === SEM_SECAO) - (b === SEM_SECAO) || a.localeCompare(b, 'pt-BR'));
}

/** [[seção, produtos ordenados por nome], ...] com as seções em ordem alfabética. */
export function agruparPorSecao(produtos) {
  const grupos = new Map();
  produtos.forEach((p) => {
    const secao = secaoDoProduto(p);
    grupos.set(secao, [...(grupos.get(secao) || []), p]);
  });
  return ordenarSecoes(grupos.keys()).map((secao) => [secao, grupos.get(secao).sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'))]);
}


/* ---------- Gestão: divisão do lucro (loja · salário · reserva) ---------- */
export const TIPOS_MOVIMENTO_CAIXA = Object.freeze({ SALARIO: 'salario', RESERVA: 'reserva', USO_RESERVA: 'uso-reserva' });

function somarMovimentos(movimentos, tipo, inicio, fim) {
  return arredondar(somar(movimentos.filter((m) => m.tipo === tipo && (!inicio || (m.data >= inicio && m.data < fim))), (m) => m.valor));
}

/** Quanto cabe a cada caixinha no mês, quanto já foi separado e o saldo da reserva. */
export function resumirDivisao({ vendas, despesas, movimentos, divisao, inicio, fim }) {
  const vendasMes = vendas.filter((v) => v.data >= inicio && v.data < fim);
  const { lucroLiquido } = montarRelatorio(vendasMes, despesas, 'mes', inicio, fim);
  const base = Math.max(lucroLiquido, 0);
  const parte = (pct) => arredondar((base * numero(pct)) / 100);
  const salarioRetirado = somarMovimentos(movimentos, TIPOS_MOVIMENTO_CAIXA.SALARIO, inicio, fim);
  const reservaGuardada = somarMovimentos(movimentos, TIPOS_MOVIMENTO_CAIXA.RESERVA, inicio, fim);
  const inicioAno = new Date(inicio.getFullYear(), 0, 1);
  const fimAno = new Date(inicio.getFullYear() + 1, 0, 1);
  return {
    lucroLiquido,
    loja: { devido: parte(divisao.lojaPct), real: arredondar(lucroLiquido - salarioRetirado - reservaGuardada) },
    salario: { devido: parte(divisao.salarioPct), feito: salarioRetirado, noAno: somarMovimentos(movimentos, TIPOS_MOVIMENTO_CAIXA.SALARIO, inicioAno, fimAno) },
    reserva: {
      devido: parte(divisao.reservaPct),
      feito: reservaGuardada,
      saldo: arredondar(somarMovimentos(movimentos, TIPOS_MOVIMENTO_CAIXA.RESERVA) - somarMovimentos(movimentos, TIPOS_MOVIMENTO_CAIXA.USO_RESERVA)),
    },
  };
}

/* ---------- Troca automática de rolo ---------- */
function chaveFilamento(rolo) {
  return `${String(rolo.material || '').trim().toLowerCase()}|${String(rolo.cor || '').trim().toLowerCase()}`;
}

/** Rolo só conta como acabado quando chega a 0 g. */
export function roloVazio(rolo) {
  return !rolo || numero(rolo.restanteG) <= 0;
}

function disponivel(rolo) {
  return rolo.ativo !== false && numero(rolo.restanteG) > 0;
}

/**
 * Papel de cada rolo ativo quando há mais de um do mesmo material + cor:
 * o mais vazio está "em uso" e os outros são "reposição".
 */
export function papeisDosRolos(rolos) {
  const grupos = new Map();
  rolos.filter((r) => r.ativo !== false).forEach((r) => {
    const chave = chaveFilamento(r);
    grupos.set(chave, [...(grupos.get(chave) || []), r]);
  });
  const papeis = new Map();
  grupos.forEach((lista) => {
    if (lista.length < 2) return;
    const ordenados = [...lista].sort((a, b) => numero(a.restanteG) - numero(b.restanteG));
    ordenados.forEach((r, i) => papeis.set(r.id, i === 0 ? 'uso' : 'reposicao'));
  });
  return papeis;
}

/** Outro rolo do mesmo material + cor com filamento: mesma marca primeiro, depois o mais cheio. */
export function roloSubstituto(rolo, rolos) {
  const candidatos = rolos.filter((r) => r.id !== rolo.id && disponivel(r) && chaveFilamento(r) === chaveFilamento(rolo));
  const mesmaMarca = (r) => Number(String(r.marca || '').trim().toLowerCase() === String(rolo.marca || '').trim().toLowerCase());
  return candidatos.sort((a, b) => mesmaMarca(b) - mesmaMarca(a) || numero(b.restanteG) - numero(a.restanteG))[0] || null;
}

/**
 * Planeja as trocas: cada produto preso a um rolo vazio vai para o substituto,
 * com o custo refeito pelo preço do rolo novo (insumos somados ficam como estavam).
 */
export function planejarTrocasDeRolo(produtos, rolos, configImpressao) {
  const porId = new Map(rolos.map((r) => [r.id, r]));
  const trocas = [];
  const semSubstituto = [];
  produtos.forEach((produto) => {
    const atual = porId.get(produto.impressao?.filamentoId);
    if (!atual || !roloVazio(atual)) return;
    const novo = roloSubstituto(atual, rolos);
    if (!novo) { semSubstituto.push({ produto, rolo: atual }); return; }
    const impressao = { ...produto.impressao, filamentoId: novo.id, precoKgFilamento: arredondar(precoKgDoRolo(novo)) };
    const custoDetalhado = calcularCustoImpressao(impressao, configImpressao);
    const extrasForaDaImpressao = numero(produto.custo) - numero(produto.impressao?.custoDetalhado?.total ?? produto.custo);
    trocas.push({
      produto, de: atual, para: novo,
      dados: { impressao: { ...impressao, custoDetalhado }, custo: arredondar(custoDetalhado.total + extrasForaDaImpressao) },
    });
  });
  return { trocas, semSubstituto };
}

/* ---------- Rolos que acabaram ---------- */

export function roloAcabou(rolo) {
  return numero(rolo.restanteG) <= 0;
}

/** Contagem dos rolos que acabaram, por material + cor: quantos, quanto usou e gastou, quanto dura. */
export function resumirRolosAcabados(rolos) {
  const grupos = new Map();
  rolos.filter(roloAcabou).forEach((rolo) => {
    const chave = `${rolo.material}|${rolo.cor}`.trim().toLowerCase();
    const grupo = grupos.get(chave) || {
      nome: `${rolo.material} · ${String(rolo.cor || '').trim()}`, quantidade: 0, usadoG: 0, gasto: 0, ultimo: null, duracoes: [], marcas: new Set(),
    };
    grupo.quantidade += 1;
    grupo.usadoG += Math.max(numero(rolo.pesoInicialG) - Math.max(numero(rolo.restanteG), 0), 0);
    grupo.gasto += numero(rolo.precoRolo);
    if (rolo.marca) grupo.marcas.add(rolo.marca);
    if (rolo.acabouEm && (!grupo.ultimo || rolo.acabouEm > grupo.ultimo)) grupo.ultimo = rolo.acabouEm;
    if (rolo.acabouEm && rolo.criadoEm) grupo.duracoes.push((rolo.acabouEm - rolo.criadoEm) / MS_POR_DIA);
    grupos.set(chave, grupo);
  });
  const lista = [...grupos.values()].map(({ duracoes, marcas, ...g }) => ({
    ...g, usadoG: arredondar(g.usadoG), gasto: arredondar(g.gasto), marcas: [...marcas],
    duracaoMediaDias: duracoes.length ? Math.max(Math.round(somar(duracoes, (d) => d) / duracoes.length), 1) : null,
  })).sort((a, b) => b.quantidade - a.quantidade || a.nome.localeCompare(b.nome));
  return {
    total: somar(lista, (g) => g.quantidade), usadoG: arredondar(somar(lista, (g) => g.usadoG)),
    gasto: arredondar(somar(lista, (g) => g.gasto)), grupos: lista,
  };
}
