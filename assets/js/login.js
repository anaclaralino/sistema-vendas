/* Tela de login. */
import { entrar, enviarRedefinicaoSenha, observarSessao, traduzirErroAuth } from './servicos/autenticacao.js';
import { mostrarToast } from './nucleo/interface.js';

const PAGINA_PAINEL = 'painel.html';

const formulario = document.getElementById('formulario-login');
const campoEmail = document.getElementById('campo-email');
const campoSenha = document.getElementById('campo-senha');
const mensagemErro = document.getElementById('mensagem-erro');
const botaoEntrar = document.getElementById('botao-entrar');

function exibirErro(texto) {
  mensagemErro.textContent = texto;
  mensagemErro.hidden = !texto;
}

function alternarCarregamento(ativo) {
  botaoEntrar.disabled = ativo;
  botaoEntrar.textContent = ativo ? 'Entrando…' : 'Entrar';
}

async function aoEnviarLogin(evento) {
  evento.preventDefault();
  exibirErro('');
  if (!formulario.checkValidity()) {
    exibirErro('Preencha e-mail e senha (mínimo 6 caracteres).');
    return;
  }
  alternarCarregamento(true);
  try {
    await entrar(campoEmail.value.trim(), campoSenha.value);
    window.location.replace(PAGINA_PAINEL);
  } catch (erro) {
    exibirErro(traduzirErroAuth(erro));
    alternarCarregamento(false);
  }
}

async function aoEsquecerSenha() {
  const email = campoEmail.value.trim();
  if (!email) {
    exibirErro('Digite seu e-mail acima para receber o link.');
    campoEmail.focus();
    return;
  }
  try {
    await enviarRedefinicaoSenha(email);
    mostrarToast('Se o e-mail existir, enviamos um link para redefinir a senha.');
  } catch (erro) {
    exibirErro(traduzirErroAuth(erro));
  }
}

function iniciar() {
  document.getElementById('ano-atual').textContent = new Date().getFullYear();
  formulario.addEventListener('submit', aoEnviarLogin);
  document.getElementById('botao-esqueci').addEventListener('click', aoEsquecerSenha);
  observarSessao((usuario) => { if (usuario) window.location.replace(PAGINA_PAINEL); });
}

iniciar();
