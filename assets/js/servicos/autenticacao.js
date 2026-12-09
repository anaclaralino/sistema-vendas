/* Login, logout e sessão — cada usuário pertence a uma única loja. */
import {
  signInWithEmailAndPassword, signOut, onAuthStateChanged, sendPasswordResetEmail,
} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import { auth } from './firebase.js';

const MENSAGENS_AUTH = {
  'auth/invalid-credential': 'E-mail ou senha incorretos.',
  'auth/invalid-email': 'E-mail inválido.',
  'auth/user-disabled': 'Este usuário foi desativado.',
  'auth/too-many-requests': 'Muitas tentativas. Aguarde alguns minutos.',
  'auth/network-request-failed': 'Sem conexão com a internet.',
};

export function traduzirErroAuth(erro) {
  return MENSAGENS_AUTH[erro?.code] || 'Não foi possível entrar. Tente de novo.';
}

export function entrar(email, senha) {
  return signInWithEmailAndPassword(auth, email, senha);
}

export function sair() {
  return signOut(auth);
}

export function enviarRedefinicaoSenha(email) {
  return sendPasswordResetEmail(auth, email);
}

export function observarSessao(aoMudar) {
  return onAuthStateChanged(auth, aoMudar);
}
