/* ==========================================================================
   Vitrine do site: cópia pública e enxuta dos produtos marcados "Mostrar no site".
   Fica em vitrine/{lojaId}/produtos/{id} — sem custo, fornecedor ou insumos —
   e é a única coisa que o site da loja consegue ler.

   Pedidos feitos no site chegam em lojas/{lojaId}/pedidosSite/{id}.
   ========================================================================== */
import {
  doc, getDoc, setDoc, deleteDoc, collection, getDocs, updateDoc, serverTimestamp, Timestamp,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';
import { banco } from './firebase.js';

/* ---------- Constantes ---------- */
export const STATUS_PEDIDO_SITE = Object.freeze({ NOVO: 'novo', CONFIRMADO: 'confirmado', CANCELADO: 'cancelado' });

/* ---------- Helpers ---------- */
function documentoVitrine(lojaId, produtoId) {
  return doc(banco, 'vitrine', lojaId, 'produtos', produtoId);
}

function deveAparecerNoSite(produto) {
  return Boolean(produto) && produto.noSite === true && produto.ativo !== false && produto.tipoPeca !== 'lisa';
}

/** Só o que o cliente pode ver. */
export function paraVitrine(produto) {
  return {
    nome: produto.nome || '',
    categoria: produto.categoria || '',
    preco: Number(produto.preco) || 0,
    precoAntigo: Number(produto.precoAntigo) || 0,
    imagem: produto.imagem || '',
    destaque: Boolean(produto.destaque),
    novo: Boolean(produto.novo),
    cores: produto.cores || [],
    controlaEstoque: produto.controlaEstoque !== false,
    estoque: produto.estoque || {},
    atualizadoEm: serverTimestamp(),
  };
}

/** Publica o produto no site; se foi apagado, inativado ou desmarcado, tira da vitrine (apagar é idempotente). */
async function publicar(lojaId, produtoId) {
  const produto = await getDoc(doc(banco, 'lojas', lojaId, 'produtos', produtoId));
  const dados = produto.exists() ? produto.data() : null;
  if (deveAparecerNoSite(dados)) await setDoc(documentoVitrine(lojaId, produtoId), paraVitrine(dados));
  else await deleteDoc(documentoVitrine(lojaId, produtoId));
}

/**
 * Atualiza a vitrine dos produtos informados. Nunca lança erro: a venda/estoque
 * já foi gravado, e a vitrine pode ser refeita em "Sincronizar site".
 */
export async function sincronizarVitrine(lojaId, produtoIds = []) {
  const ids = [...new Set(produtoIds.filter(Boolean))];
  try {
    await Promise.all(ids.map((id) => publicar(lojaId, id)));
    return true;
  } catch (erro) {
    return false;
  }
}

/** Refaz a vitrine inteira: publica os marcados e tira os que saíram. */
export async function sincronizarVitrineCompleta(lojaId) {
  const [produtos, publicados] = await Promise.all([
    getDocs(collection(banco, 'lojas', lojaId, 'produtos')),
    getDocs(collection(banco, 'vitrine', lojaId, 'produtos')),
  ]);
  const ids = new Set(produtos.docs.map((d) => d.id));
  const tarefas = produtos.docs.map((d) => (deveAparecerNoSite(d.data())
    ? setDoc(documentoVitrine(lojaId, d.id), paraVitrine(d.data()))
    : null));
  publicados.docs.filter((d) => !ids.has(d.id) || !deveAparecerNoSite(produtos.docs.find((p) => p.id === d.id)?.data()))
    .forEach((d) => tarefas.push(deleteDoc(documentoVitrine(lojaId, d.id))));
  await Promise.all(tarefas.filter(Boolean));
  return produtos.docs.filter((d) => deveAparecerNoSite(d.data())).length;
}

/* ---------- Pedidos do site ---------- */
function paraData(valor) {
  if (!valor) return null;
  return typeof valor.toDate === 'function' ? valor.toDate() : new Date(valor);
}

export async function listarPedidosSite(lojaId) {
  const instantaneo = await getDocs(collection(banco, 'lojas', lojaId, 'pedidosSite'));
  return instantaneo.docs.map((d) => ({ id: d.id, ...d.data(), criadoEm: paraData(d.data().criadoEm) }))
    .sort((a, b) => (b.criadoEm || 0) - (a.criadoEm || 0));
}

export async function obterPedidoSite(lojaId, pedidoId) {
  const instantaneo = await getDoc(doc(banco, 'lojas', lojaId, 'pedidosSite', pedidoId));
  return instantaneo.exists() ? { id: pedidoId, ...instantaneo.data() } : null;
}

export function alterarStatusPedidoSite(lojaId, pedidoId, status, vendaId = null) {
  return updateDoc(doc(banco, 'lojas', lojaId, 'pedidosSite', pedidoId), {
    status, vendaId, resolvidoEm: Timestamp.now(),
  });
}

export function excluirPedidoSite(lojaId, pedidoId) {
  return deleteDoc(doc(banco, 'lojas', lojaId, 'pedidosSite', pedidoId));
}

/* ---------- Ajustes do site (vitrine/{loja}/config/{site|textos|fotos}) ---------- */
export const DOCUMENTOS_CONFIG_SITE = Object.freeze({ SITE: 'site', TEXTOS: 'textos', FOTOS: 'fotos' });

export async function lerConfigVitrine(lojaId, documento) {
  const instantaneo = await getDoc(doc(banco, 'vitrine', lojaId, 'config', documento));
  return instantaneo.exists() ? instantaneo.data() : {};
}

/** Grava só os campos informados (merge); o resto do documento fica como está. */
export function salvarConfigVitrine(lojaId, documento, dados) {
  return setDoc(doc(banco, 'vitrine', lojaId, 'config', documento), { ...dados, atualizadoEm: serverTimestamp() }, { merge: true });
}
