/* ==========================================================================
   Acesso ao Firestore. Estrutura:
   usuários/{uid}                     → { nome, lojaId, lojaNome, lojaTipo }
   lojas/{lojaId}                     → { nome, tipo, config }
   lojas/{lojaId}/produtos/{id}
   lojas/{lojaId}/vendas/{id}
   lojas/{lojaId}/despesas/{id}
   lojas/{lojaId}/filamentos/{id}           → rolos (só impressão 3D)
   lojas/{lojaId}/movimentosFilamento/{id}  → perdas, ajustes e compras
   lojas/{lojaId}/insumos/{id}              → embalagens, tintas, ímãs…
   lojas/{lojaId}/contas/{id}               → contas a pagar e a receber
   lojas/{lojaId}/pedidosReposicao/{id}     → pedidos ao fornecedor / produção
   lojas/{lojaId}/filmesDtf/{id}            → rolos de filme DTF comprados por metro
   lojas/{lojaId}/artesDtf/{id}             → estampas com tamanho em cm
   lojas/{lojaId}/movimentosDtf/{id}        → produção, perdas e ajustes de filme
   ========================================================================== */
import {
  doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc, collection, getDocs,
  query, where, orderBy, Timestamp, writeBatch, increment, serverTimestamp, FieldPath,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { banco } from './firebase.js';
import { sincronizarVitrine } from './vitrine.js';
import {
  mesclarConfig, criarConfigPadrao, custoMedioAposCompra, proximoVencimentoMensal, consumoDeInsumos, totalDoPedido,
  planejarTrocasDeRolo, roloVazio, roloSubstituto, nomeDoRolo,
} from '../nucleo/calculos.js';

/* ---------- Helpers ---------- */
function colecaoDaLoja(lojaId, nome) {
  return collection(banco, 'lojas', lojaId, nome);
}

function documentoDaLoja(lojaId, nome, id) {
  return doc(banco, 'lojas', lojaId, nome, id);
}

function paraData(valor) {
  if (!valor) return null;
  return typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
}

function paraTimestamp(data) {
  return data ? Timestamp.fromDate(data) : null;
}

function lerDocumentos(instantaneo, converter = (d) => d) {
  return instantaneo.docs.map((d) => converter({ id: d.id, ...d.data() }));
}

/* ---------- Perfil e loja ---------- */
export async function obterPerfil(uid) {
  const instantaneo = await getDoc(doc(banco, 'usuários', uid));
  if (!instantaneo.exists()) {
    throw new Error('Seu usuário ainda não está vinculado a uma loja. Fale com o administrador.');
  }
  return { uid, ...instantaneo.data() };
}

export async function obterOuCriarLoja(perfil) {
  const referencia = doc(banco, 'lojas', perfil.lojaId);
  const instantaneo = await getDoc(referencia);
  if (instantaneo.exists()) {
    const dados = instantaneo.data();
    return { id: perfil.lojaId, ...dados, config: mesclarConfig(dados.tipo, dados.config) };
  }
  const novaLoja = { nome: perfil.lojaNome || perfil.lojaId, tipo: perfil.lojaTipo, config: criarConfigPadrao(perfil.lojaTipo) };
  await setDoc(referencia, { ...novaLoja, criadaEm: serverTimestamp() });
  return { id: perfil.lojaId, ...novaLoja };
}

export function salvarDadosLoja(lojaId, dados) {
  return updateDoc(doc(banco, 'lojas', lojaId), dados);
}

/* ---------- Produtos ---------- */
export async function listarProdutos(lojaId) {
  const instantaneo = await getDocs(query(colecaoDaLoja(lojaId, 'produtos'), orderBy('nome')));
  return lerDocumentos(instantaneo);
}

/** Ids de produtos tocados por uma lista de itens (venda, pedido...). */
function idsDosItens(...listas) {
  return listas.flat().filter(Boolean).flatMap((i) => [i.produtoId, i.baseId]);
}

export async function salvarProduto(lojaId, produto) {
  const { id, ...dados } = produto;
  const carimbo = { ...dados, atualizadoEm: serverTimestamp() };
  if (id) {
    await updateDoc(documentoDaLoja(lojaId, 'produtos', id), carimbo);
    await sincronizarVitrine(lojaId, [id]);
    return undefined;
  }
  const referencia = await addDoc(colecaoDaLoja(lojaId, 'produtos'), { ...carimbo, criadoEm: serverTimestamp() });
  await sincronizarVitrine(lojaId, [referencia.id]);
  return referencia;
}

export async function excluirProduto(lojaId, produtoId) {
  await deleteDoc(documentoDaLoja(lojaId, 'produtos', produtoId));
  await sincronizarVitrine(lojaId, [produtoId]);
}

/* ---------- Vendas ---------- */
/**
 * Lê quais produtos/filamentos/insumos das vendas ainda existem.
 * Um item apagado depois da venda não pode receber baixa/devolução — senão o lote inteiro falha.
 */
async function referenciasExistentes(lojaId, ...listasDeItens) {
  const itens = listasDeItens.flat();
  const pares = [
    ...itens.filter((i) => i.produtoId && i.controlaEstoque).map((i) => ['produtos', i.produtoId]),
    ...itens.filter((i) => i.filamentoId && i.consumoFilamentoG > 0).map((i) => ['filamentos', i.filamentoId]),
    ...[...consumoDeInsumos(itens).keys()].map((id) => ['insumos', id]),
  ];
  const chaves = [...new Set(pares.map(([colecao, id]) => `${colecao}/${id}`))];
  const lidos = await Promise.all(chaves.map((chave) => getDoc(documentoDaLoja(lojaId, ...chave.split('/')))));
  return new Set(chaves.filter((_, indice) => lidos[indice].exists()));
}

function ajustarEstoque(lote, lojaId, itens, sinal, existentes) {
  itens
    .filter((item) => item.produtoId && item.controlaEstoque && existentes.has(`produtos/${item.produtoId}`))
    .forEach((item) => {
      const referencia = documentoDaLoja(lojaId, 'produtos', item.produtoId);
      lote.update(referencia, new FieldPath('estoque', item.variacao), increment(sinal * item.quantidade));
    });
}

function ajustarFilamento(lote, lojaId, itens, sinal, existentes) {
  const totais = new Map();
  itens.filter((item) => item.filamentoId && item.consumoFilamentoG > 0 && existentes.has(`filamentos/${item.filamentoId}`)).forEach((item) => {
    totais.set(item.filamentoId, (totais.get(item.filamentoId) || 0) + item.consumoFilamentoG);
  });
  totais.forEach((gramas, filamentoId) => {
    lote.update(documentoDaLoja(lojaId, 'filamentos', filamentoId), { restanteG: increment(sinal * gramas) });
  });
}

function ajustarInsumos(lote, lojaId, itens, sinal, existentes) {
  consumoDeInsumos(itens).forEach((quantidade, insumoId) => {
    if (!existentes.has(`insumos/${insumoId}`)) return;
    lote.update(documentoDaLoja(lojaId, 'insumos', insumoId), { quantidade: increment(sinal * quantidade) });
  });
}

/** Baixa (sinal -1) ou devolve (sinal +1) estoque, filamento e insumos dos itens. */
function movimentarItens(lote, lojaId, itens, sinal, existentes) {
  ajustarEstoque(lote, lojaId, itens, sinal, existentes);
  ajustarFilamento(lote, lojaId, itens, sinal, existentes);
  ajustarInsumos(lote, lojaId, itens, sinal, existentes);
}

export async function registrarVenda(lojaId, venda, usuario) {
  const existentes = await referenciasExistentes(lojaId, venda.itens);
  const lote = writeBatch(banco);
  const referencia = doc(colecaoDaLoja(lojaId, 'vendas'));
  lote.set(referencia, {
    ...venda,
    data: paraTimestamp(venda.data),
    criadoPor: { uid: usuario.uid, nome: usuario.nome || '' },
    criadoEm: serverTimestamp(),
  });
  movimentarItens(lote, lojaId, venda.itens, -1, existentes);
  await lote.commit();
  sincronizarVitrine(lojaId, idsDosItens(venda.itens));
  return referencia.id;
}

export async function listarVendas(lojaId, inicio, fim) {
  const consulta = query(
    colecaoDaLoja(lojaId, 'vendas'),
    where('data', '>=', paraTimestamp(inicio)),
    where('data', '<', paraTimestamp(fim)),
    orderBy('data', 'desc'),
  );
  const instantaneo = await getDocs(consulta);
  return lerDocumentos(instantaneo, (v) => ({ ...v, data: paraData(v.data) }));
}

export async function excluirVenda(lojaId, venda) {
  const existentes = await referenciasExistentes(lojaId, venda.itens);
  const lote = writeBatch(banco);
  lote.delete(documentoDaLoja(lojaId, 'vendas', venda.id));
  movimentarItens(lote, lojaId, venda.itens, 1, existentes);
  await lote.commit();
  sincronizarVitrine(lojaId, idsDosItens(venda.itens));
}

/** Edita a venda: devolve o estoque/insumos/filamento dos itens antigos e baixa os novos, tudo num lote. */
export async function editarVenda(lojaId, antiga, nova) {
  const existentes = await referenciasExistentes(lojaId, antiga.itens, nova.itens);
  const lote = writeBatch(banco);
  const { id, ...dados } = nova;
  lote.update(documentoDaLoja(lojaId, 'vendas', antiga.id), { ...dados, data: paraTimestamp(dados.data), atualizadoEm: serverTimestamp() });
  movimentarItens(lote, lojaId, antiga.itens, 1, existentes);
  movimentarItens(lote, lojaId, nova.itens, -1, existentes);
  await lote.commit();
  sincronizarVitrine(lojaId, idsDosItens(antiga.itens, nova.itens));
}

/* ---------- Despesas ---------- */
export async function listarDespesas(lojaId) {
  const instantaneo = await getDocs(colecaoDaLoja(lojaId, 'despesas'));
  return lerDocumentos(instantaneo, (d) => ({
    ...d, data: paraData(d.data), inicio: paraData(d.inicio), fim: paraData(d.fim),
  }));
}

export function salvarDespesa(lojaId, despesa) {
  const { id, ...dados } = despesa;
  const convertida = {
    ...dados,
    data: paraTimestamp(dados.data),
    inicio: paraTimestamp(dados.inicio),
    fim: paraTimestamp(dados.fim),
    atualizadoEm: serverTimestamp(),
  };
  if (id) return updateDoc(documentoDaLoja(lojaId, 'despesas', id), convertida);
  return addDoc(colecaoDaLoja(lojaId, 'despesas'), convertida);
}

export function excluirDespesa(lojaId, despesaId) {
  return deleteDoc(documentoDaLoja(lojaId, 'despesas', despesaId));
}

/* ---------- Filamentos ---------- */
export async function listarFilamentos(lojaId) {
  const instantaneo = await getDocs(colecaoDaLoja(lojaId, 'filamentos'));
  return lerDocumentos(instantaneo, (r) => ({ ...r, criadoEm: paraData(r.criadoEm), acabouEm: paraData(r.acabouEm) }))
    .sort((a, b) => `${a.material}${a.cor}`.localeCompare(`${b.material}${b.cor}`));
}

export async function salvarFilamento(lojaId, filamento) {
  const { id, ...dados } = filamento;
  if (id) return updateDoc(documentoDaLoja(lojaId, 'filamentos', id), { ...dados, atualizadoEm: serverTimestamp() });
  const referencia = await addDoc(colecaoDaLoja(lojaId, 'filamentos'), { ...dados, ativo: true, criadoEm: serverTimestamp() });
  await registrarMovimentoFilamento(lojaId, { filamentoId: referencia.id, tipo: 'compra', gramas: dados.restanteG, descricao: 'Rolo cadastrado' });
  return referencia;
}

export function arquivarFilamento(lojaId, filamentoId, ativo) {
  return updateDoc(documentoDaLoja(lojaId, 'filamentos', filamentoId), { ativo });
}

/**
 * Rolo acabou e já tem outro igual (material + cor) cadastrado? Passa os produtos
 * para o novo, refaz o custo e arquiva o vazio. Devolve o que foi trocado.
 */
export async function trocarRolosAcabados(loja) {
  const [produtos, rolos] = await Promise.all([listarProdutos(loja.id), listarFilamentos(loja.id)]);
  const { trocas, semSubstituto } = planejarTrocasDeRolo(produtos, rolos, loja.config.impressao);
  const vaziosComReposicao = rolos.filter((r) => r.ativo !== false && roloVazio(r) && roloSubstituto(r, rolos));
  if (!trocas.length && !vaziosComReposicao.length) return { trocas, semSubstituto };
  const lote = writeBatch(banco);
  trocas.forEach((t) => lote.update(documentoDaLoja(loja.id, 'produtos', t.produto.id), { ...t.dados, atualizadoEm: serverTimestamp() }));
  vaziosComReposicao.forEach((r) => lote.update(documentoDaLoja(loja.id, 'filamentos', r.id), { ativo: false, acabouEm: Timestamp.now() }));
  trocas.forEach((t) => registrarMovimentoFilamento(loja.id, {
    filamentoId: t.para.id, tipo: 'troca', gramas: 0, descricao: `${t.produto.nome}: trocou do rolo ${nomeDoRolo(t.de)} (acabou)`,
  }, lote));
  await lote.commit();
  return { trocas, semSubstituto };
}

/** Apaga o rolo e o histórico dele de vez (as vendas antigas continuam com o custo que tinham). */
export async function excluirFilamento(lojaId, filamentoId) {
  await excluirComMovimentos(lojaId, 'filamentos', filamentoId, 'movimentosFilamento', 'filamentoId');
}

async function excluirComMovimentos(lojaId, colecao, id, colecaoMovimentos, campo) {
  const movimentos = await getDocs(query(colecaoDaLoja(lojaId, colecaoMovimentos), where(campo, '==', id)));
  const lote = writeBatch(banco);
  movimentos.forEach((m) => lote.delete(m.ref));
  lote.delete(documentoDaLoja(lojaId, colecao, id));
  await lote.commit();
}

function registrarMovimentoFilamento(lojaId, movimento, lote) {
  const dados = { ...movimento, data: serverTimestamp() };
  if (lote) { lote.set(doc(colecaoDaLoja(lojaId, 'movimentosFilamento')), dados); return null; }
  return addDoc(colecaoDaLoja(lojaId, 'movimentosFilamento'), dados);
}

export async function registrarPerdaFilamento(lojaId, filamentoId, gramas, descricao) {
  const lote = writeBatch(banco);
  lote.update(documentoDaLoja(lojaId, 'filamentos', filamentoId), { restanteG: increment(-gramas) });
  registrarMovimentoFilamento(lojaId, { filamentoId, tipo: 'perda', gramas, descricao }, lote);
  await lote.commit();
}

export async function ajustarPesoFilamento(lojaId, rolo, novoPesoG) {
  const lote = writeBatch(banco);
  lote.update(documentoDaLoja(lojaId, 'filamentos', rolo.id), { restanteG: novoPesoG });
  registrarMovimentoFilamento(lojaId, {
    filamentoId: rolo.id, tipo: 'ajuste', gramas: novoPesoG - rolo.restanteG, descricao: 'Ajuste por pesagem',
  }, lote);
  await lote.commit();
}

export async function listarMovimentosFilamento(lojaId, inicio, fim) {
  const consulta = query(
    colecaoDaLoja(lojaId, 'movimentosFilamento'),
    where('data', '>=', paraTimestamp(inicio)),
    where('data', '<', paraTimestamp(fim)),
    orderBy('data', 'desc'),
  );
  const instantaneo = await getDocs(consulta);
  return lerDocumentos(instantaneo, (m) => ({ ...m, data: paraData(m.data) }));
}

/* ---------- Gestão: estoque ---------- */
function novaDespesaAvulsa(lote, lojaId, { descricao, categoria, valor }) {
  lote.set(doc(colecaoDaLoja(lojaId, 'despesas')), {
    tipo: 'avulsa', descricao, categoria, valor, data: Timestamp.now(), inicio: null, fim: null, atualizadoEm: serverTimestamp(),
  });
}

export async function registrarEntradaProduto(lojaId, { produtoId, variacao, quantidade, despesa }) {
  const lote = writeBatch(banco);
  lote.update(documentoDaLoja(lojaId, 'produtos', produtoId), new FieldPath('estoque', variacao), increment(quantidade));
  if (despesa) novaDespesaAvulsa(lote, lojaId, despesa);
  await lote.commit();
  sincronizarVitrine(lojaId, [produtoId]);
}

export async function listarInsumos(lojaId) {
  const instantaneo = await getDocs(colecaoDaLoja(lojaId, 'insumos'));
  return lerDocumentos(instantaneo).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
}

export function salvarInsumo(lojaId, insumo) {
  const { id, ...dados } = insumo;
  if (id) return updateDoc(documentoDaLoja(lojaId, 'insumos', id), { ...dados, atualizadoEm: serverTimestamp() });
  return addDoc(colecaoDaLoja(lojaId, 'insumos'), { ...dados, ativo: true, criadoEm: serverTimestamp() });
}

/* Arquiva em vez de apagar: vendas antigas ainda apontam para o insumo (devolução ao excluir venda). */
export function arquivarInsumo(lojaId, insumoId, ativo = false) {
  return updateDoc(documentoDaLoja(lojaId, 'insumos', insumoId), { ativo });
}

export async function registrarCompraInsumo(lojaId, insumo, { quantidade, valor, lancarDespesa }) {
  const lote = writeBatch(banco);
  lote.update(documentoDaLoja(lojaId, 'insumos', insumo.id), {
    quantidade: increment(quantidade),
    custoUnitario: custoMedioAposCompra(insumo, quantidade, valor),
  });
  if (lancarDespesa && valor > 0) {
    novaDespesaAvulsa(lote, lojaId, { descricao: `Compra: ${insumo.nome}`, categoria: insumo.categoriaDespesa || 'Embalagens', valor });
  }
  await lote.commit();
}

export function registrarUsoInsumo(lojaId, insumoId, quantidade) {
  return updateDoc(documentoDaLoja(lojaId, 'insumos', insumoId), { quantidade: increment(-quantidade) });
}

/* ---------- Gestão: contas ---------- */
export async function listarContas(lojaId) {
  const instantaneo = await getDocs(colecaoDaLoja(lojaId, 'contas'));
  return lerDocumentos(instantaneo, (c) => ({ ...c, vencimento: paraData(c.vencimento), pagoEm: paraData(c.pagoEm) }));
}

export function salvarConta(lojaId, conta) {
  const { id, ...dados } = conta;
  const convertida = { ...dados, vencimento: paraTimestamp(dados.vencimento), pagoEm: paraTimestamp(dados.pagoEm), atualizadoEm: serverTimestamp() };
  if (id) return updateDoc(documentoDaLoja(lojaId, 'contas', id), convertida);
  return addDoc(colecaoDaLoja(lojaId, 'contas'), { ...convertida, criadoEm: serverTimestamp() });
}

export function excluirConta(lojaId, contaId) {
  return deleteDoc(documentoDaLoja(lojaId, 'contas', contaId));
}

/** Dá baixa; se for recorrente cria a do mês seguinte; se pedir, lança como despesa avulsa. */
export async function darBaixaConta(lojaId, conta) {
  const lote = writeBatch(banco);
  lote.update(documentoDaLoja(lojaId, 'contas', conta.id), { pago: true, pagoEm: Timestamp.now() });
  if (conta.recorrente) {
    const { id, pagoEm, ...base } = conta;
    lote.set(doc(colecaoDaLoja(lojaId, 'contas')), {
      ...base, pago: false, pagoEm: null, vencimento: paraTimestamp(proximoVencimentoMensal(conta.vencimento)), criadoEm: serverTimestamp(),
    });
  }
  if (conta.tipo === 'pagar' && conta.lancarDespesa) {
    novaDespesaAvulsa(lote, lojaId, { descricao: conta.descricao, categoria: conta.categoria || 'Outros', valor: conta.valor });
  }
  await lote.commit();
}

export function desfazerBaixaConta(lojaId, contaId) {
  return updateDoc(documentoDaLoja(lojaId, 'contas', contaId), { pago: false, pagoEm: null });
}

/* ---------- Gestão: reposição ---------- */
export async function listarPedidos(lojaId) {
  const instantaneo = await getDocs(colecaoDaLoja(lojaId, 'pedidosReposicao'));
  return lerDocumentos(instantaneo, (p) => ({
    ...p, criadoEm: paraData(p.criadoEm), previsao: paraData(p.previsao), recebidoEm: paraData(p.recebidoEm),
  })).sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
}

/** Cria o pedido e, se pedir, a conta a pagar dele (sem virar despesa: o custo já vai para os produtos). */
export async function criarPedido(lojaId, pedido, contaPagar) {
  const lote = writeBatch(banco);
  const referencia = doc(colecaoDaLoja(lojaId, 'pedidosReposicao'));
  const total = totalDoPedido(pedido.itens);
  lote.set(referencia, {
    ...pedido, total, status: 'aberto', previsao: paraTimestamp(pedido.previsao), criadoEm: Timestamp.now(), recebidoEm: null,
  });
  if (contaPagar) {
    lote.set(doc(colecaoDaLoja(lojaId, 'contas')), {
      tipo: 'pagar', descricao: `Pedido: ${pedido.fornecedor || 'fornecedor'}`, valor: total, categoria: 'Outros',
      vencimento: paraTimestamp(contaPagar.vencimento), pago: false, pagoEm: null, recorrente: false, lancarDespesa: false,
      pedidoId: referencia.id, criadoEm: serverTimestamp(),
    });
  }
  await lote.commit();
  return referencia.id;
}

/** Edita um pedido em aberto e atualiza o valor da conta a pagar ligada a ele (se ainda não foi paga). */
export async function editarPedido(lojaId, pedidoId, pedido) {
  const total = totalDoPedido(pedido.itens);
  const contas = await getDocs(query(colecaoDaLoja(lojaId, 'contas'), where('pedidoId', '==', pedidoId)));
  const lote = writeBatch(banco);
  lote.update(documentoDaLoja(lojaId, 'pedidosReposicao', pedidoId), {
    ...pedido, total, previsao: paraTimestamp(pedido.previsao), atualizadoEm: serverTimestamp(),
  });
  contas.forEach((conta) => {
    if (!conta.data().pago) lote.update(conta.ref, { valor: total, descricao: `Pedido: ${pedido.fornecedor || 'fornecedor'}` });
  });
  await lote.commit();
}

function novoCustoDoProduto(produto, custoBase) {
  const insumos = produto.somarInsumosNoCusto ? Number(produto.custoInsumos) || 0 : 0;
  return { custoBase, custo: Math.round((custoBase + insumos) * 100) / 100 };
}

/** Dá entrada no estoque do que chegou e, opcionalmente, atualiza o custo dos produtos. */
export async function receberPedido(lojaId, pedido, { itensRecebidos, atualizarCusto, produtos }) {
  const lote = writeBatch(banco);
  const porId = new Map(produtos.map((p) => [p.id, p]));
  itensRecebidos.filter((i) => i.quantidade > 0 && porId.has(i.produtoId)).forEach((item) => {
    const referencia = documentoDaLoja(lojaId, 'produtos', item.produtoId);
    lote.update(referencia, new FieldPath('estoque', item.variacao), increment(item.quantidade));
    if (atualizarCusto && item.custoUnitario > 0) lote.update(referencia, novoCustoDoProduto(porId.get(item.produtoId), item.custoUnitario));
  });
  lote.update(documentoDaLoja(lojaId, 'pedidosReposicao', pedido.id), {
    status: 'recebido', recebidoEm: Timestamp.now(), itensRecebidos,
  });
  await lote.commit();
  sincronizarVitrine(lojaId, idsDosItens(itensRecebidos));
}

export function alterarStatusPedido(lojaId, pedidoId, status) {
  return updateDoc(documentoDaLoja(lojaId, 'pedidosReposicao', pedidoId), { status });
}

export function excluirPedido(lojaId, pedidoId) {
  return deleteDoc(documentoDaLoja(lojaId, 'pedidosReposicao', pedidoId));
}

/* ---------- DTF ---------- */
export async function listarFilmesDtf(lojaId) {
  const instantaneo = await getDocs(colecaoDaLoja(lojaId, 'filmesDtf'));
  return lerDocumentos(instantaneo, (f) => ({ ...f, criadoEm: paraData(f.criadoEm) }))
    .sort((a, b) => (a.criadoEm || 0) - (b.criadoEm || 0));
}

export async function salvarFilmeDtf(lojaId, filme) {
  const { id, ...dados } = filme;
  if (id) return updateDoc(documentoDaLoja(lojaId, 'filmesDtf', id), { ...dados, atualizadoEm: serverTimestamp() });
  const referencia = await addDoc(colecaoDaLoja(lojaId, 'filmesDtf'), { ...dados, ativo: true, criadoEm: Timestamp.now() });
  await addDoc(colecaoDaLoja(lojaId, 'movimentosDtf'), { tipo: 'compra', filmeId: referencia.id, cm: dados.restanteCm, descricao: 'Filme comprado', data: serverTimestamp() });
  return referencia;
}

export function arquivarFilmeDtf(lojaId, filmeId, ativo) {
  return updateDoc(documentoDaLoja(lojaId, 'filmesDtf', filmeId), { ativo });
}

export async function excluirFilmeDtf(lojaId, filmeId) {
  await excluirComMovimentos(lojaId, 'filmesDtf', filmeId, 'movimentosDtf', 'filmeId');
}

/**
 * Desfaz um movimento do filme: estampagem devolve a lisa, tira a estampada e devolve o filme;
 * perda devolve o filme; ajuste volta a medida anterior. O registro some do histórico.
 */
export async function desfazerMovimentoDtf(lojaId, movimento, { produtos, filmes }) {
  const lote = writeBatch(banco);
  const filmeExiste = filmes.some((f) => f.id === movimento.filmeId);
  const cm = Number(movimento.cm) || 0;
  if (movimento.tipo === 'producao') {
    const estampada = produtos.find((p) => p.id === movimento.produtoId);
    const baseId = movimento.baseId || estampada?.baseId;
    const quantidade = Number(movimento.quantidade) || 0;
    if (estampada) lote.update(documentoDaLoja(lojaId, 'produtos', estampada.id), new FieldPath('estoque', movimento.variacao), increment(-quantidade));
    if (baseId && produtos.some((p) => p.id === baseId)) {
      lote.update(documentoDaLoja(lojaId, 'produtos', baseId), new FieldPath('estoque', movimento.variacaoBase || movimento.variacao), increment(quantidade));
    }
    if (filmeExiste && cm > 0) lote.update(documentoDaLoja(lojaId, 'filmesDtf', movimento.filmeId), { restanteCm: increment(cm) });
  }
  if (movimento.tipo === 'perda' && filmeExiste) lote.update(documentoDaLoja(lojaId, 'filmesDtf', movimento.filmeId), { restanteCm: increment(cm) });
  if (movimento.tipo === 'ajuste' && filmeExiste) lote.update(documentoDaLoja(lojaId, 'filmesDtf', movimento.filmeId), { restanteCm: increment(-cm) });
  lote.delete(documentoDaLoja(lojaId, 'movimentosDtf', movimento.id));
  await lote.commit();
  sincronizarVitrine(lojaId, [movimento.produtoId, movimento.baseId]);
}

export async function listarArtesDtf(lojaId) {
  const instantaneo = await getDocs(colecaoDaLoja(lojaId, 'artesDtf'));
  return lerDocumentos(instantaneo).sort((a, b) => String(a.nome).localeCompare(String(b.nome)));
}

export function salvarArteDtf(lojaId, arte) {
  const { id, ...dados } = arte;
  if (id) return updateDoc(documentoDaLoja(lojaId, 'artesDtf', id), { ...dados, atualizadoEm: serverTimestamp() });
  return addDoc(colecaoDaLoja(lojaId, 'artesDtf'), { ...dados, ativo: true, criadoEm: serverTimestamp() });
}

export function arquivarArteDtf(lojaId, arteId) {
  return updateDoc(documentoDaLoja(lojaId, 'artesDtf', arteId), { ativo: false });
}

function registrarMovimentoDtf(lote, lojaId, movimento) {
  lote.set(doc(colecaoDaLoja(lojaId, 'movimentosDtf')), { ...movimento, data: serverTimestamp() });
}

/** Estampar: tira a peça lisa, tira o filme do rolo e põe a estampada no estoque, tudo junto. */
export async function registrarProducaoDtf(lojaId, producao) {
  const { produtoId, variacao, baseId, variacaoBase, quantidade, filmeId, consumoCm, nomeProduto } = producao;
  const lote = writeBatch(banco);
  lote.update(documentoDaLoja(lojaId, 'produtos', baseId), new FieldPath('estoque', variacaoBase), increment(-quantidade));
  lote.update(documentoDaLoja(lojaId, 'produtos', produtoId), new FieldPath('estoque', variacao), increment(quantidade));
  if (filmeId && consumoCm > 0) lote.update(documentoDaLoja(lojaId, 'filmesDtf', filmeId), { restanteCm: increment(-consumoCm) });
  registrarMovimentoDtf(lote, lojaId, {
    tipo: 'producao', filmeId: filmeId || null, cm: consumoCm, produtoId, variacao, baseId, variacaoBase, quantidade,
    descricao: `${quantidade}× ${nomeProduto}${variacao !== 'UN' ? ` (${variacao})` : ''}`,
  });
  await lote.commit();
  sincronizarVitrine(lojaId, [produtoId, baseId]);
}

export async function registrarPerdaDtf(lojaId, filmeId, cm, descricao) {
  const lote = writeBatch(banco);
  lote.update(documentoDaLoja(lojaId, 'filmesDtf', filmeId), { restanteCm: increment(-cm) });
  registrarMovimentoDtf(lote, lojaId, { tipo: 'perda', filmeId, cm, descricao });
  await lote.commit();
}

export async function ajustarFilmeDtf(lojaId, filme, novoRestanteCm) {
  const lote = writeBatch(banco);
  lote.update(documentoDaLoja(lojaId, 'filmesDtf', filme.id), { restanteCm: novoRestanteCm });
  registrarMovimentoDtf(lote, lojaId, { tipo: 'ajuste', filmeId: filme.id, cm: novoRestanteCm - filme.restanteCm, descricao: 'Ajuste por medição' });
  await lote.commit();
}

export async function listarMovimentosDtf(lojaId, inicio, fim) {
  const consulta = query(
    colecaoDaLoja(lojaId, 'movimentosDtf'),
    where('data', '>=', paraTimestamp(inicio)),
    where('data', '<', paraTimestamp(fim)),
    orderBy('data', 'desc'),
  );
  const instantaneo = await getDocs(consulta);
  return lerDocumentos(instantaneo, (m) => ({ ...m, data: paraData(m.data) }));
}

/* ---------- Gestão: divisão do lucro (retiradas e reserva) ---------- */
export async function listarMovimentosCaixa(lojaId) {
  const instantaneo = await getDocs(colecaoDaLoja(lojaId, 'movimentosCaixa'));
  return lerDocumentos(instantaneo, (m) => ({ ...m, data: paraData(m.data) })).sort((a, b) => b.data - a.data);
}

export function salvarMovimentoCaixa(lojaId, movimento) {
  return addDoc(colecaoDaLoja(lojaId, 'movimentosCaixa'), { ...movimento, data: paraTimestamp(movimento.data), criadoEm: serverTimestamp() });
}

export function excluirMovimentoCaixa(lojaId, movimentoId) {
  return deleteDoc(documentoDaLoja(lojaId, 'movimentosCaixa', movimentoId));
}
